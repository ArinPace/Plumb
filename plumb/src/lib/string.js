// The String adapter. Every agent task in Plumb goes through here.
//
// Live mode: set VITE_STRING_ENDPOINT to the HTTP trigger of a String agent. Plumb POSTs
//   { task: 'furniture_search', brief }            -> expects { listings: [Listing] }
//   { task: 'furniture_checkout', orders, details } -> expects { orders: [{ store, po, status }] }
// A Listing is { store, name, kind, price, color, colorName?, dims: {w,d,h} (cm), url, styles? }.
//
// Demo mode (no endpoint): a faithful simulation against the bundled sample catalog, with
// per-store agents running in parallel and reporting progress as they go.

import { CATALOG, STORES, storeById, roomById, KINDS } from './catalog.js'
import { rank, suggestedSet } from './suggest.js'

export const STRING_ENDPOINT = (import.meta.env && import.meta.env.VITE_STRING_ENDPOINT) || ''
export const STRING_MODE = STRING_ENDPOINT ? 'live' : 'demo'

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Stopped', 'AbortError')) }, { once: true })
  })

const jitter = (a, b) => a + Math.random() * (b - a)

async function callString(body, signal) {
  const res = await fetch(STRING_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok) throw new Error(`String returned ${res.status}`)
  return res.json()
}

function normalizeListing(l, i) {
  const kind = KINDS[l.kind] ? l.kind : 'side'
  return {
    id: `live-${l.store}-${i}`,
    store: l.store,
    name: l.name,
    kind,
    variant: l.variant || '',
    styles: l.styles || [],
    colorName: l.colorName || '',
    color: l.color || '#BBBBBB',
    wood: l.wood || '#8A6A4A',
    price: Number(l.price) || 0,
    dims: l.dims || { w: 100, d: 60, h: 60 },
    url: l.url,
    sample: false,
  }
}

/**
 * Search the selected stores for pieces that fit the brief.
 * onEvent({ store, status: 'running'|'done'|'error', message, checked?, kept? })
 */
export async function search(brief, read, onEvent, signal) {
  const started = performance.now()
  const room = roomById[brief.room]
  const kindsText = room.kinds.slice(0, 4).map((k) => KINDS[k].plural.toLowerCase()).join(', ')

  if (STRING_MODE === 'live') {
    brief.stores.forEach((s) => onEvent({ store: s, status: 'running', message: `String agent searching ${storeById[s].domain}` }))
    const data = await callString({ task: 'furniture_search', brief }, signal)
    const listings = (data.listings || []).map(normalizeListing)
    brief.stores.forEach((s) => {
      const kept = listings.filter((l) => l.store === s).length
      onEvent({ store: s, status: 'done', message: `Kept ${kept}`, kept })
    })
    const ranked = rank(listings, brief, read)
    return { ranked, set: suggestedSet(ranked, brief), ms: performance.now() - started }
  }

  const all = rank(CATALOG, brief, read)
  await Promise.all(
    brief.stores.map(async (storeId) => {
      const store = storeById[storeId]
      const inStore = CATALOG.filter((p) => p.store === storeId && room.kinds.includes(p.kind))
      const kept = all.filter((r) => r.product.store === storeId).length
      onEvent({ store: storeId, status: 'running', message: `Opening ${store.domain}` })
      await sleep(jitter(250, 600), signal)
      onEvent({ store: storeId, status: 'running', message: `Searching ${kindsText}` })
      await sleep(jitter(500, 1300), signal)
      onEvent({ store: storeId, status: 'running', message: `Checking price, size and finish on ${inStore.length} listings` })
      await sleep(jitter(400, 1000), signal)
      onEvent({
        store: storeId,
        status: 'done',
        message: kept ? `Kept ${kept} of ${inStore.length}` : `Nothing here fits the brief`,
        checked: inStore.length,
        kept,
      })
    })
  )
  return { ranked: all, set: suggestedSet(all, brief), ms: performance.now() - started }
}

const CHECKOUT_STEPS = [
  (o) => `Opening ${storeById[o.store].domain} cart`,
  (o) => `Adding ${o.lines.length} ${o.lines.length === 1 ? 'item' : 'items'}`,
  (o) => `Entering delivery address`,
  (o) => `Choosing standard delivery`,
  (o) => `Paying with card ending ${o.cardLast4}`,
]

function poNumber(storeId) {
  const prefix = { ikea: 'IK', article: 'AR', burrow: 'BU', westelm: 'WE', cb2: 'CB', rnb: 'RB' }[storeId] || 'PO'
  return `${prefix}-${Math.floor(100000 + Math.random() * 899999)}`
}

/**
 * Place one order per store. onEvent({ store, step, total, message, status, po? })
 */
export async function checkout(orders, details, onEvent, signal) {
  if (STRING_MODE === 'live') {
    orders.forEach((o) => onEvent({ store: o.store, step: 1, total: 1, status: 'running', message: 'String agent checking out' }))
    const data = await callString({ task: 'furniture_checkout', orders, details }, signal)
    const placed = data.orders || []
    placed.forEach((p) => onEvent({ store: p.store, step: 1, total: 1, status: 'done', message: 'Order confirmed', po: p.po }))
    return placed
  }

  return Promise.all(
    orders.map(async (o) => {
      const total = CHECKOUT_STEPS.length + 1
      await sleep(jitter(100, 500), signal)
      for (let i = 0; i < CHECKOUT_STEPS.length; i++) {
        onEvent({ store: o.store, step: i + 1, total, status: 'running', message: CHECKOUT_STEPS[i]({ ...o, cardLast4: details.cardLast4 }) })
        await sleep(jitter(450, 1100), signal)
      }
      const po = poNumber(o.store)
      onEvent({ store: o.store, step: total, total, status: 'done', message: 'Order confirmed', po })
      return { store: o.store, po, status: 'confirmed' }
    })
  )
}

export { STORES }
