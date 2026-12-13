import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sendConfirmation } from '../server/confirmation.mjs'
const user = { id: 'confirmation-user', email: 'shopper@example.test' }
const receipt = () => ({ id: randomUUID(), provider: 'Bilt', zip: '10003', lines: [
  { store: 'ikea', name: 'Twin bed', sku: '12345678', price: 99 },
  { store: 'ikea', name: 'Twin bed', sku: '12345678', price: 99 },
] })
function configure(t) {
  for (const [key, value] of Object.entries({ RESEND_API_KEY: 'test-secret', PLUMB_EMAIL_FROM: 'room.io <receipts@example.test>' })) {
    const previous = process.env[key]
    process.env[key] = value
    t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous)
  }
}
test('confirmation goes only to the authenticated recipient and preserves duplicate pieces', async t => {
  configure(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    return Response.json({ id: 'email-test' })
  })
  const body = { ...receipt(), email: 'attacker@example.test', to: 'attacker@example.test', total: 1 }
  assert.equal((await sendConfirmation(user, body)).sent, true)
  assert.equal((await sendConfirmation(user, body)).sent, true)
  assert.equal(calls[0].url, 'https://api.resend.com/emails')
  const email = JSON.parse(calls[0].options.body)
  assert.deepEqual(email.to, [user.email])
  assert.equal(email.text.match(/Twin bed/g).length, 2)
  assert.match(email.subject, /simulated order confirmation/)
  assert.match(email.text, /No payment was charged/)
  assert.match(email.text, /Illustrative points: 198/)
  assert.doesNotMatch(email.text, /attacker/)
  assert.equal(calls[0].options.headers['Idempotency-Key'], calls[1].options.headers['Idempotency-Key'])
})
test('missing email setup makes no request and never claims delivery', async t => {
  const previous = process.env.RESEND_API_KEY
  delete process.env.RESEND_API_KEY
  t.after(() => previous === undefined ? delete process.env.RESEND_API_KEY : process.env.RESEND_API_KEY = previous)
  t.mock.method(globalThis, 'fetch', () => { throw Error('must not send') })
  assert.deepEqual(await sendConfirmation(user, receipt()), { sent: false, reason: 'email_not_configured' })
})
test('invalid confirmations and missing recipients are rejected', async () => {
  await assert.rejects(sendConfirmation(null, receipt()), e => e instanceof Response && e.status === 401)
  for (const patch of [{ id: '../bad' }, { provider: 'Purchase completed' }, { zip: 'invalid' }, { lines: [{ store: 'ikea', name: 'bad\nsubject', sku: '', price: 1 }] }])
    await assert.rejects(sendConfirmation(user, { ...receipt(), ...patch }), e => e instanceof Response && e.status === 400)
})
test('provider failure never reports a successful email', async t => {
  configure(t)
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'blocked' }, { status: 403 }))
  assert.deepEqual(await sendConfirmation(user, receipt()), { sent: false, reason: 'email_provider_failed' })
})
