// Verify the regular checkout path without starting live retailer sessions.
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
  assert.equal(await page.getByRole('button', { name: /Try one-click purchase demo/ }).count(), 0)
  await page.getByRole('button', { name: 'Checkout', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Checkout with Bilt', exact: true }).waitFor()
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 930 })
    await page.waitForFunction(() => document.body.scrollWidth <= innerWidth)
    assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false)
  }
  console.log('Regular and Bilt checkout options verified on desktop/mobile')
} finally {
  await browser.close()
}
