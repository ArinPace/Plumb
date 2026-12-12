// Ranks listings against the brief and the room read, and assembles a suggested set within budget.
import { SHARES, SET_QTY, KINDS, roomById, styleName, storeById, money } from './catalog.js'
import { deltaE, nameColor } from './color.js'
import { matchingTerms } from './inspiration.js'
import { fitsSize } from './sizes.js'

export function budgetLine(brief, kind) {
  const shares = SHARES[brief.room] || {}
  const total = Object.values(shares).reduce((a, b) => a + b, 0) || 1
  return Math.max(25, Math.round(((shares[kind] || 0.05) / total) * brief.budget / 10) * 10)
}

export function leadDays(product, zip) {
  const store = storeById[product.store]
  const base = store ? store.lead : 7
  // Rough distance factor from the first ZIP digit (east to west coast), so the estimate moves with location.
  const d = zip && /^\d/.test(zip) ? Math.abs(Number(zip[0]) - 1) : 2
  const bulky = ['sofa', 'bed', 'dresser', 'media', 'dtable', 'shelf'].includes(product.kind) ? 3 : 0
  return base + bulky + Math.round(d / 2)
}

export function scoreProduct(p, brief, read) {
  const reasons = []
  let score = 50
  const line = budgetLine(brief, p.kind)

  if (p.price <= line) {
    // Pieces that use more of their line tend to be better made; reward spending it well.
    score += 8 + 14 * (p.price / line)
    reasons.push(`Under your ${money(line)} line for ${KINDS[p.kind].plural.toLowerCase()}`)
  } else if (p.price <= line * 1.5) {
    score += 4
    reasons.push(`${money(p.price - line)} over your ${money(line)} line`)
  } else {
    score -= 18
  }

  const styleHits = p.styles.filter((s) => brief.styles.includes(s))
  if (styleHits.length) {
    score += 14 + 4 * (styleHits.length - 1)
    reasons.push(`${styleHits.map((s) => styleName[s]).join(' and ')} style`)
  } else if (brief.styles.length) {
    score -= 10
  }

  if (brief.colors.length) {
    let best = Infinity, bestHex = null
    for (const c of brief.colors) {
      const d = Math.min(deltaE(p.color, c), deltaE(p.wood, c) + 6)
      if (d < best) { best = d; bestHex = c }
    }
    if (best < 18) {
      score += 16
      reasons.push(`Matches the ${nameColor(bestHex)} in your palette`)
    } else if (best < 32) {
      score += 6
    } else {
      score -= 6
    }
  }

  const direction = brief.inspiration?.direction
  if (direction) {
    const matches = matchingTerms(p, direction)
    if (matches.length) {
      score += Math.min(25, 12 + 5 * matches.length)
      reasons.push('Design reference match: ' + matches.slice(0, 3).join(', '))
    }
    if (p.styles.some(style => direction.styles?.includes(style))) score += 5
    const shades = (direction.colors || []).filter(c => /^#[a-f0-9]{6}$/i.test(c))
    if (shades.some(c => deltaE(p.color, c) < 20)) {
      score += 10
      reasons.push('Matches your design idea’s palette')
    }
  }

  if (read) {
    if (read.floorIsWood && ['coffee', 'side', 'shelf', 'media', 'dtable', 'desk', 'nightstand', 'dresser', 'bed'].includes(p.kind)) {
      const d = deltaE(p.wood, read.floor)
      if (d < 22) { score += 6; reasons.push(`Pairs with your ${read.floorName} floor`) }
    }
    if (p.kind === 'rug' && deltaE(p.color, read.floor) < 12) score -= 6 // a rug the same color as the floor disappears
  }

  if (brief.zip && /^\d{5}$/.test(brief.zip)) {
    if (p.delivery?.zip===brief.zip && p.delivery.date) reasons.push('Delivery by '+p.delivery.date)
  }

  return { score, reasons }
}

export function deliveryDate(product, brief) {
  const quote = product.delivery
  return quote?.zip === brief.zip && /^\d{4}-\d{2}-\d{2}$/.test(quote?.date) ? quote.date : null
}

export function matchesBrief(product, brief) {
  if (!brief.stores.includes(product.store) || !fitsSize(product, brief.sizes?.[product.kind])) return false
  if (product.availability === 'out_of_stock' || !(product.price > 0 && product.price <= brief.budget)) return false
  const date = deliveryDate(product, brief)
  if (!date) return !(brief.strictDelivery && (brief.deliveryFrom || brief.deliveryBy))
  return (!brief.deliveryFrom || date >= brief.deliveryFrom) && (!brief.deliveryBy || date <= brief.deliveryBy)
}

export function rank(products, brief, read) {
  const kinds = brief.kinds || roomById[brief.room].kinds
  return products
    .filter((p) => kinds.includes(p.kind) && matchesBrief(p, brief))
    .map((p) => ({ product: p, ...scoreProduct(p, brief, read) }))
    .sort((a, b) => b.score - a.score)
}

// Best piece per category, then trade down until the set fits the budget.
export function suggestedSet(ranked, brief) {
  const kinds = brief.kinds || roomById[brief.room].kinds
  const qtyFor = (k) => brief.quantities?.[k] || (SET_QTY[brief.room] && SET_QTY[brief.room][k]) || 1
  const byKind = {}
  for (const r of ranked) (byKind[r.product.kind] ||= []).push(r)

  let picks = kinds
    .filter((k) => byKind[k] && byKind[k].length)
    .map((k) => ({ kind: k, options: byKind[k], i: 0, qty: qtyFor(k) }))

  const cost = () => picks.reduce((s, p) => s + p.options[p.i].product.price * p.qty, 0)

  let guard = 0
  while (cost() > brief.budget && picks.length && guard++ < 400) {
    // Trade down the pick where moving to a cheaper option saves the most for the least score lost.
    let best = null
    for (const pick of picks) {
      const cur = pick.options[pick.i]
      for (let j = 0; j < pick.options.length; j++) {
        const alt = pick.options[j]
        const save = (cur.product.price - alt.product.price) * pick.qty
        if (save <= 0) continue
        const lost = Math.max(1, cur.score - alt.score)
        const value = save / lost
        if (!best || value > best.value) best = { pick, j, value }
      }
    }
    if (best) best.pick.i = best.j
    else picks = picks.slice(0, -1) // nothing cheaper left: drop the lowest-priority piece
  }

  // Upgrade pass: spend what's left on near-equal fits from better-made lines.
  guard = 0
  while (guard++ < 200) {
    const remaining = brief.budget - cost()
    let best = null
    for (const pick of picks) {
      const cur = pick.options[pick.i]
      for (let j = 0; j < pick.options.length; j++) {
        const alt = pick.options[j]
        const extra = (alt.product.price - cur.product.price) * pick.qty
        if (extra <= 0 || extra > remaining || alt.score < cur.score - 16 || (brief.styles.length && !alt.product.styles.some((s) => brief.styles.includes(s)))) continue
        const gain = alt.score - cur.score + extra / Math.max(1, brief.budget) * 40
        if (!best || gain > best.gain) best = { pick, j, gain }
      }
    }
    if (!best) break
    best.pick.i = best.j
  }

  const items = picks.map((p) => ({ ...p.options[p.i], qty: p.qty }))
  return { items, total: items.reduce((s, it) => s + it.product.price * it.qty, 0) }
}
