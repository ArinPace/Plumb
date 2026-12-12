// Run against a freshly built preview or a deployed URL. No signups or cart requests.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { preview } from 'vite'
const target = process.env.PLUMB_TEST_URL
const server = target ? null : await preview({ preview: { host: '127.0.0.1', port: 5178, strictPort: true } })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  proxy: target && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const click = (label) => page.getByText(label, { exact: true }).first().click()
  const base = target || 'http://127.0.0.1:5178'
  const status = await page.request.get(new URL('/api/status', base).href)
  assert.equal(status.status(), 200)
  const features = await status.json()
  assert.equal(typeof features.live, 'boolean')
  const gated = await page.request.post(new URL('/api/cart', base).href, { data: { lines: [] } })
  assert.equal(gated.status(), 401)
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  await click('Try a home office')
  await page.waitForSelector('.stage-wrap canvas')
  assert.equal(await page.locator('.concept-grid button').count(), 3)
  await click('Compare')
  await page.locator('.panel-foot button').click()
  assert.equal(await page.locator('.cart-line').count(), 3)
  const direct = page.locator('.checkout-dialog a.btn')
  const url = await direct.getAttribute('href')
  assert.equal(
    url,
    'https://nathanjames.com/cart/40110879014998:1,40526020313174:1,41608875671638:1?storefront=true',
  )
  await page.locator('summary').first().click()
  await page.locator('.agent input[type=number]').fill('50')
  await page.waitForSelector('.checkout-dialog .form-error')
  assert.equal(await direct.count(), 0)
  await page.locator('.checkout-dialog .icon-btn').click()
  await click('New room')
  await click('Clear')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Explore with saved prices')
  for (const [name, id] of [
    ['Bedroom', 'bedroom'],
    ['Kitchen', 'kitchen'],
    ['Dining room', 'dining'],
    ['Home office', 'office'],
    ['Living room', 'living'],
  ]) {
    await page.getByRole('radio', { name }).click()
    if (id !== 'living')
      assert.equal(await page.locator('.inspiration img').getAttribute('src'), '/' + id + '.jpg')
  }
  await click('Continue')
  for (const width of [1440, 1366, 683, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const selector of ['.pieces>span', '.check-name', '.field .label']) {
      const heights = await page.locator(selector).evaluateAll((nodes) => nodes.map((el) => el.offsetHeight))
      assert.ok(heights.length && heights.every((h) => h > 10), selector + ' clipped at ' + width)
    }
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width)
  }
  await click('Continue')
  await click('Continue')
  await click('Enter dimensions')
  await click('Build room')
  await page.waitForSelector('.stage-wrap')
  await page.waitForSelector('.concept-grid button')
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390)
  assert.deepEqual(errors, [])
  console.log('Passed desktop and mobile flows on', base, features)
} finally {
  await browser.close()
  if (server) server.httpServer.close()
}
