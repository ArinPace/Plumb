import { createHash } from 'node:crypto'
import { storeById, money } from '../src/lib/catalog.js'
import { orderSummary } from '../src/lib/orders.js'

export const confirmationEmailConfigured = () => Boolean(process.env.RESEND_API_KEY?.trim() && process.env.PLUMB_EMAIL_FROM?.trim())
const fail = message => { throw Response.json({ error: message }, { status: 400 }) }

export async function sendConfirmation(user, body, signal) {
  if (!user?.id || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email || ''))
    throw Response.json({ error: 'Sign in with a verified email for your confirmation.' }, { status: 401 })
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body?.id || '') ||
      !['Bilt', 'Retailers'].includes(body.provider) || !Array.isArray(body.lines) || !body.lines.length || body.lines.length > 500 ||
      (body.zip !== '' && !/^\d{5}$/.test(body.zip))) fail('Check the confirmation details.')
  const lines = body.lines.map(line => {
    if (!line || !Object.hasOwn(storeById, line.store) || typeof line.name !== 'string' || !line.name.trim() || line.name.length > 200 ||
        /[\r\n\x00-\x1f]/.test(line.name) || typeof line.sku !== 'string' || line.sku.length > 80 || /[\r\n\x00-\x1f]/.test(line.sku) ||
        !Number.isFinite(line.price) || line.price < 0 || line.price > 100000) fail('Check the furniture in this confirmation.')
    return { product: { store: line.store, name: line.name, sku: line.sku, price: Math.round(line.price * 100) / 100 } }
  })
  if (!confirmationEmailConfigured()) return { sent: false, reason: 'email_not_configured' }
  const summary = orderSummary(lines, body.zip)
  const text = [
    'Your room.io simulated order confirmation',
    'Reference: PREVIEW-' + body.id,
    'Checkout: ' + body.provider,
    'This is a simulated purchase. No payment was charged, no retailer order was placed and no delivery is scheduled.',
    '',
    ...summary.orders.flatMap(order => [storeById[order.store].name,
      ...order.lines.map(({ product }) => '  ' + product.name + ' · ' + product.sku + ' · ' + money(product.price, true)), '']),
    'Estimated total: ' + money(summary.total, true),
    ...(body.provider === 'Bilt' ? ['Illustrative points: ' + summary.orders.reduce((sum, order) => sum + Math.floor(order.lines.reduce((n, line) => n + Math.round(line.product.price * 100), 0) / 100), 0),
      'Illustrative 1 point per $1 of furniture, rounded down per retailer; excludes tax and delivery. No actual Bilt points were awarded.'] : []),
  ].join('\n')
  const key = createHash('sha256').update(user.id + ':' + body.id).digest('hex')
  let response
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal || new AbortController().signal, AbortSignal.timeout(10000)]),
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'confirmation/' + key },
      body: JSON.stringify({ from: process.env.PLUMB_EMAIL_FROM, to: [user.email], subject: 'Your room.io simulated order confirmation', text }),
    })
    if (!response.ok) { await response.body?.cancel(); return { sent: false, reason: 'email_provider_failed' } }
    const result = await response.json()
    return result?.id ? { sent: true, email: user.email } : { sent: false, reason: 'email_provider_failed' }
  } catch { return { sent: false, reason: 'email_provider_failed' } }
}
