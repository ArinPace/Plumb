export function cartLink(items) {
  const counts = new Map()
  for (const { variantId, qty = 1 } of items) {
    if (!/^\d{8,18}$/.test(variantId) || !Number.isInteger(qty) || qty < 1 || qty > 16)
      throw Error('Invalid quantity or variant')
    counts.set(String(variantId), (counts.get(String(variantId)) || 0) + qty)
  }
  if (!counts.size || [...counts.values()].reduce((a, b) => a + b, 0) > 16) throw Error('Choose 1–16 pieces')
  return (
    'https://nathanjames.com/cart/' + [...counts].map(([id, n]) => id + ':' + n).join(',') + '?storefront=true'
  )
}
