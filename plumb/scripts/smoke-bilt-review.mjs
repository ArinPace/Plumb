// UI-only guest checkout regression. No real cards, payments, MCP calls or emails.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true })
const output = process.env.PLUMB_SCREENSHOTS || '/private/tmp/inlay-bilt-review'
await mkdir(output, { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = [], writes = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (request.method() === 'POST') writes.push(request.postData() || '') })
  await page.goto(process.env.PLUMB_TEST_URL || 'http://127.0.0.1:5184/', { waitUntil: 'domcontentloaded' })
  const click = name => page.getByRole('button', { name, exact: true }).first().click()
  if (await page.getByRole('button', { name: 'New room', exact: true }).isVisible()) { await click('New room'); await click('Clear') }
  await click('Try a home office')
  await page.locator('.panel-foot button').click()
  await click('Checkout with Bilt')
  const review = page.locator('.bilt-review')
  await review.getByRole('heading', { name: 'Review and pay' }).waitFor()
  for (const name of ['Guest information','Delivery information','Payment method','Order summary','Terms and conditions']) assert.equal(await review.getByRole('region', { name, exact: true }).count(), 1)
  for (const name of ['Cardholder','Card number','Expiry','Security code','Billing ZIP code']) assert.equal(await review.getByRole('textbox', { name, exact: true }).getAttribute('readonly'), '')
  assert.equal(await review.getByRole('textbox', { name: 'Card number', exact: true }).inputValue(), '4111 1111 1111 1111')
  const summary = JSON.parse(await page.evaluate(() => sessionStorage.getItem('plumb.studio.v1')))
  assert.equal(summary.lines.length, 3)
  await review.locator('.bilt-review-items summary').click()
  assert.equal(await review.locator('.bilt-review-item').count(), 3)
  assert.equal(await review.getByRole('region', { name: 'Example rewards' }).count(), 0)
  await review.getByRole('button', { name: 'Points', exact: true }).click()
  await review.getByRole('region', { name: 'Example rewards' }).waitFor()
  assert.equal(await review.getByRole('button', { name: 'Points', exact: true }).getAttribute('aria-expanded'), 'true')
  assert.ok((await review.getByRole('region', { name: 'Example rewards' }).innerText()).includes('+769 pts'))
  for (const width of [1440,390]) {
    await page.setViewportSize({ width, height: 1000 })
    await review.evaluate(el => el.scrollIntoView({ block: 'start' }))
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    assert.equal(await review.evaluate(el => el.scrollWidth > el.clientWidth), false)
    await page.screenshot({ path: output + '/review-' + width + '.png' })
    await review.getByRole('button', { name: /^Pay now/ }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: output + '/payment-' + width + '.png' })
  }
  await review.getByRole('button', { name: 'Points', exact: true }).click()
  assert.equal(await review.getByRole('region', { name: 'Example rewards' }).count(), 0)
  await review.getByRole('button', { name: /^Pay now/ }).click()
  await page.getByRole('heading', { name: 'Bilt checkout complete', exact: true }).waitFor()
  assert.ok(writes.every(body => !/4111|737|Alex Morgan/.test(body)), 'Payment fields never leave the browser')
  assert.deepEqual(errors, [])
  console.log('Bilt guest sections, fixed test card, exact item count, no assumed rewards, desktop/mobile and completion passed; no card data submitted.')
} finally { await browser.close() }
