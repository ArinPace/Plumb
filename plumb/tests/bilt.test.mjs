import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { biltConfigured, biltSession, biltWebhook } from '../server/bilt.mjs'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const encode = (key) => 'whpk_' + Buffer.from(key.export({ format: 'jwk' }).x, 'base64url').toString('base64')
const user = { id: 'abc', email: 'private@example.com' }
const check = 'https://pos.example.com/t/AB12CD'
const attemptId = randomUUID()

function setup(t) {
  const env = {
    BILT_CLIENT_ID: randomUUID(),
    BILT_CLIENT_SECRET: 'dummy+&=',
    BILT_LOOKUP_URL: check,
    BILT_WEBHOOK_PUBLIC_KEY: encode(generateKeyPairSync('ed25519').publicKey) + ' ' + encode(publicKey),
  }
  for (const [name, value] of Object.entries(env)) {
    const old = process.env[name]
    process.env[name] = value
    t.after(() => {
      if (old === undefined) delete process.env[name]
      else process.env[name] = old
    })
  }
}

test('only server-configured staging checks use OAuth, session retries reuse their UUID', async (t) => {
  setup(t)
  const calls = []
  const session = {
    sessionId: 'cs_test',
    token: 'cst_test',
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, ...init })
    return url.endsWith('/token')
      ? Response.json({ access_token: 'access', expires_in: 900 })
      : Response.json({ ...session, secret: 'never return' }, { status: 201 })
  })
  assert.ok(biltConfigured())
  await assert.rejects(biltSession(user, { attemptId: 'invalid' }), (e) => e.status === 400)
  await assert.rejects(biltSession(null, { attemptId }), (e) => e.status === 401)
  assert.equal(calls.length, 0)
  for (let i = 0; i < 2; i++)
    assert.deepEqual(await biltSession(user, { attemptId, lookupUrl: 'https://www.ikea.com/' }), session)
  assert.equal(calls.length, 3)
  assert.equal(
    calls[0].url,
    'https://staging.biltrewards.com/realms/enterprise-partner/protocol/openid-connect/token',
  )
  assert.equal(calls[0].body.get('client_secret'), 'dummy+&=')
  assert.equal(calls[0].body.get('grant_type'), 'client_credentials')
  for (const call of calls.slice(1)) {
    assert.equal(call.url, 'https://staging.partnerapi.biltrewards.com/partner/cart/v1/checkout-sessions')
    assert.equal(call.headers.Authorization, 'Bearer access')
    assert.equal(call.headers['Idempotency-Key'], attemptId)
    assert.equal(call.redirect, 'error')
    assert.deepEqual(JSON.parse(call.body), { user: { partnerUserId: 'abc' }, lookupUrl: check })
  }
  process.env.BILT_LOOKUP_URL = 'https://www.ikea.com/us/en/shoppingcart/'
  assert.equal(biltConfigured(), false)
  await assert.rejects(biltSession(user, { attemptId }), (e) => e.status === 503)
})

test('provider failures never leak sensitive response data', async (t) => {
  setup(t)
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('secret', { status: 429, headers: { 'Retry-After': '30' } }),
  )
  await assert.rejects(
    biltSession(user, { attemptId }),
    (e) => e.status === 429 && e.headers.get('retry-after') === '30',
  )
})

const raw = JSON.stringify(
  {
    type: 'checkout.session.completed',
    timestamp: new Date().toISOString(),
    data: { sessionId: randomUUID(), status: 'COMPLETED', private: 'discard' },
  },
  null,
  2,
)
function delivery({ age = 0, body = raw, signed = raw, unsigned = false } = {}) {
  const id = 'msg_Random123'
  const ts = String(Math.floor(Date.now() / 1000) - age)
  const signature = sign(null, Buffer.from(id + '.' + ts + '.' + signed), privateKey).toString('base64')
  return new Request('https://plumb.test/api/bilt/webhook', {
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': ts,
      'webhook-signature': unsigned ? '' : 'v1a,unusable v1a,' + signature,
    },
  })
}

test('verify raw bytes before parsing, accept rotating keys and store a redacted event once', async (t) => {
  setup(t)
  const events = new Map()
  const db = {
    setJSON(key, data, options) {
      assert.equal(options.onlyIfNew, true)
      if (events.has(key)) return { modified: false }
      events.set(key, data)
      return { modified: true }
    },
  }
  assert.equal((await biltWebhook(delivery(), db)).status, 204)
  assert.equal((await biltWebhook(delivery({ age: 3 }), db)).status, 204)
  assert.equal(events.size, 1)
  assert.deepEqual(Object.keys([...events.values()][0]).sort(), ['sessionId', 'timestamp', 'type'])
})

test('reject bad signatures, altered payloads, replay, and oversized events, retry on storage failure', async (t) => {
  setup(t)
  const db = {
    setJSON() {
      throw new Error('storage unavailable')
    },
  }
  for (const options of [{ age: 301 }, { age: -310 }, { unsigned: true }, { body: raw + ' ' }])
    assert.equal((await biltWebhook(delivery(options), db)).status, 401)
  assert.equal((await biltWebhook(delivery({ body: 'x'.repeat(262145) }), db)).status, 413)
  assert.equal((await biltWebhook(delivery({ body: '{', signed: '{' }), db)).status, 400)
  assert.equal((await biltWebhook(delivery(), db)).status, 503)
})

test('a web-only Cart SDK diagnostic cancels the exact staging check and returns no client token',async t=>{
  setup(t)
  const {checkBiltConnection}=await import('../server/bilt.mjs')
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push([url,init.method])
    if(url.endsWith('/token')) return Response.json({access_token:'fixture',expires_in:900})
    if(url.endsWith('/cs_probe/cancel')) return Response.json({sessionId:'cs_probe',status:'CANCELLED'})
    return Response.json({sessionId:'cs_probe',token:'cst_fixture',expiresAt:new Date(Date.now()+60000).toISOString()})
  })
  assert.deepEqual(await checkBiltConnection(user,{attemptId}),{status:'cancelled'})
  assert.equal(calls.at(-1)[0],'https://staging.partnerapi.biltrewards.com/partner/cart/v1/checkout-sessions/cs_probe/cancel')
})
