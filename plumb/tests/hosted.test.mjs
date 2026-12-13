import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto'
import { biltHostedConfigured, hostedSession, hostedWebhook } from '../server/hosted.mjs'
import collection from '../src/lib/collection.json' with { type: 'json' }

const product = collection[0]
const attemptId = randomUUID(),
  sessionId = randomUUID()
const user = { id: 'private-user', email: 'mail@example.test' }
const body = { attemptId, items: [product.id, product.id], price: 1, name: 'Fake' }
const expiresAt = new Date(Date.now() + 300000).toISOString()
const code = 'lc_' + 'q'.repeat(43)
const { publicKey, privateKey } = generateKeyPairSync('ed25519')

function config(t) {
  const env = {
    BILT_CHECKOUT_CLIENT_ID: randomUUID(),
    BILT_CHECKOUT_CLIENT_SECRET: 'test-secret',
    BILT_CHECKOUT_WEBHOOK_PUBLIC_KEY:
      'whpk_' + Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64'),
  }
  for (const [k, v] of Object.entries(env)) {
    const prior = process.env[k]
    process.env[k] = v
    t.after(() => {
      if (prior === undefined) delete process.env[k]
      else process.env[k] = prior
    })
  }
}

test('hosted session uses only staging, prices from collection and fragment-only one-time handoff', async (t) => {
  config(t)
  assert.ok(biltHostedConfigured())
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init })
    if (url.endsWith('/token')) return Response.json({ access_token: 'mock-token', expires_in: 900 })
    return Response.json({
      data: {
        mode: 'hosted',
        status: 'OPEN',
        sessionId,
        orderId: 'plumb_' + attemptId,
        launchCode: code,
        launchCodeExpiresAt: expiresAt,
        expiresAt,
        amounts: { subtotalCents: Math.round(product.price * 100) * 2, currency: 'USD' },
      },
    })
  })
  const out = await hostedSession(user, body)
  assert.deepEqual(out, {
    sessionId,
    url: 'https://staging.biltrewards.com/checkout/' + sessionId + '#launchCode=' + code,
  })
  await hostedSession(user, body)
  assert.equal(calls.length, 3)
  assert.equal(
    calls[0].url,
    'https://staging.biltrewards.com/realms/enterprise-partner/protocol/openid-connect/token',
  )
  assert.equal(calls[0].init.body.get('grant_type'), 'client_credentials')
  assert.equal(calls[0].init.body.has('scope'), false)
  const { url, init } = calls[1]
  assert.equal(url, 'https://staging.partnerapi.biltrewards.com/partner/checkout/v1/checkout-sessions')
  assert.equal(init.headers['Idempotency-Key'], attemptId)
  assert.equal(init.headers.Authorization, 'Bearer mock-token')
  assert.equal(init.redirect, 'error')
  assert.equal(init.body, calls[2].init.body)
  assert.doesNotMatch(init.body, /mail@|private-user|Fake/)
  assert.deepEqual(JSON.parse(init.body).lineItems, [
    {
      integratorSkuId: product.id,
      title: product.name,
      lineItemType: 'PRODUCT',
      quantity: 2,
      unitPriceCents: Math.round(product.price * 100),
      amountCents: Math.round(product.price * 100) * 2,
      currency: 'USD',
    },
  ])
})

test('invalid inputs and missing checkout-specific keys fail before contacting Bilt', async (t) => {
  config(t)
  const http = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected')
  })
  for (const bad of [
    { ...body, attemptId: 'x' },
    { ...body, items: [product.id, 'unknown'] },
    { ...body, items: [product] },
    { ...body, items: [] },
  ]) {
    await assert.rejects(hostedSession(user, bad), (e) => e.status === 400)
  }
  await assert.rejects(hostedSession(null, body), (e) => e.status === 401)
  delete process.env.BILT_CHECKOUT_WEBHOOK_PUBLIC_KEY
  assert.equal(biltHostedConfigured(), true)
  delete process.env.BILT_CHECKOUT_CLIENT_SECRET
  assert.equal(biltHostedConfigured(), false)
  await assert.rejects(hostedSession(user, body), (e) => e.status === 503)
  assert.equal(http.mock.callCount(), 0)
})

test('provider errors never echo client secret', async (t) => {
  config(t)
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'test-secret' }, { status: 401 }))
  try {
    await hostedSession(user, body)
    assert.fail()
  } catch (e) {
    assert.equal(e.status, 502)
    assert.doesNotMatch(await e.text(), /test-secret/)
  }
})

test('Ed25519 authenticates raw bytes with rotation, replay window and atomic webhook deduplication', async (t) => {
  config(t)
  const now = Math.floor(Date.now() / 1000)
  const id = 'msg_' + 'e'.repeat(64)
  const raw = JSON.stringify(
    {
      type: 'checkout.session.completed',
      timestamp: new Date().toISOString(),
      data: { sessionId, status: 'COMPLETED', metadata: 'sensitive' },
    },
    null,
    2,
  )
  function make(ts = now, suffix = '') {
    const signature = sign(null, Buffer.from(id + '.' + ts + '.' + raw), privateKey).toString('base64')
    return new Request('https://example.test/api/bilt-hosted-webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': id,
        'webhook-timestamp': String(ts),
        'webhook-signature': 'v1a,' + Buffer.alloc(64).toString('base64') + ' v1a,' + signature,
      },
      body: raw + suffix,
    })
  }
  const db = new Map()
  const store = {
    async setJSON(k, v, o) {
      assert.equal(o.onlyIfNew, true)
      if (!db.has(k)) db.set(k, v)
    },
  }
  assert.equal((await hostedWebhook(make(now, ' '), store)).status, 401)
  assert.equal((await hostedWebhook(make(now - 301), store)).status, 401)
  assert.equal((await hostedWebhook(make(now + 400), store)).status, 401)
  assert.equal(db.size, 0)
  for (let i = 0; i < 2; i++) assert.equal((await hostedWebhook(make(), store)).status, 204)
  assert.equal(db.size, 1)
  assert.doesNotMatch(JSON.stringify([...db]), /sensitive/)
  assert.equal(
    (
      await hostedWebhook(make(), {
        async setJSON() {
          throw Error()
        },
      })
    ).status,
    503,
  )
})
