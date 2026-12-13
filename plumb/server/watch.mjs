import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { localStore } from './account.mjs'
import { getStore } from '@netlify/blobs'
import { KINDS } from '../src/lib/catalog.js'
import { readListing, productURL } from './catalog.mjs'

const HOUR = 3600000
const DAY = HOUR * 24
const LIMIT = 6
const prefix = 'list-'
const keyFor = (user) => prefix + createHash('sha256').update(String(user.id)).digest('hex')
const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
function isLocal(request) {
  const url = request && new URL(request.url)
  return (
    url &&
    process.env.PLUMB_LOCAL_AUTH === '1' &&
    !(process.env.NETLIFY || process.env.SITE_ID || globalThis.Netlify?.context) &&
    url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
}

function store(request) {
  if (isLocal(request)) {
    return localStore(join(homedir(), '.plumb-local-prices'))
  }
  return getStore({ name: 'plumb-price-watch', consistency: 'strong' })
}
const goodPrice = (value) => Number.isFinite(value) && value > 0 && value <= 1e6
const conflict = () => reply({ error: 'Your watchlist changed. Reopen this panel to see the latest prices.' }, 409)

function normalize(items) {
  if (!Array.isArray(items) || !items.length || items.length > LIMIT) return null
  const seen = new Set(),
    valid = []
  for (const p of items) {
    if (
      !p ||
      typeof p.url !== 'string' ||
      p.url.length > 512 ||
      typeof p.kind !== 'string' ||
      !Object.hasOwn(KINDS, p.kind) ||
      typeof p.name !== 'string' ||
      !p.name.trim() ||
      !goodPrice(p.price)
    )
      return null
    const url = productURL(p.url)
    if (!url) return null
    if (!seen.has(url)) {
      seen.add(url)
      valid.push({ url, kind: p.kind, name: p.name.trim().slice(0, 120), saved: p.price })
    }
  }
  return valid
}

// Use conditional writes so a check interrupted by a deletion or replacement
// can never reinstate the old list. Store only the product URLs and prices.
async function check(key, current, { db, read, now, signal }) {
  const locked = { ...current.data, attemptedAt: now }
  const lease = await db.setJSON(key, locked, { onlyIfMatch: current.etag })
  if (!lease.modified || !lease.etag) return null
  const items = await Promise.all(
    locked.items.map(async (item) => {
      try {
        if (signal.aborted || !productURL(item.url)) throw new Error()
        const listing = await read(item.url, item.kind, { signal })
        if (!goodPrice(listing?.price) || productURL(listing.url) !== item.url) throw new Error()
        return { ...item, price: listing.price, checkedAt: now, unavailable: false }
      } catch {
        return { ...item, unavailable: true }
      }
    }),
  )
  const next = { ...locked, items }
  return (await db.setJSON(key, next, { onlyIfMatch: lease.etag })).modified ? next : null
}

export async function watch(request, user, options = {}) {
  if (!user?.id) return reply({ error: 'Sign in first.' }, 401)
  if (
    request.method !== 'GET' &&
    request.headers.get('origin') &&
    request.headers.get('origin') !== new URL(request.url).origin
  )
    return reply({ error: 'Use the Inlay app to edit your watchlist.' }, 403)
  const now = options.now ?? Date.now()
  const key = keyFor(user)
  try {
    const db = options.db ?? store(request)
    if (request.method === 'DELETE') {
      await db.delete(key)
      return reply({ list: null })
    }
    const current = await db.getWithMetadata(key, { type: 'json' })
    if (request.method === 'GET') return reply({ list: current?.data ?? null, local: isLocal(request) })
    if (!options.read && !(process.env.STRING_API_KEY || process.env.STRING_KEY))
      return reply({ error: 'Price checks require String on the server.' }, 503)
    if (request.method === 'PUT') {
      const raw = await request.text()
      if (raw.length > 16384) return reply({ error: 'Choose up to six live products.' }, 413)
      let body
      try {
        body = JSON.parse(raw)
      } catch {
        return reply({ error: 'Send a JSON watchlist.' }, 400)
      }
      const items = normalize(body?.items)
      if (!items) return reply({ error: 'Choose up to six live retailer products.' }, 400)
      const list = {
        items,
        startedAt: now,
        expiresAt: now + 30 * DAY,
        attemptedAt: current?.data.attemptedAt ?? 0,
      }
      const result = await db.setJSON(key, list, current ? { onlyIfMatch: current.etag } : { onlyIfNew: true })
      return result.modified ? reply({ list }) : conflict()
    }
    if (request.method !== 'POST') return reply({ error: 'Unsupported action.' }, 405)
    if (!current || current.data.expiresAt <= now) return reply({ error: 'Start a watchlist first.' }, 404)
    // Separate from the list, so deleting and re-adding cannot reset the per-user limit.
    const quotaKey = 'manual-' + key
    const quota = await db.getWithMetadata(quotaKey, { type: 'json' })
    if (
      now - Math.max(current.data.attemptedAt, quota?.data.at ?? 0) < HOUR ||
      !(await db.setJSON(quotaKey, { at: now }, quota ? { onlyIfMatch: quota.etag } : { onlyIfNew: true }))
        .modified
    )
      return reply({ error: 'You can check prices once an hour.' }, 429)
    const list = await check(key, current, {
      db,
      read: options.read ?? readListing,
      now,
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(18000)]),
    })
    return list ? reply({ list }) : conflict()
  } catch {
    return reply({ error: 'Price watch requires Netlify storage. Try again on the deployed site.' }, 503)
  }
}

// At most two opted-in watchlists per hourly invocation, with at most six
// products each. Move the starting point hourly so all accounts share slots.
export async function runPriceChecks({ db = store(), read = readListing, now = Date.now() } = {}) {
  const { blobs } = await db.list({ prefix })
  const offset = (Math.floor(now / HOUR) * 2) % (blobs.length || 1)
  const candidates = [...blobs.slice(offset), ...blobs.slice(0, offset)].slice(0, 32)
  const signal = AbortSignal.timeout(18000)
  let count = 0
  for (const { key } of candidates) {
    if (count >= 2 || signal.aborted) break
    const current = await db.getWithMetadata(key, { type: 'json' })
    if (!current?.data.items.length || current.data.expiresAt <= now || now - current.data.attemptedAt < DAY)
      continue
    await check(key, current, { db, read, now, signal })
    count++
  }
  return count
}
