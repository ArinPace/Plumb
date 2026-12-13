// Uses fixture account/email responses; never sends a real email.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage()
  await page.goto(process.env.PLUMB_TEST_URL || 'http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Try a home office', exact: true }).click()
  await page.route('**/api/account/me', route => route.fulfill({ json: {
    user: { id: 'confirmation-fixture', email: 'shopper@example.test' }, local: true, mode: 'local', configured: true,
  } }))
  const requests = []
  await page.route('**/api/confirmation', route => {
    requests.push(route.request().postDataJSON())
    return route.fulfill({ json: requests.length === 1 ? { sent: false, reason: 'email_provider_failed' } : { sent: true } })
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Review carts/ }).click()
  await page.getByRole('button', { name: 'Checkout with Bilt', exact: true }).click()
  await page.getByRole('button', { name: /Simulate purchase ·/ }).click()
  await page.getByRole('heading', { name: 'Bilt simulated purchase complete', exact: true }).waitFor()
  assert.equal(requests.length, 0)
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('heading', { name: "You're all set.", exact: true }).waitFor()
  await page.getByRole('button', { name: 'Retry confirmation email', exact: true }).click()
  await page.getByText('Your confirmation email was accepted for delivery.', { exact: true }).waitFor()
  assert.equal(requests.length, 2)
  assert.equal(requests[0].id, requests[1].id)
  assert.equal(requests[0].provider, 'Bilt')
  assert.equal(requests[0].lines.length, 3)
  assert.ok(!JSON.stringify(requests).includes('4242'), 'Never submit payment details in confirmation emails')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 930 })
    await page.waitForFunction(() => document.body.scrollWidth <= innerWidth)
  }
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: "You're all set.", exact: true }).waitFor()
  assert.equal(requests.length, 2, 'Reload must not resend the confirmation')
  await page.getByRole('button', { name: 'Back to your room', exact: true }).last().click()
  await page.getByRole('button', { name: /Review carts/ }).waitFor()
  console.log('Order page, email failure/retry, duplicate protection, reload and desktop/mobile passed with fixtures')
} finally { await browser.close() }
