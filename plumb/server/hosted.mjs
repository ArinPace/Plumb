// Bilt Checkout SDK v0.3 hosted flow. Separate from the Cart SDK.
// Staging ONLY. The shopper opens Bilt's page. There is no headless payment,
// production URL, fulfillment action or persistent storage of launch codes.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import collection from '../src/lib/collection.json' with { type: 'json' }

const PRODUCTS = new Map(collection.map((p) => [p.id, p]))
const HOST = 'https://staging.biltrewards.com'
const AUTH = HOST + '/realms/enterprise-partner/protocol/openid-connect/token'
const SESSIONS = 'https://staging.partnerapi.biltrewards.com/partner/checkout/v1/checkout-sessions'
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const fail = (status, error) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } })
const sha = (input) => createHash('sha256').update(input).digest('hex')
let token

function checkoutKeys() {
  try {
    return (process.env.BILT_CHECKOUT_WEBHOOK_PUBLIC_KEY || '')
      .trim()
      .split(/\s+/)
      .map((value) => {
        if (!/^whpk_[A-Za-z0-9+/]{43}=?$/.test(value)) throw Error()
        const raw = Buffer.from(value.slice(5), 'base64')
        if (raw.length !== 32 || !raw.some(Boolean)) throw Error()
        return createPublicKey({
          format: 'jwk',
          key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
        })
      })
  } catch {
    return []
  }
}

export function biltHostedConfigured() {
  return Boolean(
    process.env.BILT_CHECKOUT_CLIENT_ID?.trim() &&
    process.env.BILT_CHECKOUT_CLIENT_SECRET?.trim() &&
    checkoutKeys().length,
  )
}

function orderLines(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 100000)
    throw fail(400, 'Select furniture from the Plumb collection.')
  const lines = new Map()
  for (const id of items) {
    const product = PRODUCTS.get(id)
    if (!product) throw fail(400, 'Bilt staging only supports items in the Plumb collection.')
    const quantity = (lines.get(id)?.quantity || 0) + 1
    const unitPriceCents = Math.round(product.price * 100)
    if (quantity > 1000 || !Number.isSafeInteger(unitPriceCents) || unitPriceCents <= 0)
      throw fail(400, 'Invalid quantity or unavailable price.')
    lines.set(id, {
      integratorSkuId: id,
      title: product.name.trim().slice(0, 100),
      lineItemType: 'PRODUCT',
      quantity,
      unitPriceCents,
      amountCents: quantity * unitPriceCents,
      currency: 'USD',
    })
    if (lines.size > 100) throw fail(400, 'Use up to 100 different items.')
  }
  return [...lines.values()].sort((a, b) => a.integratorSkuId.localeCompare(b.integratorSkuId))
}

async function post(url, headers, body, signal) {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal,
      redirect: 'error',
      cache: 'no-store',
    })
    if (response.ok) return await response.json()
    await response.body?.cancel()
    if (response.status === 429) throw fail(429, 'Bilt staging is busy. Retry the same attempt later.')
    if (url === SESSIONS) {
      if (response.status === 401) token = undefined
      if (response.status === 403) throw fail(403, 'Hosted checkout is not enabled for this staging partner.')
      if (response.status === 409) throw fail(409, 'Start a new staging checkout attempt.')
      if (response.status === 404) throw fail(404, 'Bilt could not match this staging customer.')
    }
    throw fail(502, 'Bilt staging rejected the checkout request.')
  } catch (err) {
    if (err instanceof Response) throw err
    throw fail(502, 'Bilt staging could not be reached. Retry the same attempt.')
  }
}

export async function hostedSession(user, body, signal) {
  if (!user?.id) throw fail(401, 'Sign in before staging checkout.')
  if (typeof body?.attemptId !== 'string' || !UUID.test(body.attemptId))
    throw fail(400, 'Use a unique checkout attempt UUID.')
  const lineItems = orderLines(body.items)
  if (!biltHostedConfigured()) throw fail(503, 'Bilt hosted checkout is not configured.')
  const { BILT_CHECKOUT_CLIENT_ID: client_id, BILT_CHECKOUT_CLIENT_SECRET: client_secret } = process.env
  const key = sha(JSON.stringify([client_id, client_secret]))
  const timeout = AbortSignal.timeout(15000)
  const abort = signal ? AbortSignal.any([signal, timeout]) : timeout
  if (token?.key !== key || token.until <= Date.now()) {
    const auth = await post(
      AUTH,
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({ grant_type: 'client_credentials', client_id, client_secret }),
      abort,
    )
    if (typeof auth?.access_token !== 'string' || !auth.access_token.trim())
      throw fail(502, 'Bilt staging credentials could not be verified.')
    const ttl = Math.max(0, Math.min(Number(auth.expires_in) || 0, 900) - 60)
    token = { key, value: auth.access_token, until: Date.now() + ttl * 1000 }
  }
  const orderId = 'plumb_' + body.attemptId
  const result = await post(
    SESSIONS,
    {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token.value,
      'Idempotency-Key': body.attemptId,
    },
    JSON.stringify({ integratorCustomerId: sha('checkout:' + user.id), orderId, lineItems }),
    abort,
  )
  const data = result?.data
  if (
    typeof data?.sessionId !== 'string' ||
    !UUID.test(data.sessionId) ||
    typeof data.launchCode !== 'string' ||
    !/^lc_[A-Za-z0-9_-]{43}$/.test(data.launchCode) ||
    data.mode !== 'hosted' ||
    data.status !== 'OPEN' ||
    data.orderId !== orderId ||
    !(Date.parse(data.launchCodeExpiresAt) > Date.now()) ||
    !(Date.parse(data.expiresAt) > Date.now()) ||
    data.amounts?.currency !== 'USD' ||
    data.amounts?.subtotalCents !== lineItems.reduce((sum, line) => sum + line.amountCents, 0)
  )
    throw fail(502, 'Bilt staging returned an invalid or expired checkout.')
  return {
    sessionId: data.sessionId,
    url: HOST + '/checkout/' + data.sessionId + '#launchCode=' + encodeURIComponent(data.launchCode),
  }
}

export async function hostedWebhook(request, store) {
  if (request.method !== 'POST') return fail(405, 'Expected POST.')
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    return fail(415, 'Expected JSON.')
  const keys = checkoutKeys()
  if (!keys.length) return fail(503, 'Checkout webhook verification is not configured.')
  const id = request.headers.get('webhook-id') || ''
  const ts = request.headers.get('webhook-timestamp') || ''
  const signatures = (request.headers.get('webhook-signature') || '').split(/\s+/)
  if (
    !/^msg_[a-f0-9]{64}$/i.test(id) ||
    !/^\d+$/.test(ts) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > 300
  )
    return fail(401, 'Invalid delivery.')
  const limit = 256 * 1024
  if (Number(request.headers.get('content-length')) > limit) return fail(413, 'Event too large.')
  const chunks = []
  let size = 0
  try {
    for await (const chunk of request.body || []) {
      size += chunk.length
      if (size > limit) return fail(413, 'Event too large.')
      chunks.push(chunk)
    }
  } catch {
    return fail(400, 'Unreadable payload.')
  }
  const raw = Buffer.concat(chunks)
  const signed = Buffer.concat([Buffer.from(id + '.' + ts + '.'), raw])
  if (
    !signatures.some(
      (value) =>
        /^v1a,[a-zA-Z0-9+/]{86}={0,2}$/.test(value) &&
        keys.some((key) => verify(null, signed, key, Buffer.from(value.slice(4), 'base64'))),
    )
  )
    return fail(401, 'Invalid signature.')
  let event
  try {
    event = JSON.parse(raw.toString('utf8'))
  } catch {
    return fail(400, 'Malformed JSON.')
  }
  const { type, timestamp, data } = event || {}
  const kind =
    typeof type === 'string' &&
    type.match(/^checkout\.session\.(completed|cancelled|expired|failed|refunded)$/)?.[1]
  if (
    !kind ||
    typeof timestamp !== 'string' ||
    !Number.isFinite(Date.parse(timestamp)) ||
    typeof data?.sessionId !== 'string' ||
    !UUID.test(data.sessionId) ||
    (kind === 'refunded' ? !['COMPLETED', 'REVERSED'].includes(data.status) : data.status !== kind.toUpperCase())
  )
    return fail(400, 'Invalid checkout event.')
  try {
    const db = store ?? getStore({ name: 'plumb-hosted-staging', consistency: 'strong' })
    // Atomic, immutable records tolerate concurrent retries and late delivery.
    // Only retain the minimum staging reconciliation fields.
    await db.setJSON(
      'event-' + id,
      { type, timestamp, sessionId: data.sessionId, status: data.status },
      { onlyIfNew: true },
    )
    return new Response(null, { status: 204 })
  } catch {
    return fail(503, 'Retry delivery later.')
  }
}
