// Plumb never owns a shopper's retail credentials or pays for an order.
// One isolated, short-lived String Browser per store. Session handles, watch
// links and takeover links are bearer capabilities; never log or persist them.
import { driveCart, hasDriver } from './driver.mjs'
import { retailCart } from './retail.mjs'
const API = 'https://browser.usestring.ai/v1/sessions'
const STORES = {
  wayfair: {
    name: 'Wayfair',
    domain: 'wayfair.com',
    path: /^\/[a-z0-9-]+\/pdp\/[a-z0-9-]+-([a-z]+\d+)\.html$/i,
    cart: 'https://www.wayfair.com/v/checkout/basket/show',
  },
  ikea: {
    name: 'IKEA',
    domain: 'ikea.com',
    path: /^\/us\/en\/p\/[a-z0-9-]+-s?(\d{8})\/?$/i,
    cart: 'https://www.ikea.com/us/en/shoppingcart/',
  },
  article: {
    name: 'Article',
    domain: 'article.com',
    path: /^\/product\/(\d{1,10})\/[a-z0-9-]+\/?$/i,
    cart: 'https://www.article.com/cart',
  },
}

class CartError extends Error {}

function productURL(candidate, spec) {
  if (typeof candidate !== 'string' || candidate.length > 800) return
  let u
  try {
    u = new URL(candidate)
  } catch {
    return
  }
  if (
    !u ||
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    ![spec.domain, 'www.' + spec.domain].includes(u.hostname)
  )
    return
  if (spec === STORES.wayfair && (u.search || u.hash)) return
  const sku = u.pathname.match(spec.path)?.[1]
  if (sku) return { url: 'https://www.' + spec.domain + u.pathname, sku }
}

function normalizeCart({ store, lines, zip }) {
  if (
    typeof store !== 'string' ||
    !Object.hasOwn(STORES, store) ||
    !Array.isArray(lines) ||
    !lines.length ||
    lines.length > 16 ||
    (zip && (typeof zip !== 'string' || !/^\d{5}$/.test(zip)))
  ) {
    throw new CartError(
      'Choose one supported US store and 1–16 items. Enter a five-digit ZIP or leave it blank.',
    )
  }
  const bySku = new Map()
  for (const line of lines) {
    const p = line?.product
    const id = productURL(p?.url, STORES[store])
    const qty = line?.qty ?? 1
    const sku = String(p?.sku ?? '')
      .replace(/\./g, '')
      .replace(/^s/i, '')
    if (
      !id ||
      p.store !== store ||
      (sku && sku !== id.sku) ||
      typeof p.name !== 'string' ||
      !p.name.trim() ||
      !Number.isInteger(qty) ||
      qty < 1 ||
      !Number.isFinite(p.price) ||
      p.price <= 0
    ) {
      throw new CartError(
        'One item is missing a valid retailer page, matching item number, price or quantity. Refresh live products.',
      )
    }
    const prev = bySku.get(id.sku)
    if (prev && prev.price !== p.price)
      throw new CartError('Conflicting prices for one item. Refresh live products.')
    bySku.set(id.sku, {
      ...id,
      qty: (prev?.qty || 0) + qty,
      price: p.price,
      name: p.name.trim().slice(0, 160),
      verified: false,
    })
  }
  const items = [...bySku.values()]
  if (items.reduce((n, i) => n + i.qty, 0) > 16) throw new CartError('Prepare up to 16 pieces at once.')
  return items
}

async function sessionRequest(path, payload, signal) {
  const key = process.env.STRING_API_KEY || process.env.STRING_KEY
  if (!key) throw new CartError('String Browser needs a server-side API key to prepare live carts.')
  const deadline = AbortSignal.timeout(9000)
  const response = await fetch(API + path, {
    method: payload ? 'POST' : 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    body: payload && JSON.stringify(payload),
  })
  if (!response.ok) {
    const msg = {
      401: 'Check the server’s String API key.',
      402: 'Check the String plan or credits.',
      403: 'String denied browser access.',
      429: 'String browser capacity reached. Try again later.',
    }
    throw new CartError(
      msg[response.status] || 'String Browser could not prepare a session (' + response.status + ').',
    )
  }
  if (payload) return response.json()
}

// Never echo an upstream error: browser diagnostics may contain the private CDP URL.
function signedURL(value, protocol) {
  const u = typeof value === 'string' && new URL(value)
  if (
    !u ||
    u.protocol !== protocol ||
    !(u.hostname === 'browser.usestring.ai' || u.hostname.endsWith('.browser.usestring.ai')) ||
    u.port ||
    u.username ||
    u.password ||
    u.searchParams.has('key')
  ) {
    throw new CartError('String did not return a valid session link.')
  }
  return u.href
}

async function checkPage(page, status) {
  if (
    [401, 403, 407, 429].includes(status) ||
    /access denied|request blocked|verify (?:you are|that you are|you're) (?:a )?human|are you (?:a )?robot|complete the captcha|unusual traffic|enable cookies to continue|sign in to continue|just a moment\.\.\./i.test(
      (await page.title()) + ' ' + (await page.locator('body').innerText()).slice(0, 1200),
    )
  ) {
    throw new CartError(
      'The store blocked access or required verification. Automation stopped. Use the product links directly.',
    )
  }
}

async function navigate(page, url) {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 11500 })
  await checkPage(page, response?.status())
  if (!response?.ok()) return false
  // Decline optional cookies only; do not consent or interact with login prompts.
  const decline = page
    .getByRole('button', { name: /^(reject all|reject optional cookies|decline all)$/i })
    .first()
  if (await decline.isVisible()) await decline.click({ timeout: 1200 })
  return true
}

// Avoid recommendation and bundle buttons. When more than one add button
// remains outside a dedicated purchase area, decline to guess.
async function addItem(page, spec, item) {
  if (!(await navigate(page, item.url)) || productURL(page.url(), spec)?.sku !== item.sku) {
    item.reason = 'The store no longer shows this exact product.'
    return
  }
  const add = page.getByRole('button', {
    name: /^add to (?:shopping )?(?:bag|cart)(?:\s*[-–:]\s*\$[\d.,]+)?$/i,
  })
  await add.first().waitFor({ state: 'visible', timeout: 5800 })
  const dedicated = page
    .locator(
      '.js-add-to-cart-section,.js-buy-module,[data-testid="product-buy-box"],[data-testid="product-details"]',
    )
    .getByRole('button', { name: /^add to (?:shopping )?(?:bag|cart)$/i })
  const candidates = (await dedicated.count()) ? dedicated : add
  if ((await candidates.count()) !== 1 || !(await candidates.isEnabled())) {
    item.reason = 'No unambiguous, available add button.'
    return
  }
  await checkPage(page)
  if (productURL(page.url(), spec)?.sku !== item.sku) return
  const activeSku = await page
    .locator('.js-product-pip[data-product-no]')
    .first()
    .getAttribute('data-product-no', { timeout: 300 })
    .catch(() => null)
  if (activeSku && activeSku.replace(/\./g, '') !== item.sku) return
  let setQty = false
  if (item.qty > 1) {
    const picker = page.locator(
      '.js-add-to-cart-section, .js-buy-module, [data-testid="product-details"], [data-testid="product-buy-box"]',
    )
    const field = picker.locator('input[type=number],input[inputmode=numeric],select[aria-label*=quantity i]')
    if ((await field.count()) === 1 && (await field.isVisible())) {
      if (await field.evaluate((el) => el.tagName === 'SELECT')) await field.selectOption(String(item.qty))
      else {
        await field.fill(String(item.qty))
        await field.blur()
      }
      setQty = (await field.inputValue()) === String(item.qty)
      if (!setQty) return
    }
  }
  const before = await page
    .locator('a[data-tracking-label="shopping-cart"], a[href="/cart"]')
    .first()
    .textContent({ timeout: 250 })
    .catch(() => '')
  await candidates.click({ timeout: 3000 })
  // Brief wait for the retailer's cart write. Final verification is on the
  // actual cart page. Never retry a click whose outcome is ambiguous.
  await page
    .waitForFunction(
      (previous) => {
        const count = document.querySelector(
          'a[data-tracking-label="shopping-cart"], a[href="/cart"]',
        )?.textContent
        return (
          (count && count !== previous) ||
          /added to (?:your )?(?:shopping )?(?:cart|bag)|view (?:bag|cart)|continue (?:to )?(?:bag|cart)/i.test(
            document.body.innerText,
          )
        )
      },
      before,
      { timeout: 2200 },
    )
    .catch(() => {})
  await checkPage(page)
  if (item.qty > 1 && !setQty) {
    // Some stores only allow editing quantity after addition.
    item.reason = 'Confirm quantity in the retailer cart.'
  }
}

// Runs in the retail cart. A recommendation link alone is never proof of an
// addition. Match the exact product and a quantity control in the same row.
function readCartRows(items) {
  const rows = []
  const live = (el) => !!el.getClientRects().length
  const controls = document.querySelectorAll(
    'input[type=number],input[inputmode=numeric],input[aria-label*=quantity i],select,[role=spinbutton],button[aria-label*=quantity i]',
  )
  for (const field of controls) {
    if (!live(field)) continue
    const qty = Number(field.value || field.getAttribute('aria-valuenow') || field.textContent.trim())
    if (!Number.isInteger(qty) || qty <= 0) continue
    let row = field
    for (let n = 0; n < 9 && row.parentElement; n++) {
      row = row.parentElement
      if (['MAIN', 'BODY', 'HTML'].includes(row.tagName)) break
      const links = Array.from(row.querySelectorAll('a[href]'), (a) => a.pathname)
      const copy = row.innerText
      const ids = items.filter(
        ({ sku, url }) =>
          links.some((href) =>
            url.includes('www.wayfair.com/')
              ? href === new URL(url).pathname
              : url.includes('www.ikea.com/')
                ? href.replace(/\/$/, '').endsWith(sku)
                : href.startsWith('/product/' + sku + '/'),
          ) ||
          (url.includes('www.ikea.com/') &&
            copy.includes(sku.slice(0, 3) + '.' + sku.slice(3, 6) + '.' + sku.slice(6))),
      )
      if (ids.length > 1 || row.querySelectorAll('a[href*="/product/"],a[href*="/us/en/p/"]').length > 4)
        break
      if (ids.length === 1 && !/add to (?:bag|cart)/i.test(copy)) {
        const priceTexts = copy.match(/\$\s*[\d,]+(?:\.\d{1,2})?/g) || []
        rows.push({ sku: ids[0].sku, qty, prices: priceTexts.map((s) => Number(s.replace(/[^\d.]/g, ''))) })
        break
      }
    }
  }
  return rows
}

// Only use a dedicated, visible ZIP control in the shopping bag. No
// login, checkout, address fields, ambiguous form submission or guessing.
async function cartDelivery(page, zip) {
  if (!zip) return null
  const quote = () =>
    page.evaluate((expected) => {
      for (const candidate of document.querySelectorAll(
        '[role="status"],p,[data-testid*="delivery" i],[class*="delivery" i],[class*="shipping" i]',
      )) {
        const text = candidate.innerText?.replace(/\s+/g, ' ').trim()
        if (
          !candidate.getClientRects().length ||
          !text ||
          text.length > 240 ||
          !text.split(/\D+/).includes(expected) ||
          !/deliver|shipping|ships? to/i.test(text)
        )
          continue
        if (
          /\$[\d.,]+|free (?:delivery|shipping)|[0-9]+ (?:business )?days?|(?:mon|tues|wednes|thurs|fri|satur|sun)day|unavailable|cannot deliver/i.test(
            text,
          )
        )
          return { zip: expected, text }
      }
      return null
    }, zip)
  const already = await quote()
  if (already) return already
  const field = page.locator(
    'main input:is([autocomplete="postal-code"],[name*="zip" i],[aria-label*="zip" i],[placeholder*="zip" i]):visible',
  )
  if ((await field.count()) !== 1) return null
  const submit = field.locator('xpath=ancestor::form[1]').getByRole('button', {
    name: /^(check (?:delivery|availability|shipping)|estimate shipping|apply(?: zip code)?|update(?: zip code)?|calculate shipping)$/i,
  })
  if ((await submit.count()) !== 1) return null
  try {
    await field.fill(zip, { timeout: 1000 })
    await submit.click({ timeout: 1200 })
  } catch {
    return null
  }
  for (let i = 0; i < 6; i++) {
    await checkPage(page)
    const result = await quote()
    if (result) return result
    await page.waitForTimeout(250)
  }
  return null
}

async function fillCart(page, spec, items, zip, signal, progress) {
  page.setDefaultTimeout(3000)
  for (const [index, item] of items.entries()) {
    signal.throwIfAborted()
    progress('Checking ' + spec.name + ' item ' + (index + 1) + ' of ' + items.length)
    try {
      await addItem(page, spec, item)
    } catch (err) {
      if (err instanceof CartError) throw err
      signal.throwIfAborted()
      await checkPage(page)
      item.reason = 'Store did not confirm the add action.'
    }
  }
  progress('Verifying item numbers and quantities in the ' + spec.name + ' cart')
  if (
    !(await navigate(page, spec.cart)) ||
    new URL(page.url()).pathname.replace(/\/$/, '') !== new URL(spec.cart).pathname.replace(/\/$/, '')
  ) {
    throw new CartError('The retailer did not open its shopping cart.')
  }
  const deliveryQuote = await cartDelivery(page, zip)
  let rows = []
  for (let i = 0; i < 14; i++) {
    signal.throwIfAborted()
    await checkPage(page)
    rows = await page.evaluate(readCartRows, items)
    if (items.every((item) => rows.some((row) => row.sku === item.sku))) break
    await page.waitForTimeout(300)
  }
  verifyRows(items, rows)
  return deliveryQuote
}

function verifyRows(items, rows) {
  for (const item of items) {
    const matches = rows.filter((row) => row.sku === item.sku)
    if (matches.length === 1 && matches[0].qty === item.qty) {
      item.verified = true
      delete item.reason
      item.priceMatched = matches[0].prices.some(
        (n) => n === item.price || n === Math.round(item.price * item.qty * 100) / 100,
      )
    } else if (matches.length === 1)
      item.reason = 'Cart contains ' + matches[0].qty + ' of ' + item.qty + ' requested.'
    else item.reason ||= 'Item or quantity could not be verified in the cart.'
  }
}

// String Browser also offers a Streamable HTTP driver when the host lacks CDP sockets.
// Only server-owned scripts and canonical retail URLs are used here. Never run instructions from pages.
async function interact(sessionId, actions, signal) {
  const response = await fetch('https://browser.usestring.ai/mcp', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: {
      authorization: 'Bearer ' + (process.env.STRING_API_KEY || process.env.STRING_KEY),
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'browser_interact', arguments: { sessionId, actions } },
    }),
  })
  if (!response.ok) throw new CartError('String Browser interaction failed (' + response.status + ').')
  const text = await response.text()
  const { result } = JSON.parse(text.trimStart().startsWith('{') ? text : text.split('data: ').at(-1))
  if (!result || result.isError) throw new CartError('String Browser could not complete the page action.')
  const steps = JSON.parse(result.content[0].text.split('\n\n')[0]).steps
  if (!steps?.length || steps.some((s) => !s.ok))
    throw new CartError('Retailer page interaction was interrupted.')
  return steps.at(-1).result
}

function pageAction(path, qty, pointer = false) {
  if (
    /access denied|request blocked|verify (?:you are|that you are|you're) (?:a )?human|are you (?:a )?robot|complete the captcha|unusual traffic|enable cookies to continue|sign in to continue|just a moment\.\.\./i.test(
      document.title + ' ' + document.body.innerText.slice(0, 1200),
    )
  )
    return 'blocked'
  if (location.pathname.replace(/\/$/, '') !== path.replace(/\/$/, '')) return 'mismatch'
  if (!qty) return 'cart'
  const active = document.querySelector('.js-product-pip[data-product-no]')?.dataset.productNo
  if (active && !path.replace(/\/$/, '').endsWith(active.replaceAll('.', ''))) return 'mismatch'
  const buttons = [...document.querySelectorAll('button')].filter(
    (b) => b.getClientRects().length && !b.disabled,
  )
  buttons.find((b) => /^(reject all|reject optional cookies|decline all)$/i.test(b.innerText.trim()))?.click()
  const add = buttons.filter(
    (b) =>
      !b.closest(
        'aside,[data-test-id="ListingCard"],[data-testing-id="ListingCard"],[data-rtl-id="ListingCard"]',
      ) && /^add to (?:shopping )?(?:bag|cart)$/i.test((b.getAttribute('aria-label') || b.innerText).trim()),
  )
  const area =
    '.js-add-to-cart-section,.js-buy-module,[data-testid="product-buy-box"],[data-testid="product-details"]'
  const scoped = add.filter((b) => b.closest(area) || b.matches('[data-test="add-to-cart-button"]'))
  const wayfair = location.hostname === 'www.wayfair.com'
  const choices = wayfair
    ? add.filter(
        (b) =>
          b.matches('[data-testing-id="atc-button"]') &&
          b === document.querySelector('[data-testing-id="atc-button"]') &&
          document.querySelector(
            '[data-test-id="Features_quantityStepper"],[data-testing-id="Features_quantityStepper"],[data-rtl-id="Features_quantityStepper"]',
          ),
      )
    : scoped.length
      ? scoped
      : add
  if (choices.length !== 1) return 'unavailable'
  const button = choices[0]
  if (qty > 1) {
    const input = wayfair
      ? document.querySelector(
          'input[data-testing-id="Features_quantityStepper-numberInput"],input[data-test-id="Features_quantityStepper-numberInput"]',
        )
      : button.closest(area)?.querySelector('input[type="number"],input[inputmode="numeric"]')
    if (!input) return 'quantity'
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(qty))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    input.blur()
    if (+input.value !== qty) return 'quantity'
  }
  if (pointer) {
    button.scrollIntoView({ block: 'center', behavior: 'instant' })
    const rect = button.getBoundingClientRect(),
      x = rect.left + rect.width / 2,
      y = rect.top + rect.height / 2
    if (!button.contains(document.elementFromPoint(x, y))) return 'waiting'
    return { x, y }
  }
  button.click()
  return 'clicked'
}
async function httpCart(id, spec, items, signal, progress) {
  const access = async (url, qty) => {
    const args = JSON.stringify(new URL(url).pathname) + ',' + Number(qty)
    const result = await interact(
      id,
      [
        { type: 'navigate', url },
        { type: 'wait', milliseconds: 1250 },
        { type: 'evaluate', function: '() => (' + pageAction.toString() + ')(' + args + ')' },
      ],
      signal,
    )
    if (result === 'blocked') throw new CartError('The retailer requires verification. Automation stopped.')
    return result
  }
  for (const [i, item] of items.entries()) {
    progress('Checking ' + spec.name + ' item ' + (i + 1) + ' of ' + items.length)
    const state = await access(item.url, item.qty)
    if (state !== 'clicked') item.reason = 'No available exact item or quantity control.'
  }
  progress('Checking bag contents and prices')
  if ((await access(spec.cart, 0)) !== 'cart') throw new CartError('Cart could not be opened.')
  const itemsJSON = JSON.stringify(items.map(({ url, sku }) => ({ url, sku })))
  const rows = await interact(
    id,
    [
      { type: 'wait', milliseconds: 1000 },
      { type: 'evaluate', function: '() => (' + readCartRows.toString() + ')(' + itemsJSON + ')' },
    ],
    signal,
  )
  verifyRows(items, rows)
  return null
}

export async function prepareCart(input, { signal, onProgress = () => {}, onWatch } = {}) {
  const store = typeof input?.store === 'string' ? input.store : ''
  let items = [],
    browser,
    path,
    keep = false
  const warnings = []
  const deadline = AbortSignal.timeout(process.env.PLUMB_CART_TRANSPORT === 'http' ? 140000 : 46000)
  const budget = signal ? AbortSignal.any([signal, deadline]) : deadline
  const stop = () => browser?.close().catch(() => {})
  const failed = (reason) => ({
    store,
    items,
    status: 'failed',
    url: null,
    expiresAt: null,
    warnings: [reason],
  })
  try {
    if (store === 'nathan')
      return await retailCart(
        input,
        budget,
        onProgress,
        interact,
        () =>
          sessionRequest(
            '',
            {
              timeout: '2m',
              keepAlive: true,
              idle: '2m',
              solve: 'off',
              record: false,
              navigation: { allow: ['nathanjames.com', '*.nathanjames.com'] },
            },
            budget,
          ),
        (id) => sessionRequest('/' + encodeURIComponent(id), null),
      )
    items = normalizeCart(input || {})
    const spec = STORES[store]
    budget.throwIfAborted()
    onProgress('Starting a private ' + spec.name + ' session')
    const session = await sessionRequest(
      '',
      {
        timeout: '5m',
        keepAlive: true,
        idle: '5m',
        solve: 'off',
        takeover: true,
        record: false,
        navigation: { allow: [spec.domain, '*.' + spec.domain] },
      },
      budget,
    )
    if (!session?.id) return failed('String did not return a browser session.')
    path = '/' + encodeURIComponent(session.id)
    if (session.watchUrl && onWatch) onWatch(signedURL(session.watchUrl, 'https:'))
    let deliveryQuote
    const transport = process.env.PLUMB_CART_TRANSPORT
    let started = false
    if (
      hasDriver() &&
      (transport === 'browser-use' ||
        (!transport && (process.env.NETLIFY || process.env.SITE_ID || globalThis.Netlify?.context)))
    ) {
      const result = await driveCart(
        {
          endpoint: signedURL(session.cdpUrl, 'wss:'),
          cart: spec.cart,
          items,
          action: pageAction.toString(),
          rows: readCartRows.toString(),
        },
        budget,
        () => {
          started = true
          onProgress('Browser Use is checking ' + spec.name)
        },
      ).catch(() => null)
      budget.throwIfAborted()
      if (started) {
        if (result?.error === 'blocked')
          return failed('The retailer requires verification. Automation stopped.')
        if (result?.error === 'rejected') return failed('The retailer declined the cart update.')
        if (!Array.isArray(result?.rows)) return failed('Browser Use could not confirm the retailer cart.')
        const states = {
          waiting: 'An overlay covered the add button.',
          unavailable: 'No unique add button was available.',
          quantity: 'The requested quantity was unavailable.',
          mismatch: 'The store changed the product.',
          redirect: 'The store redirected the product page.',
          empty: 'The store returned an empty cart.',
          clicked: 'The store did not confirm the product and quantity.',
          unloaded: 'The product page did not load.',
        }
        for (const [index, item] of items.entries()) {
          const state = result.actions?.[index]
          if (Object.hasOwn(states, state)) item.reason = states[state]
        }
        verifyRows(items, result.rows)
      } else onProgress('Using Playwright in the same String session')
    }
    if (transport === 'http') {
      deliveryQuote = await httpCart(session.id, spec, items, budget, onProgress)
    } else if (!started) {
      const { chromium } = await import('playwright-core')
      browser = await chromium.connectOverCDP(signedURL(session.cdpUrl, 'wss:'), { timeout: 7500 })
      budget.addEventListener('abort', stop, { once: true })
      budget.throwIfAborted()
      const context = browser.contexts()[0]
      const page = context.pages()[0] || (await context.newPage())
      deliveryQuote = await fillCart(page, spec, items, input.zip, budget, onProgress)
    }
    const verified = items.filter((i) => i.verified)
    if (!verified.length)
      return failed(
        items[0]?.reason || 'No items could be verified. Open the retailer links to review them directly.',
      )
    if (verified.length < items.length)
      warnings.push('Some items or quantities could not be verified. Check the cart before continuing.')
    if (verified.some((i) => !i.priceMatched))
      warnings.push('Some retailer prices differ or could not be confirmed. Review the retailer total.')
    warnings.push(
      'Delivery and taxes require retailer confirmation. This private browser may record control sessions. Do not sign in or enter payment information.',
    )
    const link = await sessionRequest(path + '/links', { type: 'takeover', ttl: '5m' }, budget)
    const url = signedURL(link.url, 'https:')
    const expiresAt = new Date(
      Math.min(Date.parse(link.expiresAt), Date.parse(session.expiresAt || link.expiresAt)),
    ).toISOString()
    budget.throwIfAborted()
    keep = true
    return {
      store,
      items,
      deliveryQuote,
      handoff: 'string',
      status: verified.length === items.length ? 'ready' : 'partial',
      warnings,
      url,
      expiresAt,
    }
  } catch (err) {
    if (budget.aborted) return failed('Cart preparation stopped before handoff. No order was placed.')
    return failed(
      err instanceof CartError
        ? err.message
        : 'Could not connect to String Browser or the retailer. Try the product links.',
    )
  } finally {
    budget.removeEventListener('abort', stop)
    await stop()
    if (!keep && path) await sessionRequest(path, null).catch(() => {})
  }
}
