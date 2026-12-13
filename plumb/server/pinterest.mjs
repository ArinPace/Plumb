import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { designReference } from '../src/lib/inspiration.js'

const base = 'https://api.pinterest.com/v5'
const reply = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', ...headers } })
export const pinterestConfigured = () => Boolean(process.env.PINTEREST_CLIENT_ID && process.env.PINTEREST_CLIENT_SECRET)
function key() {
  return createHash('sha256').update('plumb-pinterest-v1:' + process.env.PINTEREST_CLIENT_SECRET).digest()
}
function seal(value) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  return Buffer.concat([iv,
    cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()]).toString('base64url')
}
function readCookie(request, name) {
  try {
    const value = request.headers.get('cookie')?.split(';').map(p => p.trim()).find(p => p.startsWith(name + '='))?.slice(name.length + 1)
    if (!value) return null
    const raw = Buffer.from(value, 'base64url')
    const decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12))
    decipher.setAuthTag(raw.subarray(-16))
    const data = JSON.parse(Buffer.concat([decipher.update(raw.subarray(12, -16)), decipher.final()]))
    return data.until > Date.now() ? data : null
  } catch { return null }
}
function cookie(request, name, value, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return name + '=' + value + '; Path=/api/pinterest; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + secure
}
async function provider(path, token, signal) {
  const r = await fetch(base + path, { headers: { Authorization: 'Bearer ' + token }, signal, redirect: 'error' })
  if (!r.ok) {
    await r.body?.cancel()
    throw reply({ error: r.status === 401 ? 'Reconnect your Pinterest account.' : 'Pinterest could not load this board. Try again later.' }, r.status === 401 ? 401 : 502)
  }
  return r.json()
}
function callback(request, ok, session) {
  const nonce = randomBytes(16).toString('hex')
  const script = "window.opener?.postMessage({type:'plumb-pinterest',ok:" + ok + "},location.origin);window.close()"
  const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'nonce-" + nonce + "'; frame-ancestors 'none'" })
  headers.append('Set-Cookie', cookie(request, 'plumb_pin_state', '', 0))
  if (session) headers.append('Set-Cookie', cookie(request, 'plumb_pin_account', seal(session), 3600))
  return new Response('<!doctype html><title>Pinterest connection</title><p>' + (ok ? 'Pinterest connected. You can return to Inlay.' : 'Pinterest connection canceled. You can return to Inlay.') + '</p><script nonce="' + nonce + '">' + script + '</script>', { headers })
}
export async function pinterest(request, user) {
  const url = new URL(request.url), action = url.pathname.split('/').at(-1)
  const configured = pinterestConfigured()
  const session = configured && readCookie(request, 'plumb_pin_account')
  const connected = session && session.user === user.id
  if (action === 'status' && request.method === 'GET') return reply({ configured, connected: Boolean(connected) })
  if (!configured) return reply({ error: 'Pinterest account sign-in needs an approved Pinterest app. You can import a public board link.' }, 503)
  if (action === 'disconnect' && request.method === 'POST')
    return reply({ connected: false }, 200, { 'Set-Cookie': cookie(request, 'plumb_pin_account', '', 0) })
  if (action === 'connect' && request.method === 'POST') {
    const nonce = randomBytes(24).toString('hex')
    const redirect = url.origin + '/api/pinterest/callback'
    const auth = new URL('https://www.pinterest.com/oauth/')
    auth.search = new URLSearchParams({ client_id: process.env.PINTEREST_CLIENT_ID, redirect_uri: redirect,
      response_type: 'code', scope: 'boards:read,pins:read', state: nonce }).toString()
    return reply({ url: auth.href }, 200, { 'Set-Cookie': cookie(request, 'plumb_pin_state',
      seal({ user: user.id, nonce, until: Date.now() + 600000 }), 600) })
  }
  if (action === 'callback' && request.method === 'GET') {
    const state = readCookie(request, 'plumb_pin_state'), supplied = url.searchParams.get('state')
    if (!state || state.user !== user.id || !supplied || Buffer.byteLength(supplied) !== Buffer.byteLength(state.nonce) ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(state.nonce))) return reply({ error: 'Pinterest connection expired. Start again from Inlay.' }, 400)
    if (url.searchParams.has('error')) return callback(request, false)
    const code = url.searchParams.get('code')
    if (!code || code.length > 2048) return callback(request, false)
    const r = await fetch(base + '/oauth/token', { method: 'POST', signal: AbortSignal.timeout(12000), redirect: 'error',
      headers: { Authorization: 'Basic ' + Buffer.from(process.env.PINTEREST_CLIENT_ID + ':' + process.env.PINTEREST_CLIENT_SECRET).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: url.origin + '/api/pinterest/callback' }).toString() })
    if (!r.ok) { await r.body?.cancel(); return callback(request, false) }
    const token = await r.json()
    if (typeof token.access_token !== 'string' || token.access_token.length > 2500) return callback(request, false)
    return callback(request, true, { user: user.id, token: token.access_token,
      until: Date.now() + Math.min(3600, Number(token.expires_in) || 3600) * 1000 })
  }
  if (!connected) return reply({ error: 'Connect your Pinterest account first.' }, 409)
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12000)])
  if (action === 'boards' && request.method === 'GET') {
    const data = await provider('/boards?page_size=25', session.token, signal)
    return reply({ boards: (data.items || []).filter(b => /^\d+$/.test(b.id)).map(b => ({
      id: b.id, title: String(b.name || 'Pinterest board').slice(0, 150),
      description: String(b.description || '').slice(0, 250),
    })) })
  }
  if (action === 'pins' && request.method === 'GET') {
    const board = url.searchParams.get('board')
    if (!/^\d{1,30}$/.test(board || '')) return reply({ error: 'Select a Pinterest board.' }, 400)
    const data = await provider('/boards/' + board + '/pins?page_size=25', session.token, signal)
    return reply({ results: (data.items || []).flatMap(p => {
      if (!/^\d+$/.test(p.id)) return []
      const images = p.media?.images || {}
      const image = images['600x']?.url || images['400x300']?.url || Object.values(images).find(i => i?.url)?.url
      const pin = designReference({ url: 'https://www.pinterest.com/pin/' + p.id + '/', title: p.title || 'Saved pin', description: p.description, image })
      return pin ? [pin] : []
    }).slice(0, 16) })
  }
  return reply({ error: 'Pinterest operation unavailable.' }, 405)
}
