import { pinterest, pinterestConfigured } from './pinterest.mjs'
import { getStore } from '@netlify/blobs'
import { biltConfigured, checkBiltConnection, biltWebhook } from './bilt.mjs'
import { member, memberConfigured } from './member.mjs'
import { quoteProduct } from './checkout-quotes.mjs'
import { biltHostedConfigured, hostedSession, hostedStatus, hostedWebhook } from './hosted.mjs'
import { account, requireUser, authMode } from './account.mjs'
import { prepareCart } from './cart.mjs'
import { inspiration } from './inspiration.mjs'
import { floorplans, revise, furnish } from './planner.mjs'
import { sendConfirmation, confirmationEmailConfigured } from './confirmation.mjs'
import { model } from './models.mjs'
import { constraintsValid } from '../src/lib/sizes.js'
import { SHOPPING_STORES, KINDS, roomById, styleName } from '../src/lib/catalog.js'

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const reply = (body, status = 200) => Response.json(body, { status, headers })
function ensure(ok, msg) {
  if (!ok) throw reply({ error: msg }, 400)
}
const onNetlify = () => !!(process.env.NETLIFY || process.env.SITE_ID || globalThis.Netlify?.context)
const localRates = new Map()
async function limit(user, action, max) {
  const key = 'limit-' + user.id + '-' + action
  const db = onNetlify() && getStore({ name: 'plumb-limits', consistency: 'strong' })
  for (let tries = 0; tries < 5; tries++) {
    const record = db ? await db.getWithMetadata(key, { type: 'json' }) : localRates.get(key)
    const rate = record?.data.until > Date.now() ? record.data : { n: 0, until: Date.now() + 3600000 }
    if (rate.n >= max) throw reply({ error: 'Hourly limit reached. Try again later.' }, 429)
    rate.n++
    if (!db) {
      localRates.set(key, { data: rate })
      return
    }
    const result = await db.setJSON(key, rate, record ? { onlyIfMatch: record.etag } : { onlyIfNew: true })
    if (result.modified) return
  }
  throw reply({ error: 'Server busy, try again.' }, 429)
}
function checkBrief(b, allowEmpty = false) {
  const arr = (xs, check, n = 10) =>
    Array.isArray(xs) && xs.length <= n && xs.every((v) => typeof v === 'string' && check(v))
  ensure(
    b &&
      Object.hasOwn(roomById, b.room) &&
      typeof b.room === 'string' &&
      Number.isFinite(b.budget) &&
      b.budget > 0 &&
      b.budget <= 1000000 &&
      arr(b.kinds, (x) => Object.hasOwn(KINDS, x), Object.keys(KINDS).length) &&
      (b.autoFurniture === undefined || typeof b.autoFurniture === 'boolean') &&
      constraintsValid(b) &&
      (!b.furnitureConstraints || (typeof b.furnitureConstraints === 'object' &&
        !Array.isArray(b.furnitureConstraints) && constraintsValid({
          kinds: Object.keys(KINDS), sizes: b.furnitureConstraints.sizes,
          quantities: b.furnitureConstraints.quantities,
        }))) &&
      (!b.inspiration?.direction || (
        arr(b.inspiration.direction.terms, x => /^[a-z0-9][a-z0-9 -]{1,31}$/i.test(x), 8) &&
        arr(b.inspiration.direction.styles, x => Object.hasOwn(styleName, x), 2) &&
        arr(b.inspiration.direction.colors, x => /^#[a-f0-9]{6}$/i.test(x), 5)
      )) &&
      (allowEmpty || b.kinds.length) &&
      arr(b.styles, (x) => Object.hasOwn(styleName, x), 6) &&
      arr(b.colors, (x) => /^#[a-f0-9]{6}$/i.test(x)) &&
      arr(b.stores, (x) => SHOPPING_STORES.includes(x), SHOPPING_STORES.length) &&
      b.stores.length &&
      (!b.zip || /^\d{5}$/.test(b.zip)),
    'Check the room, budget, pieces, stores and ZIP.',
  )
}
function cartStream(body, signal) {
  const encoder = new TextEncoder()
  let closed = false
  const controller = new AbortController()
  const stream = new ReadableStream({
    async start(s) {
      const send = (event) => {
        if (!closed) s.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      }
      try {
        const result = await prepareCart(body, {
          signal: AbortSignal.any([signal, controller.signal]),
          onProgress: (message) => send({ message }),
          onWatch: (watch) => send({ watch }),
        })
        send({ result })
      } catch {
        send({ error: 'The cart session ended. No purchase was made.' })
      } finally {
        if (!closed) s.close()
      }
    },
    cancel() {
      closed = true
      controller.abort()
    },
  })
  return new Response(stream, { headers: { ...headers, 'Content-Type': 'application/x-ndjson' } })
}
export async function handle(request) {
  const url = new URL(request.url),
    path = url.pathname.slice(5)
  try {
    if (path === 'bilt/webhook') return await biltWebhook(request)
    if (path === 'bilt/hosted-webhook') return await hostedWebhook(request)
    const origin = request.headers.get('origin')
    const pinterestCallback = ['pinterest/callback', 'member/finish'].includes(path) && request.method === 'GET'
    if (!pinterestCallback && ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site'))
      return reply({ error: 'Open Inlay directly.' }, 403)
    if (path.startsWith('account/')) return await account(request)
    const live = !!(process.env.STRING_API_KEY || process.env.STRING_KEY)?.trim()
    if (path === 'status') {
      const auth = authMode(request)
      return reply({
        pinterest: !!auth && pinterestConfigured(),
        live: !!auth && live,
        ai: !!auth && !!process.env.OPENAI_API_KEY,
        auth,
        bilt: !!auth && biltConfigured(),
        hosted: !!auth && biltHostedConfigured(),
        member: !!auth && memberConfigured(),
        biltEnvironment: 'staging',
        confirmationEmail: !!auth && confirmationEmailConfigured(),
      })
    }
    // Retailer 3D files are public and belong to no account.
    if (path === 'model')
      return request.method === 'GET' ? await model(request) : reply({ error: 'Send a GET.' }, 405)
    if (path === 'member/complete') return await member(request, null)
    const user = await requireUser(request)
    if (path.startsWith('member/')) {
      await limit(user, 'member', 40)
      return await member(request, user)
    }
    if (path === 'hosted/status' && request.method === 'GET') {
      await limit(user, 'hosted-status', 60)
      return reply(await hostedStatus(user, url.searchParams.get('attempt'), request.signal))
    }
    if (path.startsWith('pinterest/')) {
      await limit(user, 'pinterest', 48)
      return await pinterest(request, user)
    }
    if (path === 'watch') return await (await import('./watch.mjs')).watch(request, user)
    if (!['search', 'cart', 'plans', 'revise', 'furnish', 'inspiration', 'bilt', 'hosted', 'confirmation'].includes(path))
      return reply({ error: 'Not found.' }, 404)
    if (request.method !== 'POST' || request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return reply({ error: 'Send a JSON POST.' }, 405)
    if (!live && ['cart', 'search'].includes(path))
      return reply({ error: 'String is not configured on this server.' }, 503)
    const raw = await request.text()
    ensure(raw.length < 64000, 'Request too large.')
    const b = JSON.parse(raw)
    ensure(b && typeof b === 'object', 'Invalid input.')
    await limit(user, path, { cart: 10, search: 48, plans: 8, revise: 40, furnish: 24, inspiration: 48, bilt: 8, hosted: 8, confirmation: 6 }[path])
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(path === 'cart' && !onNetlify() ? 150000 : 50000),
    ])
    if (path === 'confirmation') return reply(await sendConfirmation(user, b, signal))
    if (path === 'inspiration') {
      if (!['interpret', 'chat'].includes(b.action) && !live) return reply({ error: 'Live inspiration search requires a String connection.' }, 503)
      return reply(await inspiration(b, signal))
    }
    if (path === 'bilt') {
      // This web client cannot exchange the mobile kit's cst_ token. Never expose it.
      return reply(await checkBiltConnection(user, b, signal))
    }
    if (path === 'hosted') return reply(await hostedSession(user, b, signal, { origin: url.origin }))
    if (path === 'cart') {
      ensure(
        b.lines?.length && Array.isArray(b.lines) && b.lines.every((l) => l.product && !l.product.sample),
        'Only live products can go into a cart.',
      )
      return cartStream(b, signal)
    }
    if (path === 'plans') {
      ensure(
        typeof b.address === 'string' &&
          b.address.trim().length >= 6 &&
          b.address.length <= 160 &&
          (b.detail === undefined || (typeof b.detail === 'string' && b.detail.length <= 52)) &&
          Object.hasOwn(roomById, b.room),
        'Enter a street address and city.',
      )
      return reply(await floorplans(b.address, b.room, signal, b.detail))
    }
    if (path === 'furnish') {
      checkBrief(b.brief, true)
      ensure(!b.room || (Number.isFinite(b.room.width) && Number.isFinite(b.room.depth) &&
        b.room.width > 0 && b.room.width <= 50 && b.room.depth > 0 && b.room.depth <= 50), 'Check the room dimensions.')
      return reply(await furnish(b, signal))
    }
    checkBrief(b.brief)
    if (path === 'revise') {
      ensure(
        typeof b.text === 'string' &&
          b.text.length <= 400 &&
          Array.isArray(b.lines) &&
          b.lines.every((l) => Number.isFinite(l.product?.price) && Object.hasOwn(KINDS, l.product.kind)),
        'Check your edit.',
      )
      return reply(await revise(b, signal))
    }
    const { searchFurniture } = await import('./catalog.mjs')
    const result = await searchFurniture(b.brief, { signal })
    result.listings = result.listings.map(product => quoteProduct(product, user))
    return reply(result)
  } catch (e) {
    if (e instanceof Response) return e
    if (e instanceof SyntaxError) return reply({ error: 'Invalid request data.' }, 400)
    return reply({ error: 'Could not complete this request. Check the service connection and retry.' }, 502)
  }
}
