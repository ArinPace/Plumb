import assert from 'node:assert/strict'
import test from 'node:test'
import { parseListing, productURL, readListing, searchFurniture } from '../server/catalog.mjs'
import { searchWeb } from '../server/string.mjs'

const ikea = 'https://www.ikea.com/us/en/p/'
const link = ikea + 'kivik-sofa-tibbleby-beige-gray-s39440593/'
const article = 'https://www.article.com/product/29209/sven-88-tufted-leather-sofa-lazio-brown'
const schema = (obj) => '<script type="application/ld+json">' + JSON.stringify(obj) + '</script>'
const product = {
  '@type': 'Product',
  sku: '394.405.93',
  name: 'KIVIK Sofa - Tibbleby beige/gray',
  url: link,
  width: '89 3/4 "',
  depth: '37 3/8 "',
  height: '32 5/8 "',
  color: 'beige, gray',
  image: [{ contentUrl: 'https://www.ikea.com/us/en/images/products/kivik.jpg' }],
  offers: { price: '799', priceCurrency: 'USD', availability: 'https://schema.org/InStock' },
}

test('allow only US PDP URLs on supported retailers, strip trackers, preserve SKU', () => {
  assert.equal(productURL(link + '?track=a#product'), link)
  assert.equal(productURL(article), article)
  for (const url of [
    link.replace('/us/', '/ca/'),
    link.replace('www.', 'fake.'),
    article.replace('https', 'http'),
    link.replace('www.', 'x@www.'),
    'http://localhost/admin',
    link + 'item',
  ]) {
    assert.equal(productURL(url), null)
  }
})

test('KIVIK IKEA Product JSON-LD maps to a measured, shop-ready sofa', () => {
  const item = parseListing(link, schema(product), 'sofa')
  assert.equal(item.price, 799)
  assert.equal(item.sku, '39440593')
  assert.deepEqual(item.dims, { w: 228, d: 94.9, h: 82.9 })
  assert.equal(item.availability, 'in_stock')
  assert.equal(item.image, product.image[0].contentUrl)
  assert.equal(item.delivery, undefined)
  assert.equal(item.sample, false)
  assert.ok(Date.parse(item.verifiedAt))
})

test('wrong currency, out of stock, wrong SKU, incomplete or ambiguous data never become purchasable matches', () => {
  for (const update of [
    { offers: { price: '1099', priceCurrency: 'CAD' } },
    { offers: { price: 799, availability: 'https://schema.org/OutOfStock' } },
    { offers: [{ price: 100 }, { price: 200 }] },
    { offers: { price: 0 } },
    { width: null },
    { height: 'infinite' },
    { sku: '000.000.00' },
    { name: 'Sofa cover' },
  ])
    assert.equal(
      parseListing(link, schema({ ...product, ...update }) + 'Measurements Packaging Width: 80"', 'sofa'),
      null,
    )
  assert.equal(parseListing(link, schema(product), 'coffee'), null)
})

test('US measurements handle feet, fractions, lamp diameters and ignore package dimensions', () => {
  const base = { ...product, width: null, depth: null, height: null }
  const rug = schema({ ...base, name: 'STOENSE rug', depth: '7 \' 10 "', width: '5 \' 7 "' })
  const table = schema({ ...base, name: 'BOR GEBY Coffee table', height: '16 1/2 "' })
  const round = parseListing(
    link,
    table + 'Measurements Height 16 1/2 " Diameter 27 1/2 " Height under furniture 2 3/8 " Packaging',
    'coffee',
  )
  assert.deepEqual(round.dims, { w: 69.9, d: 69.9, h: 41.9 })
  assert.equal(round.variant, 'round')
  const lamp = schema({ ...base, name: 'ÖKENSAND Floor lamp', height: '61 "' })
  assert.deepEqual(parseListing(link, rug + 'Measurements Thickness ¾ " Packaging Height 5"', 'rug').dims, {
    w: 238.8,
    d: 170.2,
    h: 1.9,
  })
  assert.deepEqual(
    parseListing(
      link,
      lamp + 'Measurements Base diameter 19" Shade diameter 14" Cord length 5 \' 2" Packaging Length 32"',
      'floorlamp',
    ).dims,
    { w: 48.3, d: 48.3, h: 154.9 },
  )
})

test('Article reads individual named axes and the selected item page', () => {
  const body = schema({
    '@type': 'Product',
    url: article,
    name: 'Sven 88" Tufted Leather Sofa - Lazio Brown',
    offers: { price: 1699, priceCurrency: 'USD' },
    image: 'https://cdn-images.article.com/sven.jpg',
  })
  const item = parseListing(
    article,
    body + 'General Dimensions 34&quot;H x 88&quot;W x 38.5&quot;D Seat Height 19"',
    'sofa',
  )
  assert.equal(item.sku, '29209')
  assert.deepEqual(item.dims, { w: 223.5, d: 97.8, h: 86.4 })
})

function withString(t, handler) {
  // Use an isolated process environment even on Node 22.
  const original = process.env
  process.env = { STRING_API_KEY: 'test-value' }
  t.after(() => {
    process.env = original
  })
  return t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer test-value')
    assert.equal(options.method, 'POST')
    const body = JSON.parse(options.body)
    assert.equal(body.solveCaptcha, false)
    return handler(url, body)
  })
}

test('String search results provide only clean HTTPS records', async (t) => {
  withString(t, () =>
    Response.json({
      results: [
        { title: 'One', url: article },
        { url: 'javascript:alert(1)' },
        { url: 'https://u@article.com' },
        { title: 'No valid URL' },
      ],
    }),
  )
  assert.deepEqual(await searchWeb('Sven'), [{ url: article, title: 'One', snippet: '' }])
})

test('String reads only public pages, checks retailer status and refuses variant redirects', async (t) => {
  let i = 0
  withString(
    t,
    () =>
      new Response(schema(product), { headers: i++ ? { 'x-final-url': article } : { 'x-status-code': '403' } }),
  )
  await assert.rejects(readListing(link, 'sofa'), /Retailer returned HTTP 403/)
  await assert.rejects(readListing(link, 'sofa'), /redirect/)
})

test('full search discovers and rereads listings, caches public results, honors budget', async (t) => {
  const call = withString(t, (url, body) => {
    assert.equal(url, 'https://request.usestring.ai/v1/fetch')
    assert.equal(body.format, 'raw')
    assert.deepEqual(Object.keys(body).sort(), ['format', 'solveCaptcha', 'url'])
    if (body.url === link) return new Response(schema(product))
    assert.equal(body.url, 'https://www.ikea.com/us/en/cat/three-seat-sofas-10670/')
    const item = { url: link, name: 'KIVIK, Sofa', offers: { priceSpecification: [{ price: 800 }] } }
    return new Response(
      schema({
        '@graph': [
          {
            mainEntity: {
              itemListElement: [{ item }, { item }, { item: { ...item, url: 'https://example.com/foreign' } }],
            },
          },
        ],
      }),
    )
  })
  const brief = { room: 'living', stores: ['ikea'], budget: 1200, zip: '10003', kinds: ['sofa', 'sofa'] }
  const { listings, warnings } = await searchFurniture(brief)
  assert.deepEqual(warnings, [])
  assert.equal(listings.length, 1)
  assert.equal(listings[0].price, 799)
  assert.equal((await searchFurniture(brief)).listings.length, 1)
  assert.equal((await searchFurniture({ ...brief, budget: 500 })).listings.length, 0)
  assert.equal(call.mock.callCount(), 2)
})

test('no fabricated inventory on service errors or unsupported room types', async (t) => {
  withString(t, () => new Response('private error detail', { status: 401 }))
  const brief = { room: 'living', stores: ['article'], kinds: ['rug'], budget: 500 }
  const { listings, warnings } = await searchFurniture(brief)
  assert.deepEqual(listings, [])
  assert.match(warnings.join(' '), /credential/)
  assert.doesNotMatch(warnings.join(' '), /private error detail/)
  await assert.rejects(searchFurniture({ ...brief, room: '__proto__' }))
})

const asher = 'https://nathanjames.com/products/asher-coffee-table-glass-top-wood-finish'
const variantId = '40110878294102'
const njOffer = {
  sku: '31202',
  url: asher + '?variant=' + variantId,
  price: 139.99,
  priceCurrency: 'USD',
  name: 'Walnut-Matte Black',
  availability: 'https://schema.org/InStock',
}
const asherPdp = {
  '@type': 'Product',
  url: asher,
  name: 'Glass Top Modern Coffee Table Walnut',
  offers: [njOffer],
  image: { url: 'https://nathanjames.com/cdn/shop/products/31202-IMG2.jpg' },
  description: 'STYLE Mid-Century Modern DIMENSIONS Width: 39.4 inches Height: 18.1 inches Length: 20.3 inches',
}

test('Nathan James collection to product page preserves the exact Asher SKU and Shopify variant', async (t) => {
  withString(t, (url, body) => {
    if (body.url === asher) return new Response(schema(asherPdp))
    assert.equal(body.url, 'https://nathanjames.com/collections/coffee-tables')
    return new Response('<a href="/products/asher-coffee-table-glass-top-wood-finish">Asher</a>')
  })
  const { listings, warnings } = await searchFurniture({
    room: 'living',
    stores: ['nathan'],
    budget: 2000,
    kinds: ['coffee'],
  })
  assert.deepEqual(warnings, [])
  assert.equal(listings.length, 1)
  const item = listings[0]
  assert.equal(item.variantId, variantId)
  assert.equal(item.sku, '31202')
  assert.deepEqual(item.dims, { w: 100.1, d: 51.6, h: 46 })
  assert.equal(item.url, asher)
  assert.equal(item.availability, 'in_stock')
  assert.equal(item.price, 139.99)
  for (const offers of [
    [{ ...njOffer, availability: 'https://schema.org/OutOfStock' }],
    [{ ...njOffer, url: asher }],
    [njOffer, njOffer],
  ]) {
    assert.equal(parseListing(asher, schema({ ...asherPdp, offers }), 'coffee'), null)
  }
})

test('Shopify product JSON prices are cents, stock must match one unambiguous available variant', async (t) => {
  const handle = 'parker-desk-1-drawer-solid-wood'
  const url = 'https://nathanjames.com/products/' + handle
  const v = {
    sku: '51401',
    id: 40110878949462,
    available: true,
    title: 'Walnut',
    price: 26999,
    featured_image: { src: 'https://cdn.shopify.com/s/files/1/2179/1185/products/51401.jpg' },
  }
  const data = {
    handle,
    title: 'Writing Desk with Drawer',
    variants: [v],
    description: '<h2>DIMENSIONS</h2>Width: 41.9 inches Height: 30 inches Length: 24 inches',
  }
  withString(t, (_, body) => {
    assert.equal(body.url, url + '.js')
    return Response.json(data)
  })
  const item = await readListing(url, 'desk')
  assert.equal(item.price, 269.99)
  assert.equal(item.variantId, '40110878949462')
  assert.deepEqual(item.dims, { w: 106.4, d: 61, h: 76.2 })
  for (const update of [
    { variants: [v, v] },
    { variants: [{ ...v, available: false }] },
    { handle: 'other-desk' },
    { description: '' },
  ]) {
    assert.equal(parseListing(url, JSON.stringify({ ...data, ...update }), 'desk'), null)
  }
  assert.equal(productURL('https://nathanjames.com/cart/123:1'), null)
  assert.equal(productURL(url + '.js'), null)
})

test('Target uses the selected TCIN, its assembled dimensions and its own price', () => {
  const sku = '86806499', parent = '52651666'
  const url = 'https://www.target.com/p/loring-desk/-/A-' + parent + '?preselect=' + sku + '&ref=search'
  assert.equal(productURL(url), 'https://www.target.com/p/-/A-' + sku)
  assert.equal(productURL('https://target.com.example.com/p/-/A-' + sku), null)
  assert.equal(productURL(url.replace(sku, 'all-colors')), null)
  const option = { tcin: sku, item: { product_description: {
    title: 'Loring Wood Writing Desk Oak', bullet_descriptions: [
      '<b>Dimensions (Overall):</b> 30 Inches (H) x 42 Inches (W) x 20 Inches (D)',
    ] }, enrichment: { image_info: { primary_image: { url: 'https://target.scene7.com/is/image/Target/desk' } } },
  } }
  const doc = children => '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ children }) + '</script>'
  const other = { ...option, tcin: parent, price: { current_retail: 12 } }
  assert.equal(parseListing(url, doc([other, option]) + 'free shipping $35', 'desk'), null)
  const result = parseListing(url, doc([other, { ...option, price: { current_retail: 130 } }]), 'desk')
  assert.equal(result.sku, sku)
  assert.equal(result.price, 130)
  assert.deepEqual(result.dims, { w: 106.7, d: 50.8, h: 76.2 })
  assert.equal(result.image, 'https://target.scene7.com/is/image/Target/desk')
  assert.equal(result.availability, 'unknown')
  assert.equal(parseListing(url, doc([option]) + 'TCIN: 99999999 <span data-test="product-price">$15.00</span>', 'desk'), null)
})

test('Target discovery exposes unpriced source links separately and only ranks verified listings', async t => {
  const ready = 'https://www.target.com/p/-/A-91888881', review = 'https://www.target.com/p/-/A-91888882'
  withString(t, (endpoint, body) => {
    if (endpoint.endsWith('/search')) {
      assert.equal(body.searchType, 'images')
      assert.match(body.query, /site:target.com\/p\//)
      return Response.json({ images: [{ url: ready, title: 'Blue velvet lounge chair' }, { url: review, title: 'Oak accent chair' }] })
    }
    if (body.url !== ready) return new Response('<h1>Oak accent chair</h1>Free shipping $35')
    return new Response(schema({ '@type': 'Product', url: ready, sku: '91888881', name: 'Blue velvet lounge chair',
      width: '30 in', height: '32 in', depth: '29 in', offers: { price: 130, priceCurrency: 'USD' } }))
  })
  const result = await searchFurniture({ room: 'living', kinds: ['armchair'], stores: ['target'], budget: 500,
    inspiration: { direction: { terms: ['velvet'] } } })
  assert.deepEqual(result.listings.map(p => [p.store, p.price]), [['target', 130]])
  assert.ok(result.targetLinks.some(item => item.url === review))
  assert.ok(!result.targetLinks.some(item => item.url === ready))
})
