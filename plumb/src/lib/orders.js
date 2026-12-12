import { storeById } from './catalog.js'
import { leadDays } from './suggest.js'

// Rough state sales tax by first ZIP digit. An estimate only; stores compute the real figure.
const TAX_BY_ZIP_DIGIT = [0.0625, 0.08875, 0.06, 0.07, 0.07, 0.07, 0.0725, 0.0825, 0.066, 0.0725]

export function taxRate(zip) {
  return zip && /^\d/.test(zip) ? TAX_BY_ZIP_DIGIT[Number(zip[0])] : 0.07
}

export function orderSummary(lines, zip) {
  const byStore = new Map()
  for (const l of lines) {
    if (!byStore.has(l.product.store)) byStore.set(l.product.store, [])
    byStore.get(l.product.store).push(l)
  }
  const rate = taxRate(zip)
  const orders = [...byStore.entries()].map(([store, ls]) => {
    const merchandise = ls.reduce((s, l) => s + l.product.price, 0)
    const delivery = storeById[store] ? storeById[store].shipping : 0
    const tax = Math.round(merchandise * rate * 100) / 100
    return {
      store,
      lines: ls,
      merchandise,
      delivery,
      tax,
      total: merchandise + delivery + tax,
      lead: Math.max(...ls.map((l) => leadDays(l.product, zip))),
    }
  })
  const merchandise = orders.reduce((s, o) => s + o.merchandise, 0)
  const delivery = orders.reduce((s, o) => s + o.delivery, 0)
  const tax = orders.reduce((s, o) => s + o.tax, 0)
  return { orders, merchandise, delivery, tax, total: merchandise + delivery + tax, rate }
}
