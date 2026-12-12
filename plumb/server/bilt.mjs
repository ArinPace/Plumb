// Bilt Partner Cart SDK. Both hosts are fixed to staging. A session resolves
// an existing partner check. It never creates or pays for a retail basket.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { getStore } from '@netlify/blobs'

const AUTH = 'https://staging.biltrewards.com/realms/enterprise-partner/protocol/openid-connect/token'
const CART = 'https://staging.partnerapi.biltrewards.com/partner/cart/v1/checkout-sessions'
const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const MAX_BYTES = 256 * 1024
const reply = (error, status, headers) =>
  Response.json(
    { error },
    {
      status,
      headers: { 'Cache-Control': 'private, no-store', ...headers },
    },
  )
const sha = (text) => createHash('sha256').update(text).digest('hex')
let cached

function publicKeys() {
  const raw = process.env.BILT_WEBHOOK_PUBLIC_KEY?.trim()
  if (!raw) return []
  try {
    return raw.split(/\s+/).map((value) => {
      if (!/^whpk_[a-zA-Z0-9+/]{43}=?$/.test(value)) throw new Error()
      const bytes = Buffer.from(value.slice(5), 'base64')
      if (bytes.length !== 32 || bytes.every((x) => x === 0)) throw new Error()
      return createPublicKey({
        format: 'jwk',
        key: { kty: 'OKP', crv: 'Ed25519', x: bytes.toString('base64url') },
      })
    })
  } catch {
    return []
  }
}

export function biltConfigured() {
  const lookup = URL.parse(process.env.BILT_LOOKUP_URL || '')
  return !!(
    process.env.BILT_CLIENT_ID?.trim() &&
    process.env.BILT_CLIENT_SECRET?.trim() &&
    lookup?.protocol === 'https:' &&
    !lookup.username &&
    !lookup.password &&
    !/(^|\.)(ikea\.com|article\.com|wayfair\.com|nathanjames\.com)$/.test(lookup.hostname) &&
    publicKeys().length
  )
}

async function post(url, headers, body, signal) {
  try {
    const res = await fetch(url, { method: 'POST', headers, body, signal, redirect: 'error', cache: 'no-store' })
    if (res.ok) return await res.json()
    await res.body?.cancel()
    if (res.status === 429)
      throw reply('Bilt is busy. Retry this attempt later.', 429, {
        'Retry-After': res.headers.get('retry-after') || '60',
      })
    if (url === CART) {
      if (res.status === 401) cached = undefined
      if (res.status === 403) throw reply('This staging merchant is not enabled for this partner.', 403)
      if (res.status === 404) throw reply('Bilt found no open staging check.', 404)
      if (res.status === 409) throw reply('Start a new staging checkout attempt.', 409)
    }
    throw reply('Check the Bilt staging credentials and merchant check.', 502)
  } catch (e) {
    if (e instanceof Response) throw e
    throw reply('Bilt staging is unavailable. Retry the same attempt.', 502)
  }
}

export async function biltSession(user, body, signal) {
  if (!user?.id) throw reply('Sign in first.', 401)
  if (typeof body?.attemptId !== 'string' || !UUID.test(body.attemptId))
    throw reply('Use a UUID for this checkout attempt.', 400)
  if (!biltConfigured()) throw reply('Bilt staging is not configured.', 503)
  const { BILT_CLIENT_ID: client_id, BILT_CLIENT_SECRET: client_secret, BILT_LOOKUP_URL: lookupUrl } = process.env
  const id = sha(JSON.stringify([client_id, client_secret]))
  const timeout = AbortSignal.timeout(15000)
  const abort = signal ? AbortSignal.any([signal, timeout]) : timeout
  if (cached?.id !== id || cached.until <= Date.now()) {
    const auth = await post(
      AUTH,
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({
        grant_type: 'client_credentials',
        client_id,
        client_secret,
        scope: 'cart:sessions:read cart:sessions:write',
      }),
      abort,
    )
    if (typeof auth?.access_token !== 'string' || !auth.access_token)
      throw reply('Bilt staging authentication failed.', 502)
    const lifetime = Math.min(900, Math.max(0, Number(auth.expires_in) || 900))
    cached = { id, until: Date.now() + (lifetime - 60) * 1000, access: auth.access_token }
  }
  const result = await post(
    CART,
    {
      Authorization: 'Bearer ' + cached.access,
      'Content-Type': 'application/json',
      'Idempotency-Key': body.attemptId,
    },
    JSON.stringify({ user: { partnerUserId: String(user.id) }, lookupUrl }),
    abort,
  )
  if (
    typeof result?.sessionId !== 'string' ||
    !result.sessionId ||
    typeof result?.token !== 'string' ||
    !/^cst_\S+$/.test(result.token) ||
    typeof result.expiresAt !== 'string' ||
    !(Date.parse(result.expiresAt) > Date.now())
  )
    throw reply('Bilt returned an invalid or expired session.', 502)
  return { sessionId: result.sessionId, expiresAt: result.expiresAt, token: result.token }
}

// The web diagnostic creates a staging session and releases its partner check.
export async function checkBiltConnection(user, body, signal) {
  const session = await biltSession(user, body, signal)
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(session.sessionId)) throw reply('Invalid Bilt session identifier.',502)
  const state = await post(CART + '/' + encodeURIComponent(session.sessionId) + '/cancel',
    { Authorization:'Bearer ' + cached.access }, undefined, signal)
  if (state.sessionId !== session.sessionId || state.status !== 'CANCELLED')
    throw reply('Bilt opened the staging check but did not confirm its release.',502)
  return { status:'cancelled' }
}

const statuses = new Set(['completed', 'expired', 'cancelled', 'reversed'])
const orders = new Set(['orderClosed', 'closedOrderUpdated'])

export async function biltWebhook(request, store) {
  if (request.method !== 'POST') return reply('Expected a POST.', 405)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
    return reply('Expected JSON.', 415)
  const keys = publicKeys()
  if (!keys.length) return reply('Bilt webhook verification is not configured.', 503)
  const id = request.headers.get('webhook-id') || ''
  const ts = request.headers.get('webhook-timestamp') || ''
  const signatures = (request.headers.get('webhook-signature') || '').split(/\s+/)
  if (
    !/^msg_[A-Za-z0-9_-]{1,200}$/.test(id) ||
    !/^\d+$/.test(ts) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > 300
  )
    return reply('Invalid delivery.', 401)
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return reply('Event too large.', 413)
  const chunks = []
  let length = 0
  for await (const chunk of request.body || []) {
    length += chunk.length
    if (length > MAX_BYTES) return reply('Event too large.', 413)
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks)
  const signed = Buffer.concat([Buffer.from(id + '.' + ts + '.'), raw])
  const valid = signatures.some((value) => {
    if (!/^v1a,[a-zA-Z0-9+/]{86}={0,2}$/.test(value)) return false
    return keys.some((key) => verify(null, signed, key, Buffer.from(value.slice(4), 'base64')))
  })
  if (!valid) return reply('Invalid signature.', 401)
  let event
  try {
    event = JSON.parse(raw.toString('utf8'))
  } catch {
    return reply('Malformed JSON.', 400)
  }
  const { type, timestamp, data } = event || {}
  const status = typeof type === 'string' && type.match(/^checkout\.session\.([a-z]+)$/)?.[1]
  if (
    typeof timestamp !== 'string' ||
    !Number.isFinite(Date.parse(timestamp)) ||
    typeof data?.sessionId !== 'string' ||
    !data.sessionId ||
    (!orders.has(type) && (!statuses.has(status) || data.status !== status.toUpperCase()))
  )
    return reply('Invalid checkout event.', 400)
  try {
    const db = store ?? getStore({ name: 'plumb-bilt-staging', consistency: 'strong' })
    // Immutable event log instead of last-write-wins. Replay uses event time,
    // never delivery order. Discard all order details and personal information.
    await db.setJSON('event-' + sha(id), { type, timestamp, sessionId: data.sessionId }, { onlyIfNew: true })
    return new Response(null, { status: 204 })
  } catch {
    return reply('Retry this event later.', 503)
  }
}
