import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { getStore } from '@netlify/blobs'
import { getContext as getServerContext } from '@netlify/server'
function netlifyContext() {
  try { return getServerContext() } catch { return globalThis.Netlify?.context }
}

const MINUTE = 60_000
const SESSION = 7 * 24 * 60 * MINUTE
const sha = (text) => createHash('sha256').update(text).digest('hex')
const response = (result, status = 200, headers = {}) =>
  Response.json(result, {
    status,
    headers: { 'Cache-Control': 'private, no-store', ...headers },
  })
function fail(status, error) {
  throw response({ error }, status)
}

// Local projects stay outside the Vite static root. Only the single-process dev server uses this store.
export function localStore(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  function pathFor(key) {
    if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(key)) throw new Error('Invalid local key')
    return join(directory, key)
  }
  const read = (key) => {
    try {
      return JSON.parse(readFileSync(pathFor(key), 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }
  return {
    getWithMetadata: read,
    get: (key) => read(key)?.data,
    getMetadata: (key) => read(key),
    list: ({ prefix }) => ({
      blobs: readdirSync(directory)
        .filter((key) => key.startsWith(prefix))
        .map((key) => ({ key })),
    }),
    delete: (key) => rmSync(pathFor(key), { force: true }),
    setJSON(key, data, { onlyIfMatch, onlyIfNew, metadata } = {}) {
      const existing = read(key)
      if ((onlyIfNew && existing) || (onlyIfMatch && existing?.etag !== onlyIfMatch)) return { modified: false }
      const etag = randomUUID()
      const file = join(directory, '.' + etag)
      writeFileSync(file, JSON.stringify({ data, etag, metadata }), { mode: 0o600, flag: 'wx' })
      renameSync(file, pathFor(key))
      return { modified: true, etag }
    },
  }
}

// Atomic updates prevent two requests from spending the same code or bypassing attempt limits.
async function update(store, key, edit) {
  for (let i = 0; i < 5; i++) {
    const current = await store.getWithMetadata(key, { type: 'json' })
    const next = edit(current?.data || {})
    const condition = current ? { onlyIfMatch: current.etag } : { onlyIfNew: true }
    if ((await store.setJSON(key, next, condition)).modified) return next
  }
  fail(409, 'Another request is in progress. Please try again.')
}

function count(window, limit, now) {
  if (!window || window.until <= now) return { count: 1, until: now + 60 * MINUTE }
  if (window.count >= limit) fail(429, 'Too many sign-in requests. Please try again in an hour.')
  return { ...window, count: window.count + 1 }
}

export function authMode(request) {
  const url = new URL(request.url)
  const netlify = process.env.NETLIFY || process.env.SITE_ID || netlifyContext()
  const local =
    process.env.PLUMB_LOCAL_AUTH === '1' &&
    !netlify &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    url.protocol === 'http:'
  const { PLUMB_AUTH_SECRET: secret, RESEND_API_KEY, PLUMB_EMAIL_FROM } = process.env
  if (local) return 'local'
  if (url.protocol !== 'https:') return null
  if (secret?.length >= 32 && RESEND_API_KEY && PLUMB_EMAIL_FROM) return 'email'
  if (netlify && process.env.PLUMB_NETLIFY_IDENTITY !== '0') return 'identity'
  return null
}

function context(request) {
  const mode = authMode(request)
  const local = mode === 'local'
  const secret = process.env.PLUMB_AUTH_SECRET
  const cookieName = local ? 'plumb-local' : '__Host-plumb'
  const cookie = (request.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(cookieName + '='))
  const [, id, token] = cookie?.match(/^[^=]+=([a-f0-9]{64})\.([a-f0-9]{64})$/) || []
  return {
    mode,
    identityUrl: process.env.URL || netlifyContext()?.site?.url,
    configured: !!mode,
    identityCookie:
      mode === 'identity'
        ? request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1] ||
          (request.headers.get('cookie') || '').match(/(?:^|;\s*)nf_jwt=([^;]+)/)?.[1] ||
          netlifyContext()?.cookies?.get('nf_jwt')
        : null,
    local,
    id,
    token,
    get store() {
      return !mode
        ? null
        : local
          ? localStore(join(homedir(), '.plumb-local'))
          : getStore({ name: 'plumb-private', consistency: 'strong' })
    },
    digest: (text) =>
      createHmac('sha256', local ? 'dev-only' : secret)
        .update(text)
        .digest('hex'),
    headers: (value) => ({
      'Set-Cookie':
        cookieName +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        (value ? SESSION / 1000 : 0) +
        (local ? '' : '; Secure'),
    }),
  }
}

async function readUser(ctx) {
  if (ctx.mode === 'identity') {
    // The Netlify Functions operator token is for administrative requests.
    // Validate ONLY this visitor's session against our own Identity endpoint.
    const jwt = ctx.identityCookie
    if (!jwt || jwt.length > 8192 || !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(jwt)) return null
    const endpoint = ctx.identityUrl ? new URL('/.netlify/identity/user', ctx.identityUrl) : null
    if (endpoint?.protocol !== 'https:') return null
    try {
      const r = await fetch(endpoint, {
        redirect: 'error',
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + jwt },
        signal: AbortSignal.timeout(5500),
      })
      if (!r.ok) return null
      const verified = await r.json()
      if (typeof verified?.id !== 'string' || !verified.id || !verified.confirmed_at || !verified.email)
        return null
      return { id: sha('identity:' + verified.id), email: verified.email }
    } catch {
      return null
    }
  }
  if (!ctx.configured || !ctx.token) return null
  const record = await ctx.store.get('user-' + ctx.id, { type: 'json' })
  const key = ctx.digest(ctx.token)
  if (!record?.sessions?.some((s) => s.hash === key && s.until > Date.now())) return null
  return { id: ctx.id, email: record.email }
}

export async function requireUser(request) {
  const user = await readUser(context(request))
  if (!user) fail(401, 'Sign in by email to continue.')
  return user
}

async function sendCode(request, ctx, { email }) {
  const now = Date.now()
  const id = sha(email)
  const code = String(randomInt(1_000_000)).padStart(6, '0')
  if (!ctx.local) {
    const ip = request.headers.get('x-nf-client-connection-ip') || 'unknown'
    await update(ctx.store, 'rate-' + ctx.digest(ip), (r) => count(r, 20, now))
  }
  await update(ctx.store, 'user-' + id, (record) => {
    if (record.nextSend > now) fail(429, 'Wait a minute before requesting another code.')
    return {
      ...record,
      nextSend: now + MINUTE,
      rate: count(record.rate, 5, now),
      otp: { hash: ctx.digest(id + code), until: now + 10 * MINUTE, left: 5 },
    }
  })
  if (ctx.local) return response({ localCode: code })
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.PLUMB_EMAIL_FROM,
      to: [email],
      subject: 'Your Inlay sign-in code',
      text:
        'Enter ' +
        code +
        ' in Inlay within 10 minutes to sign in. If you did not request this code, you can ignore this email.',
    }),
  })
  if (!sent.ok) fail(502, 'Could not deliver the code. Check your address and try again in a minute.')
  return response({ sent: true })
}

async function verify(ctx, { email, code }) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) fail(400, 'Enter all six digits.')
  const id = sha(email)
  const token = randomBytes(32).toString('hex')
  const hash = ctx.digest(token)
  const now = Date.now()
  const record = await update(ctx.store, 'user-' + id, (r) => {
    if (!r.otp || r.otp.until <= now || !r.otp.left) fail(401, 'This code is no longer valid. Request a new one.')
    if (!timingSafeEqual(Buffer.from(ctx.digest(id + code)), Buffer.from(r.otp.hash))) {
      return { ...r, otp: { ...r.otp, left: r.otp.left - 1 } }
    }
    const sessions = (r.sessions || []).filter((s) => s.until > now).slice(-4)
    return { ...r, email, otp: null, sessions: [...sessions, { hash, until: now + SESSION }] }
  })
  if (record.otp) fail(401, 'That code did not match. Check the six digits and try again.')
  return response({ user: { id, email } }, 200, ctx.headers(id + '.' + token))
}

async function projects(ctx, method, key, body) {
  const user = await readUser(ctx)
  if (!user) fail(401, 'Sign in again to open your projects.')
  const prefix = 'room-' + user.id + '-'
  if (key) {
    if (!/^[a-f0-9-]{36}$/.test(key)) fail(404, 'Project not found.')
    if (method === 'DELETE') {
      await ctx.store.delete(prefix + key)
      return response({ deleted: true })
    }
    if (method !== 'GET') fail(405, 'Unsupported action.')
    const project = await ctx.store.get(prefix + key, { type: 'json' })
    if (!project) fail(404, 'Project not found.')
    return response({ project })
  }
  const { blobs } = await ctx.store.list({ prefix })
  if (method === 'GET') {
    const items = await Promise.all(blobs.map(async (b) => (await ctx.store.getMetadata(b.key))?.metadata))
    return response({ projects: items.filter(Boolean).sort((a, b) => b.savedAt - a.savedAt) })
  }
  if (method !== 'POST') fail(405, 'Unsupported action.')
  if (blobs.length >= 20) fail(409, 'Delete an older project before saving another. Each account can save 20.')
  const name = typeof body.name === 'string' && body.name.trim()
  if (!name || name.length > 64) fail(400, 'Give the room a name up to 64 characters.')
  if (!body.project || typeof body.project !== 'object' || Array.isArray(body.project))
    fail(400, 'No room to save.')
  const metadata = { id: randomUUID(), name, savedAt: Date.now() }
  await ctx.store.setJSON(prefix + metadata.id, body.project, { metadata, onlyIfNew: true })
  return response({ item: metadata }, 201)
}

export async function account(request) {
  try {
    const url = new URL(request.url)
    const { method, headers } = request
    if (
      (headers.get('origin') && headers.get('origin') !== url.origin) ||
      headers.get('sec-fetch-site') === 'cross-site'
    )
      fail(403, 'Open Inlay to manage your account.')
    const ctx = context(request)
    const path = url.pathname.replace(/^\/api\/account\//, '')
    if (method === 'GET' && path === 'me') {
      return response({ user: await readUser(ctx), local: ctx.local, configured: ctx.configured, mode: ctx.mode })
    }
    if (!ctx.configured) fail(503, 'Email sign-in is not configured on this server.')
    if (ctx.mode === 'identity' && !path.startsWith('projects'))
      fail(405, 'Use Netlify Identity to sign in or out.')
    let body
    if (method === 'POST') {
      if (headers.get('content-type')?.split(';')[0] !== 'application/json') fail(415, 'Send JSON.')
      const text = await request.text()
      if (Buffer.byteLength(text) > (path === 'projects' ? 3_600_000 : 1024))
        fail(413, 'Room too large to save. Use smaller photos.')
      try {
        body = JSON.parse(text)
      } catch {
        fail(400, 'Invalid request.')
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Invalid request.')
      if (path === 'code' || path === 'verify') {
        const email = typeof body.email === 'string' && body.email.trim().toLowerCase()
        if (!email || email.length > 254 || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email))
          fail(400, 'Check your email address.')
        if (path === 'code') return await sendCode(request, ctx, { email })
        return await verify(ctx, { email, code: body.code })
      }
      if (path === 'logout') {
        if (await readUser(ctx)) {
          await update(ctx.store, 'user-' + ctx.id, (r) => ({
            ...r,
            sessions: r.sessions.filter((s) => s.hash !== ctx.digest(ctx.token)),
          }))
        }
        return response({ user: null }, 200, ctx.headers(''))
      }
    }
    const match = /^projects(?:\/([^/]+))?$/.exec(path)
    if (match) return await projects(ctx, method, match[1], body)
    fail(404, 'Unknown account action.')
  } catch (error) {
    if (error instanceof Response) return error
    return response({ error: 'Account service unavailable. Please try again later.' }, 503)
  }
}
