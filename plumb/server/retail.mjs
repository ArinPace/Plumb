// Only Shopify public product data, never a user's authenticated cart or customer account.
import { parseListing } from './catalog.mjs'
import { fitsSize } from '../src/lib/sizes.js'
import { fetchWeb } from './string.mjs'

import { cartLink } from '../src/lib/permalink.js'

// Runs in the retailer browser after loading its public cart permalink.
export async function shopifyRows() {
  if (
    location.origin !== 'https://nathanjames.com' ||
    location.pathname !== '/cart' ||
    /access denied|verify (?:that )?you are human|complete the captcha|request blocked|rate limit exceeded/i.test(
      document.body.innerText.slice(0, 1200),
    )
  )
    return null
  const response = await fetch('/cart.js', { redirect: 'error', cache: 'no-store' })
  if (!response.ok) return null
  const cart = await response.json()
  if (cart.currency !== 'USD' || !Array.isArray(cart.items)) return null
  return cart.items.map((item) => ({
    id: String(item.variant_id),
    sku: String(item.sku),
    qty: item.quantity,
    price: item.final_price ?? item.price,
  }))
}

export async function retailCart({ lines }, signal, progress, readBag, open, close) {
  const warnings = []
  if (!Array.isArray(lines) || !lines.length || lines.length > 16) throw Error('Bad cart')
  const inputs = lines.map(({ product: p, qty = 1, requestedSize }) => {
    if (
      p?.store !== 'nathan' ||
      !/^https:\/\/nathanjames\.com\/products\/[a-z0-9-]{1,200}$/.test(p.url) ||
      !Number.isFinite(p.price) ||
      !p.sku
    )
      throw Error('Bad item')
    return {
      kind: p.kind,
      requestedSize,
      dims: p.dims,
      variantId: String(p.variantId),
      sku: String(p.sku),
      url: p.url,
      qty,
      price: p.price,
      name: p.name,
      verified: false,
    }
  })
  const url = cartLink(inputs)
  const merged = new Map()
  for (const item of inputs) {
    const prev = merged.get(item.variantId)
    if (
      prev &&
      (prev.price !== item.price ||
        prev.sku !== item.sku ||
        prev.url !== item.url ||
        prev.requestedSize !== item.requestedSize)
    )
      throw Error('Conflicting items')
    if (prev) prev.qty += item.qty
    else merged.set(item.variantId, item)
  }
  const items = [...merged.values()]
  progress('Rechecking prices and stock with Nathan James')
  const checks = await Promise.all(
    items.map(async (item) => {
      const path = item.url + '.js'
      const raw = await fetchWeb(path, { signal, format: 'raw', validateFinal: (final) => final === path })
      const data = JSON.parse(raw)
      if (item.requestedSize && item.requestedSize !== 'any') {
        const fresh = parseListing(item.url, raw, item.kind)
        if (
          !fresh ||
          !fitsSize(fresh, item.requestedSize) ||
          fresh.variantId !== item.variantId ||
          (item.dims && ['w', 'd', 'h'].some((k) => item.dims[k] !== fresh.dims[k]))
        ) {
          item.reason = 'The selected size or dimensions changed.'
          return false
        }
      }
      const variant = data.variants?.find(
        (v) => String(v.id) === item.variantId && String(v.sku) === item.sku,
      )
      if (!variant?.available || variant.price !== Math.round(item.price * 100)) {
        item.reason = 'Price or availability changed. Refresh this piece.'
        return false
      }
      item.priceMatched = true
      return true
    }),
  )
  if (checks.includes(false))
    return {
      store: 'nathan',
      items,
      status: 'failed',
      warnings: ['Search again to check current prices.'],
      url: null,
    }
  let session
  const linkOnly = () => ({
    store: 'nathan',
    items,
    url,
    status: 'link',
    warnings: ['Products checked. Open the retailer link to create and verify the bag in your own browser.'],
  })
  try {
    progress('Opening the retailer bag in String Browser')
    session = await open()
    if (!session?.id) return linkOnly()
    const result = await readBag(session, url, signal, progress)
    if (!Array.isArray(result)) return linkOnly()
    for (const item of items)
      item.verified = result.some(
        (row) =>
          row.id === item.variantId &&
          row.sku === item.sku &&
          row.qty === item.qty &&
          row.price === Math.round(item.price * 100),
      )
    if (result.length !== items.length || items.some((i) => !i.verified)) return linkOnly()
    warnings.push(
      'String verified the items in a temporary bag. Open this link to load the same products in your browser. Review delivery before buying.',
    )
    return { store: 'nathan', url, status: 'ready', items, warnings, handoff: 'retailer' }
  } catch {
    return linkOnly()
  } finally {
    if (session?.id) await close(session.id).catch(() => {})
  }
}
