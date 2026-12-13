// Run with Vite running, or PLUMB_TEST_URL set to the published Inlay app.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
})
try {
  const page = await browser.newPage()
  await page.goto(process.env.PLUMB_TEST_URL || 'http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Try a home office', exact: true }).click()
  await page.getByRole('button', { name: /Review carts/ }).click()
  const posts = []
  page.on('request', request => {
    if (request.method() === 'POST') posts.push(request.url())
  })
  await page.getByRole('button', { name: 'Checkout with Bilt', exact: true }).click()
  assert.ok(await page.getByLabel('Demo card number', { exact: true }).evaluate(input => input.readOnly))
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 930 })
    await page.getByRole('button', { name: /Simulate purchase ·/ }).scrollIntoViewIfNeeded()
    assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false)
  }
  await page.getByRole('button', { name: /Simulate purchase ·/ }).click()
  await page.getByRole('heading', { name: 'Bilt simulated purchase complete', exact: true }).waitFor()
  assert.match(await page.getByRole('region', { name: 'Simulated checkout' }).innerText(), /PREVIEW-NATHAN/)
  const rewards = page.getByRole('region', { name: 'Points preview' })
  assert.match(await rewards.innerText(), /Simulated points earned/)
  assert.equal(await rewards.locator('strong').innerText(), '+769 pts')
  assert.match(await rewards.innerText(), /No actual Bilt points are awarded/)
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 930 })
    await rewards.scrollIntoViewIfNeeded()
    await page.waitForFunction(() => document.body.scrollWidth <= innerWidth)
    if (process.env.PLUMB_SCREENSHOTS) await page.screenshot({ path: process.env.PLUMB_SCREENSHOTS + '/bilt-points-' + width + '.png' })
  }
  assert.deepEqual(posts, [], 'A simulated purchase must not submit payment or retailer requests')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  assert.equal(await page.getByRole('region', { name: 'Simulated checkout' }).count(), 0)
  console.log('Bilt demo checkout: test card, confirmation, reset, mobile and zero POST requests passed')
} finally {
  await browser.close()
}
