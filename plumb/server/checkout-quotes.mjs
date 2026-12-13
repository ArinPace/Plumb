import { createHmac, timingSafeEqual } from 'node:crypto'
import { biltSessionConfigured } from './bilt-state.mjs'
export function quoteProduct(product, user, now = Date.now()) {
  if (!biltSessionConfigured()) return product
  const body = Buffer.from(JSON.stringify({ user: user.id, id: product.id, name: product.name, price: product.price,
    store: product.store, sku: String(product.sku), until: now + 86400000 })).toString('base64url')
  const signature = createHmac('sha256', process.env.BILT_SESSION_SECRET).update(body).digest('base64url')
  return { ...product, checkoutQuote: body + '.' + signature }
}
export function readQuote(value, user) {
  try {
    if (!biltSessionConfigured() || typeof value !== 'string' || value.length > 3000) return null
    const [body, signature, extra] = value.split('.')
    if (extra || !body || !signature) return null
    const expected = createHmac('sha256', process.env.BILT_SESSION_SECRET).update(body).digest()
    const supplied = Buffer.from(signature, 'base64url')
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null
    const product = JSON.parse(Buffer.from(body, 'base64url'))
    if (product.user !== user.id || product.until <= Date.now() || !Number.isFinite(product.price) || product.price <= 0 || product.price > 100000 || typeof product.name !== 'string' || typeof product.id !== 'string') return null
    return product
  } catch { return null }
}
