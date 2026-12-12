import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { prepareCart } from '../server/cart.mjs'

const coffee = {
  store: 'ikea',
  sku: '804.499.01',
  price: 49.99,
  name: 'LACK',
  url: 'https://www.ikea.com/us/en/p/lack-coffee-table-white-80449901/?tracking=remove',
}
const armchair = {
  store: 'ikea',
  sku: '11223344',
  price: 229,
  name: 'Chair',
  url: 'https://www.ikea.com/us/en/p/armchair-yellow-s11223344/',
}
const sofa = {
  store: 'article',
  sku: '22557',
  price: 999,
  name: 'Timber',
  url: 'https://www.article.com/product/22557/timber-90-sofa-olio-green',
}
const cart = (...products) => ({
  store: products[0].store,
  zip: '10003',
  lines: products.map((product) => ({ product })),
})

test('invalid products cannot start a billable session', async (t) => {
  const http = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected request')
  })
  for (const url of [
    'https://www.ikea.com.evil.com/us/en/p/coffee-80449901/',
    'https://www.ikea.com/us/en/checkout/',
    'https://admin@www.ikea.com/us/en/p/coffee-80449901/',
    'http://ikea.com/us/en/p/coffee-80449901/',
    'https://www.ikea.com/us/en/p/coffee-99999999/',
    'https://127.0.0.1/us/en/p/coffee-80449901/',
  ]) {
    const out = await prepareCart(cart({ ...coffee, url }))
    assert.equal(out.status, 'failed')
    assert.equal(out.url, null)
  }
  for (const bad of [
    undefined,
    { store: '__proto__', lines: [] },
    cart(coffee, sofa),
    cart(...Array(17).fill(coffee)),
    { ...cart(coffee), zip: 'XX' },
  ]) {
    const out = await prepareCart(bad)
    assert.equal(out.status, 'failed')
  }
  assert.equal(http.mock.callCount(), 0)
})

function fakeKey(t) {
  const old = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'test-only'
  t.after(() => {
    if (old === undefined) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = old
  })
}

test('merge identical pieces, strip tracking, keep upstream errors private', async (t) => {
  fakeKey(t)
  t.mock.method(globalThis, 'fetch', () => Response.json({ detail: 'do not leak' }, { status: 401 }))
  const result = await prepareCart(cart(coffee, coffee))
  assert.equal(result.status, 'failed')
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].qty, 2)
  assert.equal(result.items[0].url.includes('?'), false)
  assert.doesNotMatch(JSON.stringify(result), /do not leak|test-only/)
})

test('failure after creation disposes session, never includes CDP details', async (t) => {
  fakeKey(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push([url, opts.method])
    return Response.json({ id: 'abc', cdpUrl: 'wss://browser.usestring.ai/cdp/very-private-token' })
  })
  t.mock.method(chromium, 'connectOverCDP', async (url) => {
    throw Error(url)
  })
  const result = await prepareCart(cart(coffee))
  assert.equal(result.status, 'failed')
  assert.deepEqual(
    calls.map((x) => x[1]),
    ['POST', 'DELETE'],
  )
  assert.doesNotMatch(JSON.stringify(result), /very-private-token/)
})

// These tests use a local Chromium against routed fixtures only. Set
// CHROMIUM_PATH to run when playwright-core has no locally installed browser.
const executablePath = process.env.CHROMIUM_PATH || chromium.executablePath()
const options = { skip: !existsSync(executablePath) && 'set CHROMIUM_PATH to run local browser tests' }
async function browserFixture(t, scenario) {
  fakeKey(t)
  const local = await chromium.launch({ executablePath, args: ['--no-sandbox'] })
  t.after(() => local.close())
  const context = await local.newContext()
  await context.newPage()
  const calls = [],
    navigations = []
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    navigations.push(url.pathname)
    if (url.pathname !== '/v/checkout/basket/show' && /checkout|payment|order/i.test(url.pathname))
      throw Error('checkout must never open')
    if (scenario === 'blocked')
      return route.fulfill({ status: 403, contentType: 'text/html', body: 'Access denied' })
    if (
      url.pathname === '/us/en/shoppingcart/' ||
      url.pathname === '/cart' ||
      url.pathname === '/v/checkout/basket/show'
    ) {
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<main><form onsubmit="event.preventDefault();quote.innerText=\'Delivery to \'+postal.value+\' $29.99\'"><input name="zip" id="postal"><button>Check delivery</button></form><p id="quote"></p><div id="rows"></div><aside><a href="' +
          armchair.url +
          '">Similar products</a><button>Add to bag</button></aside><a href="/checkout">Checkout</a></main>' +
          '<script>for(const k of Object.keys(localStorage)){const row=document.createElement("section"); row.dataset.variantId="wf42"; row.innerHTML=\'<a href="\'+k+\'">Product</a><input type="number" value="\'+localStorage[k]+\'"><span>$49.99</span><button>Remove</button>\'; rows.appendChild(row)}</script>',
      })
    }
    if (url.hostname === 'www.wayfair.com')
      return route.fulfill({
        contentType: 'text/html',
        body: '<div data-testing-id="Features_quantityStepper"></div><button data-testing-id="atc-button" data-variant-id="wf42" onclick="localStorage[location.pathname]=1">Add to cart</button>',
      })
    if (url.pathname.includes('armchair')) return route.fulfill({ status: 404, body: 'sold out' })
    const action = scenario === 'wrong quantity' ? '1' : 'qty.value'
    return route.fulfill({
      contentType: 'text/html',
      body:
        '<div class="js-add-to-cart-section"><input type="number" id="qty" value="1"><button onclick="localStorage[location.pathname]=' +
        action +
        ";this.textContent='Added to bag'\">Add to bag</button></div><aside><button>Add to bag</button></aside>",
    })
  })
  t.mock.method(chromium, 'connectOverCDP', async () => local)
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ url, method: opts.method, payload: opts.body && JSON.parse(opts.body) })
    assert.equal(opts.headers.Authorization, 'Bearer test-only')
    if (url.endsWith('/links')) {
      return Response.json(
        { url: 'https://browser.usestring.ai/live/private', expiresAt: '2026-12-12T15:10:00Z' },
        { status: 201 },
      )
    }
    return Response.json(
      {
        id: '123',
        expiresAt: '2026-12-12T15:08:00Z',
        watchUrl: 'https://browser.usestring.ai/watch/private',
        cdpUrl: 'wss://browser.usestring.ai/cdp/private',
      },
      { status: 201 },
    )
  })
  return { calls, navigations }
}

test('local browser adds actual requested quantity, hands off only a verified cart', options, async (t) => {
  const { calls, navigations } = await browserFixture(t)
  const watches = []
  const out = await prepareCart(cart(coffee, coffee), { onWatch: (url) => watches.push(url) })
  assert.equal(out.status, 'ready', JSON.stringify(out))
  assert.equal(out.items[0].verified, true)
  assert.deepEqual(out.deliveryQuote, { zip: '10003', text: 'Delivery to 10003 $29.99' })
  assert.equal(out.items[0].priceMatched, true)
  assert.equal(out.expiresAt, '2026-12-12T15:08:00.000Z')
  assert.equal(watches.length, 1)
  assert.equal(out.url, 'https://browser.usestring.ai/live/private')
  assert.equal(calls[0].payload.solve, 'off')
  assert.equal(calls[0].payload.record, false)
  assert.deepEqual(calls[0].payload.navigation.allow, ['ikea.com', '*.ikea.com'])
  assert.deepEqual(calls[1].payload, { type: 'takeover', ttl: '5m' })
  assert.equal(navigations.at(-1), '/us/en/shoppingcart/')
  assert.doesNotMatch(JSON.stringify(out), /cdp|test-only/)
})

test('Article product IDs and changed prices', options, async (t) => {
  await browserFixture(t)
  const out = await prepareCart(cart(sofa))
  assert.equal(out.status, 'partial')
  assert.equal(out.items[0].priceMatched, false)
  assert.match(out.warnings[0], /prices differ/)
})

test('recommended items do not count as cart lines', options, async (t) => {
  await browserFixture(t)
  const out = await prepareCart(cart(coffee, armchair))
  assert.equal(out.status, 'partial')
  assert.deepEqual(
    out.items.map((i) => i.verified),
    [true, false],
  )
})

test('if retailer differs on quantity, never report a verified item', options, async (t) => {
  const { calls } = await browserFixture(t, 'wrong quantity')
  const out = await prepareCart(cart(coffee, coffee))
  assert.equal(out.status, 'failed')
  assert.equal(out.url, null)
  assert.equal(calls.at(-1).method, 'DELETE')
  assert.match(out.items[0].reason, /contains 1 of 2/)
})

test('stop on access denied, never navigate further', options, async (t) => {
  const { calls, navigations } = await browserFixture(t, 'blocked')
  const out = await prepareCart(cart(coffee, armchair))
  assert.equal(out.status, 'failed')
  assert.match(out.warnings[0], /blocked access/)
  assert.equal(calls.at(-1).method, 'DELETE')
  assert.equal(navigations.length, 1)
})

test('throttle errors stop immediately with sanitized feedback', async (t) => {
  fakeKey(t)
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ message: 'private-debug' }, { status: 429 }),
  )
  const out = await prepareCart(cart(coffee))
  assert.equal(request.mock.callCount(), 1)
  assert.equal(out.status, 'failed')
  assert.equal(out.url, null)
  assert.match(out.warnings[0], /capacity/)
  assert.doesNotMatch(JSON.stringify(out), /private-debug/)
})

test('a timed-out caller gets no link, session cleaned up', async (t) => {
  fakeKey(t)
  const aborter = new AbortController(),
    calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push(opts.method)
    return Response.json({ id: '123', cdpUrl: 'wss://browser.usestring.ai/cdp/private' })
  })
  t.mock.method(chromium, 'connectOverCDP', async () => {
    aborter.abort(new DOMException('Time limit', 'TimeoutError'))
    return { close: async () => {} }
  })
  const out = await prepareCart(cart(sofa), { signal: aborter.signal })
  assert.equal(out.status, 'failed')
  assert.equal(out.url, null)
  assert.match(out.warnings[0], /stopped/)
  assert.deepEqual(calls, ['POST', 'DELETE'])
})

test('Wayfair verifies an exact product in the basket', options, async (t) => {
  const { navigations } = await browserFixture(t)
  const product = {
    store: 'wayfair',
    price: 49.99,
    sku: 'w115617506',
    variantId: 'wf42',
    name: 'Desk',
    url: 'https://www.wayfair.com/furniture/pdp/loon-peak-modern-minimalist-style-home-desk-w115617506.html',
  }
  const result = await prepareCart(cart(product))
  assert.equal(result.status, 'ready')
  assert.equal(navigations.at(-1), '/v/checkout/basket/show')
  assert.equal((await prepareCart(cart({ ...product, url: product.url + '?piid=42' }))).status, 'failed')
})

test(
  'Browser Use drives a real browser over local CDP and preserves the cart',
  {
    skip: options.skip || (!existsSync('server/browser-runtime.tar.gz') && !process.env.PLUMB_BROWSER_PYTHON),
  },
  async (t) => {
    const { driveCart } = await import('../server/driver.mjs')
    const local = await chromium.launchPersistentContext('', {
      executablePath,
      args: ['--no-sandbox', '--enable-automation', '--remote-debugging-port=0'],
    })
    t.after(() => local.close())
    const folder = await local.newCDPSession(local.pages()[0])
    const { arguments: args } = await folder.send('Browser.getBrowserCommandLine')
    const dir = args.find((a) => a.startsWith('--user-data-dir=')).split('=')[1]
    const [port, path] = (
      await (await import('node:fs/promises')).readFile(dir + '/DevToolsActivePort', 'utf8')
    ).split('\n')
    await local.route('**/*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<button style="width:120px;height:60px" onclick="localStorage.cart=1;this.textContent=\'Added to cart\'">Add to cart</button>',
      }),
    )
    const result = await driveCart(
      {
        endpoint: 'ws://127.0.0.1:' + port + path,
        items: [{ url: coffee.url, qty: 1 }],
        cart: 'https://www.ikea.com/us/en/shoppingcart/',
        action: '()=>({x:30,y:30})',
        rows: '()=>[localStorage.cart]',
      },
      AbortSignal.timeout(25000),
      () => {},
    )
    assert.deepEqual(result.rows, ['1'], JSON.stringify(result))
  },
)

test(
  'IKEA switches its primary button label after stepping to two and the basket must confirm Twin',
  options,
  async (t) => {
    const { pageAction, readCartRows, verifyRows } = await import('../server/cart.mjs')
    const b = await chromium.launch({ executablePath })
    t.after(() => b.close())
    const page = await b.newPage()
    const item = {
      sku: '00395252',
      kind: 'bed',
      requestedSize: 'Twin',
      qty: 2,
      price: 59,
      url: 'https://www.ikea.com/us/en/p/neiden-bed-frame-pine-00395252/',
    }
    const path = new URL(item.url).pathname
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<aside><button>Add to bag</button></aside><div class="js-add-to-cart-section"><div class="quantity-picker"><input id="qty" inputmode="numeric" value="1"><button aria-label="Increase quantity" onclick="qty.value=2;add.textContent=\'Add 2 items to cart\'">+</button></div><button id="add" onclick="document.body.dataset.qty=qty.value">Add to bag</button></div>',
      }),
    )
    await page.goto(item.url)
    for (const control of ['quantity', 'add']) {
      const action = await page.evaluate(pageAction, { path, qty: 2, pointer: true })
      assert.equal(action.control, control)
      await page.mouse.click(action.x, action.y)
    }
    assert.equal(await page.locator('body').getAttribute('data-qty'), '2')
    await page.setContent(
      '<main><section><a href="' +
        item.url +
        '">NEIDEN Twin</a><input type="number" value="2"><p>$118.00</p></section></main>',
    )
    const rows = await page.evaluate(readCartRows, [item])
    verifyRows([item], rows)
    assert.equal(item.verified, true)
    assert.equal(item.priceMatched, true)
  },
)

test(
  'IKEA can set the exact quantity in the basket when the product page only offers Add',
  options,
  async (t) => {
    const { pageAction, readCartRows, verifyRows } = await import('../server/cart.mjs')
    const browser = await chromium.launch({ executablePath })
    t.after(() => browser.close())
    const page = await browser.newPage()
    const item = {
      sku: '00395252',
      kind: 'bed',
      name: 'NEIDEN Twin',
      price: 59,
      requestedSize: 'Twin',
      qty: 2,
      url: 'https://www.ikea.com/us/en/p/neiden-bed-frame-pine-00395252/',
    }
    const basket = 'https://www.ikea.com/us/en/shoppingcart/'
    await page.route('**/*', (route) => {
      const html =
        route.request().url() === item.url
          ? '<button onclick="sessionStorage.qty=1">Add to cart</button>'
          : '<main><section><a href="' +
            item.url +
            '">NEIDEN Twin</a><span>$59</span><input id="qty" type="number" aria-label="Enter quantity of NEIDEN, pine, Twin"><button aria-label="Increase quantity of NEIDEN, pine, Twin" onclick="sessionStorage.qty=++qty.value">+</button></section></main><script>qty.value=sessionStorage.qty</script>'
      return route.fulfill({ contentType: 'text/html', body: html })
    })
    await page.goto(item.url)
    const add = await page.evaluate(pageAction, { path: new URL(item.url).pathname, qty: 2, pointer: true })
    assert.equal(add.control, 'add')
    await page.mouse.click(add.x, add.y)
    await page.goto(basket)
    const opts = { items: [item], adjust: true, attempted: {} }
    const step = await page.evaluate(readCartRows, opts)
    assert.equal(step.sku, item.sku)
    assert.equal(await page.evaluate(readCartRows, { ...opts, attempted: { [item.sku]: step.from } }), null)
    await page.mouse.click(step.x, step.y)
    await page.reload()
    verifyRows([item], await page.evaluate(readCartRows, [item]))
    assert.equal(item.verified, true)
    assert.equal(item.priceMatched, true)
    await page.evaluate(() => (document.querySelector('section span').innerHTML = '<del>$59</del> $49'))
    const sale = { ...item, verified: false, priceMatched: false }
    verifyRows([sale], await page.evaluate(readCartRows, [sale]))
    assert.equal(sale.priceMatched, false)
  },
)

test(
  'Nathan James verifies the SKU, variant, final unit price and currency inside the basket',
  options,
  async (t) => {
    const { shopifyRows } = await import('../server/retail.mjs')
    const browser = await chromium.launch({ executablePath })
    t.after(() => browser.close())
    const page = await browser.newPage()
    let currency = 'USD'
    await page.route('https://nathanjames.com/**', (route) =>
      route.request().url().endsWith('/cart.js')
        ? route.fulfill({
            json: {
              currency,
              items: [
                { sku: '54001', variant_id: 40110879014998, quantity: 2, price: 13000, final_price: 11999 },
              ],
            },
          })
        : route.fulfill({ contentType: 'text/html', body: '<main>Shopping cart</main>' }),
    )
    await page.goto('https://nathanjames.com/cart')
    assert.deepEqual(await page.evaluate(shopifyRows), [
      { sku: '54001', id: '40110879014998', qty: 2, price: 11999 },
    ])
    currency = 'CAD'
    assert.equal(await page.evaluate(shopifyRows), null)
  },
)
