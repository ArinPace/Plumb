// US product discovery only. Dimensions and prices come from individual retailer
// pages, never search snippets, packaging, reviews or interpolated sample data.
import { targetIdentity, targetDetails } from './target.mjs'
import { fetchWeb, searchWeb, searchImages } from './string.mjs'
import { roomById, SHARES, SET_QTY, KINDS, SHOPPING_STORES } from '../src/lib/catalog.js'
import { matchingTerms } from '../src/lib/inspiration.js'
import { deltaE } from '../src/lib/color.js'

const NATHAN = 'https://nathanjames.com/'
const ASHER = 'asher-coffee-table-glass-top-wood-finish'
const NATHAN_COLLECTIONS = {
  coffee: 'coffee-tables',
  side: 'end-tables-side-tables-nightstands',
  chair: 'dining-chairs',
  armchair: 'accent-chairs',
  desk: 'desks',
  shelf: 'modern-bookcase-bookshelves-ladder-shelf',
  nightstand: 'nightstands',
  dresser: 'dressers',
  dtable: 'dining-tables',
  media: 'tv-stands-entertainment-centers-media-consoles',
  bed: 'bed-frames',
}
import collection from '../src/lib/collection.json' with { type: 'json' }
import { fitsSize } from '../src/lib/sizes.js'
import seeds from './retailer-pages.json' with { type: 'json' }
const IKEA = 'https://www.ikea.com/us/en/'
const COLLECTIONS = {
  wardrobe: 'hinged-wardrobes-48005',
  rack: 'clothes-racks-stands-10455',
  vanity: 'makeup-vanities-dressing-tables-20657',
  bench: 'benches-700319',
  hamper: 'laundry-baskets-20601',
  shoe: 'shoe-cabinets-10456',
  shoerack: 'shoe-racks-stands-10454',
  cabinet: 'cabinets-10409',
  island: 'kitchen-islands-carts-10471',
  cart: 'utility-storage-carts-fu005',
  barstool: 'bar-stools-chairs-20864',
  drawers: 'drawer-units-for-home-47081',
  sleeper: 'sleeper-sofas-10663',
  daybed: 'guest-beds-daybeds-19037',
  recliner: 'reclining-chairs-47359',
  buffet: 'sideboards-buffets-10412',
  bartable: 'bar-tables-20862',
  stool: 'stools-22659',
  standing: 'standing-desks-55008',
  divider: 'room-dividers-46080',
  display: 'display-cabinets-10410',
  chaise: 'chaise-lounges-57527',
  officechair: 'office-chairs-20654',
  loveseat: 'two-seat-sofas-10668',
  gaming: 'gaming-desks-47070',
  folding: 'folding-chairs-25222',
  coat: 'clothes-racks-stands-10455',
  sofa: 'three-seat-sofas-10670',
  armchair: 'fabric-armchairs-10687',
  coffee: 'coffee-tables-10716',
  side: 'side-end-tables-10717',
  rug: 'large-medium-rugs-10692',
  floorlamp: 'floor-lamps-10731',
  shelf: 'bookcases-10382',
  plant: 'indoor-plant-pots-10778',
  media: 'tv-benches-10810',
  bed: 'beds-bm003',
  nightstand: 'nightstands-20656',
  dresser: 'chests-of-drawers-10451',
  mirror: 'standing-mirrors-49139',
  desk: 'desks-for-home-20651',
  chair: 'dining-chairs-25219',
  dtable: 'dining-tables-4-seats-21826',
  pouf: 'ottomans-20926',
}
const KINDS_RX = {
  wardrobe: /wardrobe|armoire/i,
  rack: /clothes rack|garment rack/i,
  vanity: /dressing table|vanity table|makeup vanity/i,
  bench: /\bbench\b/i,
  hamper: /laundry (?:basket|bag|hamper)|hamper/i,
  shoe: /shoe cabinet|shoe storage cabinet/i,
  shoerack: /shoe rack/i,
  cabinet: /cabinet|cupboard/i,
  island: /kitchen island/i,
  cart: /\bcart\b|trolley/i,
  barstool: /bar ?stool|counter stool|bar chair/i,
  drawers: /drawer unit|file cabinet|filing cabinet/i,
  sleeper: /sleeper sofa|sofa bed|sofabed|convertible sofa/i,
  daybed: /day ?bed/i,
  recliner: /reclin/i,
  buffet: /sideboard|buffet|credenza/i,
  bartable: /bar table|(?:bar|counter) height table/i,
  stool: /\bstool\b/i,
  standing: /sit.?stand|standing desk|height adjustable desk/i,
  divider: /room divider|folding screen/i,
  display: /display cabinet|glass.door cabinet/i,
  chaise: /chaise/i,
  officechair: /office chair|desk chair|work chair|task chair/i,
  loveseat: /love ?seat|2.seat sofa/i,
  gaming: /gaming desk/i,
  folding: /folding chair/i,
  coat: /coat (?:rack|stand)|coat tree/i,
  sofa: /\b(sofa|loveseat|couch|sectional)\b/i,
  armchair: /chair|recliner/i,
  coffee: /coffee table/i,
  side: /(side|tray|end|accent|bedside) table/i,
  rug: /rug/i,
  floorlamp: /floor.*(lamp|light)/i,
  shelf: /bookcase|shelv|shelf/i,
  plant: /plant|pot/i,
  media: /media|tv (unit|bench|stand)/i,
  bed: /\bbed\b/i,
  nightstand: /nightstand|bedside table/i,
  dresser: /dresser|chest.*drawer/i,
  mirror: /mirror/i,
  desk: /desk/i,
  chair: /chair/i,
  dtable: /table/i,
  pouf: /pouf|ottoman|footstool/i,
}

function identity(input) {
  if (typeof input !== 'string' || input.length > 2048) return null
  let url
  try {
    url = new URL(input)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.replace(/^www\./, '')
  const path = url.pathname
  if (host === 'target.com') return targetIdentity(url)
  const handle = host === 'nathanjames.com' && path.match(/^\/products\/([a-z0-9-]{1,200})\/?$/)
  if (handle) return { store: 'nathan', handle: handle[1], url: NATHAN + 'products/' + handle[1] }
  const ikea = host === 'ikea.com' && path.match(/^\/us\/en\/p\/([a-z0-9-]+-s?(\d{8}))\/?$/i)
  if (ikea) return { store: 'ikea', sku: ikea[2], url: IKEA + 'p/' + ikea[1] + '/' }
  const wayfair =
    host === 'wayfair.com' &&
    !url.search &&
    !url.hash &&
    path.match(/^\/[a-z0-9-]+\/pdp\/[a-z0-9-]+-([a-z]+\d+)\.html$/i)
  if (wayfair) return { store: 'wayfair', sku: wayfair[1], url: 'https://www.wayfair.com' + path }
  const article = host === 'article.com' && path.match(/^\/product\/(\d{1,10})\/([a-z0-9-]+)\/?$/i)
  if (article)
    return {
      store: 'article',
      sku: article[1],
      url: 'https://www.article.com/product/' + article[1] + '/' + article[2],
    }
  return null
}

export function productURL(input) {
  return identity(input)?.url || null
}

function asset(input, store) {
  try {
    const u = new URL(String(input).startsWith('//') ? 'https:' + input : input)
    if (store === 'nathan') {
      if (
        u.protocol === 'https:' &&
        !u.username &&
        !u.password &&
        !u.port &&
        ((u.hostname === 'cdn.shopify.com' && u.pathname.startsWith('/s/files/1/2179/1185/')) ||
          (u.hostname === 'nathanjames.com' && u.pathname.startsWith('/cdn/shop/')))
      )
        return u.href
      return
    }
    if (store === 'target') {
      return u.origin === 'https://target.scene7.com' && !u.username && !u.password && u.pathname.startsWith('/is/image/Target/') ? u.href : undefined
    }
    const suffix = store === 'wayfair' ? 'wfcdn.com' : store === 'ikea' ? 'ikea.com' : 'article.com'
    if (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      (u.hostname === suffix || u.hostname.endsWith('.' + suffix))
    )
      return u.href
  } catch {
    /* no usable image or model */
  }
}

function structured(html) {
  const result = []
  for (const m of html.matchAll(
    /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const data = JSON.parse(m[1])
      result.push(...[].concat(data?.['@graph'] || data).filter(Boolean))
    } catch {
      /* Ignore malformed JSON-LD blocks and continue */
    }
  }
  return result
}

function plain(s) {
  return s
    .replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:quot|#34);|”|″/g, '"')
    .replace(/&(?:apos|#39);|’|′/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function cm(input) {
  if (input == null) return null
  if (typeof input === 'object') {
    const unit = { CMT: 'cm', INH: '"', MTR: 'm', MMT: 'mm', FOT: "'" }[input.unitCode] || input.unitText
    input = unit ? input.value + ' ' + unit : input.value
  }
  const text = String(input)
    .replace(
      /[¼½¾⅛⅜⅝⅞]/g,
      (m) => ' ' + { '¼': '1/4', '½': '1/2', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' }[m],
    )
    .trim()
  const feet = text.match(/^([\d.]+)\s*['′]\s*(.*)$/)
  if (feet) return Number(feet[1]) * 30.48 + (feet[2] ? (cm(feet[2]) ?? NaN) : 0)
  const m = text.match(
    /^(?:(\d+(?:\.\d+)?)\s+)?(\d+(?:\.\d+)?)(?:\/(\d+))?\s*(cm|mm|m|inches|inch|in|["″”])$/i,
  )
  if (!m) return null
  return (
    (Number(m[1] || 0) + Number(m[2]) / Number(m[3] || 1)) *
    ({ cm: 1, mm: 0.1, m: 100 }[m[4].toLowerCase()] || 2.54)
  )
}

function dimensions(product, text, kind) {
  // Exclude package dimensions, which can describe several unrelated boxes.
  const segments = text
    .split(/Packaging|Box Dimensions|Package Dimensions/i)[0]
    .split(/Measurements|General Dimensions/i)
  const block = segments.length > 1 ? segments.at(-1).slice(0, 800) : ''
  const measures = {}
  const unit =
    /(?<!seat |mattress |armrest |cord |footboard )(Height including back cushions|Headboard height|Base diameter|Shade diameter|Diameter|Length|Width|Depth|Height|Thickness)\s*:?\s*([\d.' ¼½¾⅛⅜⅝⅞/]{1,18}(?:"|cm|mm))/gi
  for (const m of block.matchAll(unit)) measures[m[1].toLowerCase()] ??= cm(m[2])
  // Article labels each axis individually, usually H x W x D.
  if (/General Dimensions/i.test(text))
    for (const m of block.matchAll(/([\d.]+\s*"|[\d.]+\s*cm)\s*(H|W|D|L|Diameter)\b/gi)) {
      const label = { w: 'width', d: 'depth', h: 'height', l: 'length', diameter: 'diameter' }[
        m[2].toLowerCase()
      ]
      measures[label] = cm(m[1])
    }
  const diameter = Math.max(
    measures.diameter || 0,
    measures['base diameter'] || 0,
    measures['shade diameter'] || 0,
  )
  let w = cm(product.width) || measures.width || diameter
  let d = cm(product.depth) || cm(product.length) || measures.depth || diameter || measures.length
  const h =
    measures['height including back cushions'] ||
    cm(product.height) ||
    measures['headboard height'] ||
    measures.height ||
    measures.thickness
  if (w < 5 || d < 1 || (kind !== 'rug' && h < 5)) return null
  if (![w, d, h].every((v) => Number.isFinite(v) && v >= 0.1 && v <= 750)) return null
  if (['coffee', 'dtable', 'side', 'rug', 'island', 'bench', 'bartable', 'daybed'].includes(kind) && d > w) [w, d] = [d, w]
  const round = (v) => Math.round(v * 10) / 10
  return { w: round(w), d: round(d), h: round(h) }
}

const SWATCHES = {
  charcoal: '#48494A',
  'black-brown': '#362C25',
  'dark gray': '#555555',
  'dark blue': '#203B59',
  walnut: '#76543E',
  oak: '#C3A16B',
  pine: '#D8B983',
  birch: '#DBC49C',
  beige: '#D5C4B0',
  brown: '#875F43',
  tan: '#BA8151',
  black: '#262626',
  gray: '#93918F',
  grey: '#93918F',
  white: '#EDEBE6',
  ivory: '#F6EDE1',
  cream: '#EBDCC4',
  natural: '#D6BF9B',
  green: '#617557',
  blue: '#657D94',
  yellow: '#D5AA45',
  red: '#A64637',
  pink: '#D7A39B',
  orange: '#C9753D',
}
function appearance(p) {
  const label = (
    p.name +
    ' ' +
    (p.color || '') +
    ' ' +
    (p.material || '') +
    ' ' +
    (p.pattern || '')
  ).toLowerCase()
  const match = Object.keys(SWATCHES).find((k) => label.includes(k))
  const color = SWATCHES[match] || '#BEB4A7'
  const wood = SWATCHES[label.match(/walnut|oak|birch|pine|black/)?.[0]] || '#B59570'
  const styles = Object.entries({
    minimal: /white|black|gray|grey|beige|oak|cream|modern/,
    japandi: /wood|pine|birch|bamboo|oak|beige|natural/,
    midcentury: /walnut|teak|tufted|mid-century|tan|brown|green/,
    industrial: /black|steel|metal|charcoal/,
    coastal: /blue|white|rattan|natural|jute/,
    classic: /rolled|tufted|leather|brown|wing|floral/,
  })
    .filter(([, pattern]) => pattern.test(label))
    .map(([id]) => id)
  const variant =
    label.match(/round|drum|stripe|grid|border|globe|cone|slats|upholstered|pedestal|arch|roll/)?.[0] || ''
  return { color, wood, colorName: String(p.color || match || '').slice(0, 70), styles, variant }
}

function matches(kind, label) {
  if (!Object.hasOwn(KINDS_RX, kind) || !KINDS_RX[kind].test(label)) return false
  if (kind === 'bed' && /\b(?:day ?bed|sofa bed|bed storage|underbed|bed base|bunk bed)\b/i.test(label)) return false
  if (kind === 'desk' && /desk chair|desk organizer|desk lamp/i.test(label)) return false
  if (kind === 'stool' && /bar|counter|step stool/i.test(label)) return false
  if (kind === 'bench' && /tv bench/i.test(label)) return false
  if (
    /\b(cover for|sofa cover|sofa frame|table top|pad|insert|replacement|bundle|set of|cushion cover)\b/i.test(
      label,
    )
  )
    return false
  if (kind !== 'sleeper' && /sofa bed/i.test(label)) return false
  return kind !== 'dtable' || !/coffee|side table|end table|nightstand/i.test(label)
}

// Nathan James publishes each standard piece at a dedicated product handle.
// Use the exact variant offered there. Ambiguous multi-variant products, bundles
// and package dimensions are not safe to carry into a single-piece cart.
function standalone(kind, name) {
  return (
    matches(kind, name) && !/\b(?:set|\d+[- ]?pack|floating|wall[- ](?:mounted|desk|shelf))\b/i.test(name)
  )
}

function nathanProduct(id, body, kind) {
  let offer, name, description, image, modelUrl
  if (body.trimStart().startsWith('{')) {
    let data
    try {
      data = JSON.parse(body)
    } catch {
      return null
    }
    if (data.handle !== id.handle || data.variants?.length !== 1 || data.requires_selling_plan) return null
    const v = data.variants[0]
    if (
      v?.available !== true ||
      !Number.isSafeInteger(v.id) ||
      !Number.isInteger(v.price) ||
      (v.quantity_rule?.min ?? 1) > 1
    )
      return null
    const source = (data.media || []).filter(m=>m?.media_type==='model').flatMap(m=>m.sources || [])
      .find(s=>s.mime_type==='model/gltf-binary' && /\.glb(?:\?|$)/i.test(s.url))
    modelUrl = asset(source?.url,'nathan')
    name = data.title
    description = data.description
    image = v.featured_image?.src || data.featured_image
    offer = { variantId: String(v.id), sku: v.sku, price: v.price / 100, color: v.title }
  } else {
    const product = structured(body).find((p) => p['@type'] === 'Product' && productURL(p.url) === id.url)
    if (!product) return null
    const options = [].concat(product.offers || [])
    const only = options[0]
    if (
      options.length !== 1 ||
      productURL(only?.url) !== id.url ||
      only.priceCurrency !== 'USD' ||
      !/\bInStock$/i.test(only.availability)
    )
      return null
    name = product.name
    description = product.description
    const photo = [].concat(product.image || [])[0]
    image = photo?.url || photo?.contentUrl || photo
    offer = {
      variantId: new URL(only.url).searchParams.get('variant'),
      sku: only.sku,
      price: Number(only.price),
      color: only.name,
    }
  }
  const { variantId, sku, price, color } = offer
  if (
    !/^\d{8,16}$/.test(variantId) ||
    !/^[A-Z0-9-]{2,48}$/i.test(sku || '') ||
    !Number.isFinite(price) ||
    price <= 0 ||
    price > 100000 ||
    typeof name !== 'string' ||
    !standalone(kind, name)
  )
    return null
  const desc = plain(String(description || ''))
  const block =
    desc.match(/\bDIMENSIONS\b\s*(.{1,200})/i)?.[1]?.split(/weight limit|materials|package/i)[0] || ''
  const sizes = {}
  for (const m of block.matchAll(
    /(width|height|length|depth|diameter)\s*:?\s*(\d+(?:\.\d+)?)\s*(?:inches|in\b|")/gi,
  )) {
    sizes[m[1].toLowerCase()] = m[2] + '"'
  }
  const dims = dimensions(
    {
      width: sizes.width || sizes.diameter,
      height: sizes.height,
      depth: sizes.depth || sizes.length || sizes.diameter,
    },
    '',
    kind,
  )
  const photo = asset(image, 'nathan')
  if (!dims || !photo) return null
  const material = desc.match(/\bSTYLE\b\s*([^:]{1,60}?)\s*DIMENSIONS/i)?.[1] || ''
  return {
    store: 'nathan',
    url: id.url,
    id: 'live-nathan-' + variantId,
    ...(modelUrl ? {modelUrl} : {}),
    sku: String(sku),
    variantId,
    name: plain(name).slice(0, 180),
    kind,
    price,
    dims,
    image: photo,
    ...appearance({ name, color, material }),
    availability: 'in_stock',
    sample: false,
    verifiedAt: new Date().toISOString(),
  }
}

async function nathanCollection(kind, signal) {
  if (!Object.hasOwn(NATHAN_COLLECTIONS, kind)) return []
  const url = NATHAN + 'collections/' + NATHAN_COLLECTIONS[kind]
  const html = await fetchWeb(url, {
    signal,
    format: 'raw',
    validateFinal: (u) => u.startsWith(NATHAN + 'collections/'),
  })
  const rows = new Map()
  for (const [card, handle] of html.matchAll(
    /<product-card\b[^>]*\bhandle="([a-z0-9-]+)"[^>]*>[\s\S]*?<\/product-card>/gi,
  )) {
    const name = plain(
      card.match(/class="product-card__title"[^>]*>\s*<a[^>]*>([^<]+)/i)?.[1] || handle.replaceAll('-', ' '),
    )
    const price = card.match(/\$([\d,.]+)\s*<\/sale-price>/i)?.[1]
    if (!standalone(kind, name)) continue
    rows.set(handle, {
      url: NATHAN + 'products/' + handle,
      name,
      price: price ? Number(price.replace(/,/g, '')) : null,
    })
  }
  if (!rows.size)
    for (const [, handle] of html.matchAll(
      /href="(?:https:\/\/nathanjames\.com)?\/products\/([a-z0-9-]+)["?]/gi,
    )) {
      rows.set(handle, { url: NATHAN + 'products/' + handle, name: handle.replaceAll('-', ' ') })
    }
  // A known single-piece anchor. Price, stock and dimensions are still checked live.
  if (rows.size && kind === 'coffee' && !rows.has(ASHER))
    rows.set(ASHER, { url: NATHAN + 'products/' + ASHER, name: 'Asher coffee table' })
  return [...rows.values()]
}

export function parseListing(input, html, kind) {
  const id = identity(input)
  if (!id || typeof html !== 'string' || !Object.hasOwn(KINDS_RX, kind)) return null
  if (id.store === 'nathan') return nathanProduct(id, html, kind)
  const { store, sku } = id
  const products = structured(html).filter((x) => [].concat(x['@type']).includes('Product'))
  const product = store === 'target' ? targetDetails(id, html, products, plain) : products.find((p) => {
    const ref = identity(p.url || p.offers?.url)
    if (ref && (ref.sku !== sku || ref.store !== store)) return false
    if (store === 'ikea' && p.sku && String(p.sku).replace(/\./g, '') !== sku) return false
    return ref || products.length === 1
  })
  if (!product && (store === 'ikea' || store === 'target' || products.length)) return null
  const text = plain(html)
  const headline =
    (store === 'wayfair' && html.match(/<h1\b[^>]*>([\s\S]{1,400}?)<\/h1>/i)?.[1]) ||
    html.match(/<h[12]\b[^>]*>([\s\S]{1,400}?)<\/h[12]>/i)?.[1]
  const name = plain(String(product?.name || headline || '')).slice(0, 180)
  if (!matches(kind, name)) return null
  const p = product || { name }
  const offers = [].concat(p.offers || [])
  const offer = offers.length <= 1 ? offers[0] : offers.find((o) => identity(o?.url)?.sku === sku)
  if (offers.length && !offer) return null
  const availability = String(offer?.availability || '')
  if (/outofstock|soldout|discontinued|backorder|preorder/i.test(availability)) return null
  if (offer?.priceCurrency && offer.priceCurrency !== 'USD') return null
  const ref = identity(offer?.url)
  if (ref && (ref.store !== store || ref.sku !== sku)) return null
  let wayfairPrice, wayfairSize, wayfairImage, retailVariant
  if (store === 'wayfair') {
    if (!html.toLowerCase().includes(sku.toLowerCase())) return null
    const raw = html.replaceAll('\\"', '"')
    const prefix = '"displayName":' + JSON.stringify(name) + ',"variantId":'
    const variant = raw
      .split(prefix)[1]
      ?.match(/^"([A-Za-z0-9_-]+)","displayListingVariantId":"([A-Za-z0-9]+)_/)
    if (!variant || variant[2].toLowerCase() !== sku.toLowerCase()) return null
    retailVariant = variant[1]
    const start = raw.indexOf(prefix + JSON.stringify(variant[1]) + ',"pricing":')
    if (start < 0) return null
    const priceBlock = raw.slice(start, start + 1800)
    wayfairPrice = priceBlock.match(
      /"priceVariation":"(?:SALE|PRIMARY)"[^{}]{0,120}"price":\{"__typename":"FixedPrice"[^{}]{0,130}"value":\{"amount":"([\d.]+)","currency":\{"code":"USD"/,
    )?.[1]
    if (!wayfairPrice) return null
    const imageTag =
      [...html.matchAll(/<img\b[^>]{0,4500}>/gi)].find((m) =>
        plain(m[0].match(/alt="([^"]+)"/)?.[1] || '').startsWith(name + ', '),
      )?.[0] || ''
    wayfairSize = plain(imageTag.match(/alt="([^"]+)"/)?.[1] || '').slice(name.length)
    wayfairImage = imageTag.match(/https:\/\/assets\.wfcdn\.com\/[^" ]+/i)?.[0]
  }
  const shown =
    wayfairPrice ||
    (store === 'article' &&
      text.includes(name) &&
      text.slice(text.indexOf(name) + name.length).match(/^\s*\$\s*([\d,.]+)/)?.[1])
  const price = Number(String(offer?.price ?? shown).replace(/,/g, ''))
  const dims = dimensions(p, wayfairSize ? 'General Dimensions ' + wayfairSize : text, kind)
  if (!Number.isFinite(price) || price <= 0 || price > 100000 || !dims) return null
  const image = [].concat(p.image || [])[0]
  const og = html.match(/<meta[^>]+(?:name|property)=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1]
  const photo = asset(image?.contentUrl || image?.url || image || og || wayfairImage, store)
  const model = asset(
    p.subjectOf?.contentUrl ||
      p.model?.contentUrl ||
      html.match(/<model-viewer\b[^>]*\bsrc=["']([^"']+\.glb(?:\?[^"']*)?)["']/i)?.[1],
    store,
  )
  const style = appearance(p)
  if (
    ['coffee', 'side', 'dtable'].includes(kind) &&
    dims.w === dims.d &&
    /Diameter/i.test(text.split('Packaging')[0])
  )
    style.variant = 'round'
  return {
    ...id,
    id: 'live-' + store + '-' + sku,
    ...(retailVariant ? { variantId: retailVariant } : {}),
    name,
    kind,
    price,
    dims,
    ...style,
    sample: false,
    image: photo || null,
    ...(model && /\.glb(?:\?|$)/i.test(model) ? { modelUrl: model } : {}),
    availability: /\bInStock$/i.test(availability) ? 'in_stock' : 'unknown',
    verifiedAt: new Date().toISOString(),
  }
}

export async function readListing(input, kind, { signal } = {}) {
  const url = productURL(input)
  if (!url || !Object.hasOwn(KINDS_RX, kind)) throw new Error('Unsupported furniture product')
  // The Asher PDP publishes an exact variant URL and product dimensions in JSON-LD.
  // Other handles use Shopify's much smaller public per-product response.
  const shopify = url.startsWith(NATHAN) && !url.endsWith(ASHER)
  const endpoint = shopify ? url + '.js' : url
  const raw = await fetchWeb(endpoint, {
    signal,
    format: 'raw',
    validateFinal: (final) => (shopify ? final === endpoint : productURL(final) === url),
  })
  return parseListing(url, raw, kind)
}

// Only parsed public products are cached. Never retain an address, a ZIP,
// search criteria or retailer HTML. Reverification bypasses this cache.
const cache = new Map()
async function cached(key, load) {
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value
  const value = await load()
  if (value && (!Array.isArray(value) || value.length)) {
    if (cache.size >= 192) cache.delete(cache.keys().next().value)
    cache.set(key, { value, expires: Date.now() + 300000 })
  }
  return value
}

async function discover(store, kind, signal, targetTerms = '') {
  if (store === 'target') {
    const hits = await searchImages('site:target.com/p/ ' + KINDS[kind].label + ' ' + targetTerms, { signal })
    return hits.flatMap(hit => {
      const ref = identity(hit.url)
      return ref?.store === 'target' && matches(kind, hit.title) ? [{ url: ref.url, name: hit.title }] : []
    })
  }
  if (store === 'nathan') return nathanCollection(kind, signal)
  if (seeds[kind]?.[store]?.length)
    return seeds[kind][store].flatMap((url) =>
      identity(url)?.store === store ? [{ url, name: url.split('/').at(-1).replaceAll('-', ' ') }] : [],
    )
  if (store === 'article' || store === 'wayfair') {
    const results = await searchWeb(
      (store === 'article' ? 'site:article.com/product/ "' : 'site:wayfair.com inurl:pdp "') +
        KINDS[kind].label +
        '"',
      { signal },
    )
    return results.flatMap(({ url, title }) => {
      const ref = identity(url)
      return ref?.store === store && matches(kind, title + ' ' + ref.url.replaceAll('-', ' '))
        ? [{ url: ref.url, name: title }]
        : []
    })
  }
  const html = await fetchWeb(IKEA + 'cat/' + COLLECTIONS[kind] + '/', {
    format: 'raw',
    signal,
    validateFinal: (u) => u.startsWith(IKEA + 'cat/'),
  })
  const rows = []
  const add = (raw, name, price) => {
    const ref = identity(raw)
    const label = name || ref?.url.split('/').at(-2).replaceAll('-', ' ')
    if (ref?.store === store && matches(kind, label) && !rows.some((x) => x.url === ref.url)) {
      rows.push({ url: ref.url, name: label, price: Number(price) || null })
    }
  }
  for (const graph of structured(html)) {
    const items = graph.mainEntity?.itemListElement || graph.itemListElement
    if (!Array.isArray(items)) continue
    for (const { item } of items) {
      if (item?.url)
        add(item.url, item.name, item.offers?.price ?? item.offers?.priceSpecification?.[0]?.price)
    }
  }
  if (!rows.length) {
    for (const [, url] of html.matchAll(
      /href=["']((?:https:\/\/www\.ikea\.com)?\/us\/en\/p\/[a-z0-9-]+\/)["']/gi,
    )) {
      add(new URL(url, IKEA).href)
      if (rows.length >= 24) break
    }
  }
  return rows
}

function prioritize(rows, brief, kind) {
  const budget = Number(brief.budget)
  const target = budget * (SHARES[brief.room][kind] || 0.1)
  const quantity = brief.quantities?.[kind] || SET_QTY[brief.room]?.[kind] || 1
  const colors = Array.isArray(brief.colors)
    ? brief.colors.slice(0, 8).filter((c) => /^#[0-9a-f]{6}$/i.test(c))
    : []
  const ranked = rows
    .filter((p) => !p.price || p.price * quantity <= budget)
    .map((item) => {
      const { color, styles } = appearance(item)
      const affinity = styles.filter((x) => Array.isArray(brief.styles) && brief.styles.includes(x)).length
      const direction = brief.inspiration?.direction
      const palette = [...colors, ...(direction?.colors || [])].filter(c => /^#[0-9a-f]{6}$/i.test(c))
      const distance = Math.min(45, ...palette.map((c) => deltaE(c, color)))
      const details = matchingTerms(item, direction).length
      return {
        ...item,
        score: Math.min(details, 3) + affinity * 0.5 - distance / 60 - Math.abs((item.price || target) - target) / target,
      }
    })
    .sort((a, b) => b.score - a.score)
  // Keep an affordable alternative even if the stylistic match scores lower.
  const cheap = ranked.filter((p) => p.price).sort((a, b) => a.price - b.price)[0]
  if (cheap && cheap !== ranked[0]) ranked.splice(1, 0, ranked.splice(ranked.indexOf(cheap), 1)[0])
  const anchor = ranked.findIndex((p) => p.url === NATHAN + 'products/' + ASHER)
  if (anchor > 1) ranked.splice(1, 0, ranked.splice(anchor, 1)[0])
  return ranked
}

async function concurrent(work, signal, run) {
  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.min(5, work.length) }, async () => {
      while (cursor < work.length && !signal.aborted) await run(work[cursor++])
    }),
  )
}

export async function searchFurniture(brief, { signal } = {}) {
  if (
    typeof brief?.room !== 'string' ||
    !Object.hasOwn(roomById, brief.room) ||
    !Number.isFinite(brief?.budget) ||
    brief.budget <= 0 ||
    !Array.isArray(brief.stores) ||
    brief.stores.length > 12 ||
    (Array.isArray(brief.kinds) && brief.kinds.length > Object.keys(KINDS).length)
  ) {
    throw new Error('Choose a room, a budget and at least one store')
  }
  const stores = SHOPPING_STORES.filter((s) => brief.stores.includes(s))
  if (!stores.length) throw new Error('Choose a supported retailer for live shopping')
  const room = roomById[brief.room]
  const kinds =
    Array.isArray(brief.kinds) && brief.kinds.length
      ? [...new Set(brief.kinds.filter((k) => Object.hasOwn(KINDS, k)))]
      : room.kinds
  if (!kinds.length) throw new Error('Choose at least one furniture type for this room')
  const todo = []
  for (const store of stores)
    for (const kind of kinds) {
      if (store === 'nathan' && !Object.hasOwn(NATHAN_COLLECTIONS, kind)) continue
      todo.push({ kind, store })
    }
  // The client sends one retailer and at most eight categories per batch.
  if (todo.length > 12) throw new Error('Split this search into smaller groups of pieces.')
  const timeout = AbortSignal.timeout(29000)
  const limit = signal ? AbortSignal.any([signal, timeout]) : timeout
  const warnings = new Set()
  const blocked = new Set()
  let fatal = false
  const failed = (store, e) => {
    if ([401, 402, 403, 429].includes(e.status) || /STRING_API_KEY/.test(e.message)) {
      blocked.add(store)
      if (!e.message.startsWith('Retailer')) fatal = true
    }
    warnings.add(
      { ikea: 'IKEA', article: 'Article', wayfair: 'Wayfair', nathan: 'Nathan James', target: 'Target' }[store] +
        ' · ' +
        (/^(?:Set STRING_API_KEY|String |Retailer |Unexpected retailer)/.test(e.message)
          ? e.message
          : 'Could not verify some items'),
    )
  }
  // Search once per retailer and batch for the shopper's actual aesthetic. Quotes, sizes
  // and prices still come from reading the individual product pages below.
  const terms = (brief.inspiration?.direction?.terms || []).filter(t => typeof t === 'string' && /^[a-z0-9][a-z0-9 -]{1,31}$/i.test(t)).slice(0, 3)
  const themed = new Map()
  const domains = { ikea: 'ikea.com/us/en/p/', article: 'article.com/product/', wayfair: 'wayfair.com', nathan: 'nathanjames.com/products/' }
  if (terms.length) await Promise.all(stores.filter(store => store !== 'target').map(async store => {
    const type = kinds.slice(0, 3).map(k => KINDS[k].label).join(' OR ')
    const query = 'site:' + domains[store] + ' (' + type + ') ' + terms.join(' ')
    try {
      const hits = await cached(query, () => searchWeb(query, { signal: limit }))
      themed.set(store, hits.flatMap(h => {
        const ref = identity(h.url)
        return ref?.store === store ? [{ url: ref.url, name: h.title }] : []
      }))
    } catch (err) { failed(store, err) }
  }))
  await concurrent(todo, limit, async (task) => {
    const { store, kind } = task
    if (fatal || blocked.has(store)) return
    try {
      const size = brief.sizes?.[kind]
      const hints = collection.filter((p) => p.kind === kind && p.store === store && fitsSize(p, size))
      // Size-specific snapshots guide URL selection only. Every proposed URL is read as a live PDP.
      const useHints = store === 'ikea' && hints.length && (size && size !== 'any' || !['sofa', 'armchair', 'coffee', 'side', 'rug', 'floorlamp', 'shelf', 'plant', 'media', 'nightstand', 'dresser', 'mirror', 'desk', 'chair', 'dtable', 'pouf'].includes(kind))
      const targetTerms = store === 'target' ? [size !== 'any' && size, ...terms].filter(Boolean).join(' ') : ''
      let rows = useHints ? hints : await cached([store, kind, targetTerms].join('-'), () => discover(store, kind, limit, targetTerms))
      if (store === 'target') rows = [...new Map([...rows, ...hints].map(row => [row.url, row])).values()]
      const extra = themed.get(store)?.filter(p => matches(kind, p.name)) || []
      if (extra.length) rows = [...new Map([...extra, ...rows].map(p => [p.url, p])).values()]
      if (kind === 'bed' && size && size !== 'any' && !hints.length && store === 'ikea') {
        const hits = await searchWeb('site:ikea.com/us/en/p/ "' + size + '" bed frame', { signal: limit })
        rows = [...hits.filter((h) => identity(h.url)?.store === store).map((h) => ({ url: productURL(h.url), name: h.title })), ...rows]
      }
      if (kind === 'bed' && size && size !== 'any') rows = rows.filter((p) => fitsSize({ kind, name: p.name }, size) || !/\b(?:twin|full|queen|king)\b/i.test(p.name))
      task.items = prioritize(rows, brief, kind)
    } catch (err) {
      failed(store, err)
    }
  })
  const queue = []
  for (let n = 0; n < 3; n++)
    for (const { kind, store, items } of todo) {
      const url = items?.[n]?.url
      if (url && queue.length < Math.min(20, 30 - todo.length) && !queue.some((entry) => entry.url === url))
        queue.push({ kind, store, url })
    }
  await concurrent(queue, limit, async (entry) => {
    const { url, kind, store } = entry
    if (fatal || blocked.has(store)) return
    try {
      const p = await cached(kind + url, () => readListing(url, kind, { signal: limit }))
      if (p && p.price <= brief.budget && fitsSize(p, brief.sizes?.[kind])) entry.product = p
    } catch (err) {
      failed(store, err)
    }
  })
  signal?.throwIfAborted()
  if (timeout.aborted) warnings.add('Search timed out. Showing completed product checks only.')
  const listings = queue.map((x) => x.product).filter(Boolean)
  const missing = kinds.filter((k) => !listings.some((p) => p.kind === k))
  if (missing.length)
    warnings.add(
      'No verified match within budget for ' +
        missing.map((k) => KINDS[k].label.toLowerCase()).join(', ') +
        '.',
    )
  const verified = new Set(listings.map(p => p.url))
  const targetLinks = []
  for (const { store, kind, items } of todo) {
    if (store !== 'target') continue
    for (const p of items || []) {
      const size = brief.sizes?.[kind]
      if (verified.has(p.url) || (kind === 'bed' && size && !fitsSize({ name: p.name, kind }, size))) continue
      targetLinks.push({ name: p.name, url: p.url, kind })
      verified.add(p.url)
      if (targetLinks.length >= 8) break
    }
    if (targetLinks.length >= 8) break
  }
  return { listings, warnings: [...warnings], ...(targetLinks.length ? { targetLinks } : {}) }
}
