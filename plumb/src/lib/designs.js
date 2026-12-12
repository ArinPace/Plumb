import { fitsSize, bedSize, sizeOptions } from './sizes.js'
import { KINDS, SET_QTY, STORES, STYLES, roomById } from './catalog.js'
import { BRIEF_COLORS, NAMED } from './color.js'
import { planSet } from './layout.js'
import { orderSummary } from './orders.js'
import { deliveryDate, matchesBrief, scoreProduct } from './suggest.js'

const unique = (values) => [...new Set(values)]
const valid = (n) => Number.isFinite(n) && n > 0
const sizeOK = (p) => p?.dims && [p.dims.w, p.dims.d, p.dims.h].every(valid)
const dollars = (n) => Math.round(n * 100) / 100
const key = (p) => p.store + ':' + (p.sku || (p.sample ? p.id : p.url) || p.id || p.name)
const within = (n, min, max) => Math.min(Math.max(n, min), max)

// All comparisons below are in the scan's world coordinates, in metres.
// Use conservative rotated bounding rectangles so irregular forms stay inside the room.
function box({ x, z, rot = 0 }, w, d, kind) {
  const c = Math.abs(Math.cos(rot)),
    s = Math.abs(Math.sin(rot))
  return { x, z, w: w * c + d * s, d: w * s + d * c, kind }
}

function footprint({ dims, kind }, pose) {
  return box(pose, dims.w / 100, dims.d / 100, kind)
}

function roomObstacles(room, lines = []) {
  const blocks = (room.items || []).map((o) => box(o, o.w, o.d, o.kind))
  for (const l of lines) if (l.placed && sizeOK(l.product)) blocks.push(footprint(l.product, l.placed))
  function reserve(wall, start, end, depth) {
    const mid = (start + end) / 2,
      length = Math.abs(end - start)
    if (wall === 'front' || wall === 'back') {
      const z = wall === 'front' ? room.z0 + depth / 2 : room.z1 - depth / 2
      blocks.push(box({ x: mid, z }, length, depth, 'fixed'))
    } else {
      const x = wall === 'left' ? room.x0 + depth / 2 : room.x1 - depth / 2
      blocks.push(box({ x, z: mid }, depth, length, 'fixed'))
    }
  }
  for (const o of room.wallItems || []) {
    if (o.kind === 'door') reserve(o.wall, o.u0, o.u1, 0.9)
    if (o.kind === 'glazing' && o.door) reserve(o.wall, o.door[0], o.door[1], 0.9)
    if (o.kind === 'radiator') reserve(o.wall, o.u0, o.u1, 0.3)
  }
  for (const system of room.wallSystems || []) {
    for (const part of ['desks', 'drawers', 'shelves']) {
      for (const o of system[part] || []) reserve(system.wall, o.u0, o.u1, part === 'shelves' ? 0.32 : 0.62)
    }
  }
  return blocks
}

function clear(a, obstacles) {
  for (const b of obstacles) {
    // A rug may be underneath furniture, but cannot overlap another rug or a doorway.
    if ((a.kind === 'rug') !== (b.kind === 'rug') && b.kind !== 'fixed') continue
    if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 0.025 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + 0.025)
      return false
  }
  return true
}

function inside(a, room) {
  return (
    a.x - a.w / 2 >= room.x0 - 1e-8 &&
    a.x + a.w / 2 <= room.x1 + 1e-8 &&
    a.z - a.d / 2 >= room.z0 - 1e-8 &&
    a.z + a.d / 2 <= room.z1 + 1e-8
  )
}

export function validatePlacement(product, placed, room, otherLines = []) {
  if (!placed || !room || !sizeOK(product) || product.dims.h / 100 > room.height) return false
  const a = footprint(product, placed)
  return inside(a, room) && clear(a, roomObstacles(room, otherLines))
}

// Try the designer's preferred spot, then edges of existing furniture, including
// the room's corners. Never return the untested centre as a last resort.
function arrange(product, near, room, obstacles) {
  let best,
    cost = Infinity
  for (const rot of unique([
    near.rot,
    (Math.round(near.rot / (Math.PI / 2)) * Math.PI) / 2,
    near.rot + Math.PI / 2,
    0,
    Math.PI / 2,
  ])) {
    const rect = footprint(product, { ...near, rot })
    const x0 = room.x0 + rect.w / 2,
      x1 = room.x1 - rect.w / 2
    const z0 = room.z0 + rect.d / 2,
      z1 = room.z1 - rect.d / 2
    if (x0 > x1 + 1e-8 || z0 > z1 + 1e-8) continue
    const xs = [within(near.x, x0, x1), x0, x1]
    const zs = [within(near.z, z0, z1), z0, z1]
    for (const b of obstacles) {
      const dx = (rect.w + b.w) / 2 + 0.04,
        dz = (rect.d + b.d) / 2 + 0.04
      xs.push(b.x - dx, b.x + dx)
      zs.push(b.z - dz, b.z + dz)
    }
    for (const x of xs) {
      if (x < x0 - 1e-8 || x > x1 + 1e-8) continue
      for (const z of zs) {
        if (z < z0 - 1e-8 || z > z1 + 1e-8) continue
        const loss = (x - near.x) ** 2 + (z - near.z) ** 2 + (rot === near.rot ? 0 : 0.25)
        if (loss >= cost || !clear({ ...rect, x, z }, obstacles)) continue
        best = { x, z, rot }
        cost = loss
        if (loss < 1e-6) return best
      }
    }
  }
  return best
}

const concepts = [
  { id: 'palette', name: 'Best match', description: 'Favors your palette, style and room finishes.', angle: 0 },
  {
    id: 'value',
    name: 'Spend less',
    description: 'Prioritizes lower costs, including estimated delivery.',
    angle: Math.PI,
  },
  {
    id: 'open',
    name: 'Open floor',
    description: 'Favors a smaller footprint and a different orientation.',
    angle: Math.PI / 2,
  },
]

function place(lines, brief, room, angle, kept) {
  if (!room) return lines
  // planSet uses a forward-facing camera in negative Z. Transform its local plan
  // back into the scanned room, whose origin need not be its centre.
  const spots = planSet(lines, { x: 0, z: -20 }, brief.room)
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const obstacles = roomObstacles(room)
  const out = []
  for (const line of lines) {
    const spot = spots[line.uid],
      x = spot.x,
      z = spot.z + 20
    const near = {
      x: (room.x0 + room.x1) / 2 + c * x + s * z,
      z: (room.z0 + room.z1) / 2 + c * z - s * x,
      rot: spot.rot + angle,
    }
    const pinned = kept.has(line.product.kind)
    const placed = arrange(line.product, pinned && line.placed ? line.placed : near, room, obstacles)
    if (!placed) {
      if (pinned) return []
      continue
    }
    out.push({ ...line, placed })
    obstacles.push(footprint(line.product, placed))
  }
  return out
}

function eligible(p, brief, room) {
  if (!sizeOK(p) || !matchesBrief(p, brief)) return false
  if (!room) return true
  const w = room.x1 - room.x0,
    d = room.z1 - room.z0
  const pw = p.dims.w / 100,
    pd = p.dims.d / 100
  return p.dims.h / 100 <= room.height && ((pw <= w && pd <= d) || (pw <= d && pd <= w))
}

function selection(lines, brief, score, count) {
  const { total } = orderSummary(lines, brief.zip)
  return { lines, score, total: dollars(total), count }
}

// Search a bounded frontier of combinations. Retain both high-scoring and
// inexpensive candidates, so a costly sofa cannot crowd out the rest of a room.
function combinations(groups, pinned, brief, concept, selected) {
  let beam = [selection(pinned, brief, 0, 0)]
  const utility = (option) => {
    if (concept.id === 'value') return -option.total
    return option.score - (option.total / brief.budget) * 8
  }
  // Avoid dropping the bed or sofa to afford a dozen accessories.
  const anchor = roomById[brief.room].kinds[0]
  const hasAnchor = (state) => state.lines.some((l) => l.product.kind === anchor)
  const compare = (a, b) =>
    Number(hasAnchor(b)) - Number(hasAnchor(a)) ||
    b.count - a.count ||
    utility(b) - utility(a) ||
    a.total - b.total
  for (const group of groups) {
    const next = [...beam]
    for (const prev of beam)
      for (const option of group) {
        const { product, qty, score } = option
        if (prev.total + product.price * qty > brief.budget + 1e-8) continue
        const footprintM2 = (product.dims.w * product.dims.d) / 10000
        const open = concept.id === 'open' ? (selected.has(key(product)) ? 15 : 0) + 30 * footprintM2 : 0
        const added = Array.from({ length: qty }, (_, i) => ({
          uid: concept.id + '-' + product.kind + '-' + i,
          product,
          placed: null,
        }))
        const state = selection([...prev.lines, ...added], brief, prev.score + score - open, prev.count + 1)
        if (state.total <= brief.budget) next.push(state)
      }
    next.sort(compare)
    beam = next.slice(0, 24)
    if (next.length > 24) {
      // Reserve alternatives at each level of coverage, including skipping
      // a category if it would prevent fulfilling several smaller ones.
      const cheapest = new Map()
      for (const row of next)
        if (!cheapest.has(row.count) || cheapest.get(row.count).total > row.total) cheapest.set(row.count, row)
      beam = unique([...beam, ...cheapest.values()])
    }
  }
  return beam.sort(compare)
}

function signature(lines, positions = false) {
  return lines
    .map((l) => {
      let id = key(l.product)
      if (positions && l.placed)
        id += ':' + [l.placed.x, l.placed.z, l.placed.rot].map((n) => Math.round(n * 10)).join(',')
      return id
    })
    .sort()
    .join('|')
}

export function generateDesigns({ products = [], brief, room = null, read = null, lines = [] }) {
  const b = { styles: [], colors: [], stores: STORES.map((s) => s.id), ...brief }
  if (!roomById[b.room] || !valid(b.budget)) return []
  const wanted = unique(b.kinds ?? roomById[b.room].kinds).filter((k) => Object.hasOwn(KINDS, k))
  const kept = new Set((b.keep || []).filter((k) => wanted.includes(k)))
  for (const k of kept) {
    const old = lines.filter(l=>l.product.kind===k && !l.ordered)
    if (old.some(l=>!fitsSize(l.product,b.sizes?.[k])) || (b.quantities?.[k] && old.length !== b.quantities[k])) kept.delete(k)
  }
  const pinned = lines
    .filter((l) => kept.has(l.product.kind) && !l.ordered)
    .map((l) => {
      const fresh = products.find((p) => key(p) === key(l.product))
      return { ...l, product: fresh || l.product, placed: room ? l.placed : null }
    })
  if (pinned.some((l) => !eligible(l.product, b, room)) || dollars(orderSummary(pinned, b.zip).total) > b.budget)
    return []
  const qtyFor = (k) => Math.max(1, Math.min(12, Math.trunc(b.quantities?.[k] || SET_QTY[b.room]?.[k] || 1)))
  const counts = (k) => pinned.filter((l) => l.product.kind === k).length || qtyFor(k)
  const excluded = new Set(lines.filter((l) => b.replace?.includes(l.product.kind)).map((l) => key(l.product)))
  const groups = wanted
    .filter((k) => !pinned.some((l) => l.product.kind === k))
    .map((kind) => {
      const choices = products.filter((p) => p.kind === kind && !excluded.has(key(p)) && eligible(p, b, room))
      return choices.map((product) => {
        const scored = {
          ...product,
          styles: product.styles || [],
          color: product.color || '#cccccc',
          wood: product.wood || '#987654',
        }
        const score = scoreProduct(scored, b, read?.floor ? read : null).score
        const speed = b.deliveryBy && deliveryDate(product, b) ? 100 : 0
        return { product, qty: qtyFor(kind), score: score + speed }
      })
    })

  const selected = new Set(),
    designs = []
  for (const concept of concepts) {
    const beam = combinations(groups, pinned, b, concept, selected)
    let best,
      bestQuality = -1
    for (const state of beam.slice(0, 12)) {
      if (!state.lines.length) continue
      const result = place(state.lines, b, room, concept.angle, kept)
      if (!result.length || designs.some((d) => signature(d.lines, true) === signature(result, true))) continue
      const novel = !designs.some((d) => signature(d.lines) === signature(result))
      const fulfilled = wanted.filter((k) => result.filter((l) => l.product.kind === k).length === counts(k))
      const quality = fulfilled.length * 1000 + result.length * 2 + Number(novel)
      if (quality > bestQuality) {
        bestQuality = quality
        best = { result, fulfilled, novel }
      }
      if (novel && fulfilled.length === wanted.length) break
      if (best?.novel && best.fulfilled.length >= kept.size + state.count) break
    }
    // If only one arrangement is possible, do not manufacture variants by deleting pieces.
    if (!best || (designs.length && best.fulfilled.length < wanted.length - designs[0].missing.length)) continue
    const { result, fulfilled, novel } = best
    const { total, merchandise } = orderSummary(result, b.zip)
    const missing = wanted.filter((k) => !fulfilled.includes(k))
    const warnings = []
    if (missing.length)
      warnings.push(
        'Still needed: ' +
          missing.map((k) => {
            const count = result.filter(l => l.product.kind === k).length
            const size = k === 'bed' && b.sizes?.bed && b.sizes.bed !== 'any' ? b.sizes.bed + ' ' : ''
            return (qtyFor(k) - count) + ' ' + size + (qtyFor(k)-count === 1 ? KINDS[k].label : KINDS[k].plural).toLowerCase()
          }).join(', ') +
          '. Check stock, room and budget.',
      )
    if (b.deliveryFrom && !b.deliveryBy && result.some((l) => !deliveryDate(l.product, b)))
      warnings.push('Delivery window is unconfirmed. Check dates at the store.')
    if (b.deliveryBy && result.some((l) => !deliveryDate(l.product, b)))
      warnings.push('Delivery by ' + b.deliveryBy + ' is unconfirmed. Check dates at the store.')
    if (!room) warnings.push('Add a room to check dimensions and placement.')
    const layoutOnly = novel
      ? {}
      : { name: 'Layout ' + (designs.length + 1), description: 'The same pieces arranged another way.' }
    if (concept.id === 'value' && novel && designs.length && total >= designs[0].total) {
      layoutOnly.name = 'Alternate mix'
      layoutOnly.description = 'A different combination at a similar budget.'
    }
    designs.push({
      ...concept,
      ...layoutOnly,
      lines: result,
      total: dollars(total),
      merchandise: dollars(merchandise),
      warnings,
      missing,
    })
    result.forEach((l) => selected.add(key(l.product)))
  }
  return designs
}

const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
function deadline(text, now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
  const rule = text.match(
    /\b(by|before|until|on|within|in)\s+(?:next\s+)?(\d{4}-\d\d-\d\d|\d+\s+days?|tomorrow|today|[a-z]+(?:\s+\d{1,2}(?:st|nd|rd|th)?)?)/,
  )
  if (!rule) return null
  const [, op, raw] = rule
  const d = new Date(today)
  if (/^\d{4}-/.test(raw)) {
    const [y, m, day] = raw.split('-').map(Number)
    d.setFullYear(y, m - 1, day)
    if (d.getDate() !== day || d.getMonth() + 1 !== m) return null
  } else if (weekday.includes(raw)) {
    d.setDate(d.getDate() + ((weekday.indexOf(raw) - d.getDay() + 7) % 7 || 7))
  } else if (/^\d+ days?$/.test(raw) || raw === 'tomorrow') {
    d.setDate(d.getDate() + (parseInt(raw, 10) || 1))
  } else if (raw !== 'today') {
    const m = months.indexOf(raw.slice(0, 3)),
      day = parseInt(raw.split(' ')[1], 10)
    if (m < 0 || !day) return null
    d.setMonth(m, day)
    if (d.getDate() !== day) return null
    if (d < today) d.setFullYear(d.getFullYear() + 1)
  }
  if (op === 'before') d.setDate(d.getDate() - 1)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

const aliases = {
  ...Object.fromEntries(Object.entries(KINDS).map(([id, k]) => [id, k.label.toLowerCase() + '|' + k.plural.toLowerCase()])),
  sofa: '(?<!sleeper )sofas?|couch(?:es)?|sectionals?',
  armchair: 'armchairs?|lounge chairs?',
  coffee: 'coffee tables?',
  side: 'side tables?|end tables?',
  rug: 'rugs?|carpets?',
  floorlamp: '(?:floor )?lamps?',
  shelf: 'shel(?:f|ves)|bookcases?|bookshel(?:f|ves)',
  plant: 'plant(?:er)?s?',
  media: 'media consoles?|tv stands?',
  bed: 'beds?',
  nightstand: 'nightstands?|bedside tables?',
  dresser: 'dressers?',
  mirror: '(?:floor )?mirrors?',
  desk: '(?<!standing )(?<!gaming )desks?',
  chair: '(?<!lounge )(?<!office )(?<!folding )chairs?',
  dtable: 'dining tables?',
  pouf: 'poufs?|ottomans?',
}
const pattern = (s) => new RegExp('\\b(?:' + s + ')\\b')
const numbers = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']

// Deterministic fallback for adjustments without an AI gateway. Every new budget
// refers to the current room total, including estimated tax and delivery.
export function parseRevision(text, brief, lines = [], now = new Date()) {
  const t = text
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  const next = { ...brief }
  delete next.replace // exclusions apply once, to the pieces being replaced
  const base = lines.length ? orderSummary(lines, brief.zip).total : brief.budget
  const reduce =
    t.match(
      /(?:save|reduce(?: (?:it|the price|the budget))?|cut|cheaper|less|lower|shave off)\s+(?:by\s+)?\$?([\d.]+)(%?)/,
    ) || t.match(/\$?([\d.]+)(%?)\s*(?:dollars? )?(?:cheaper|less|lower|off)\b/)
  const limit = t.match(
    /(?:under|below|up to|at most|cap(?: it)? at|budget(?: of| is| to)?|no more than)\s+\$?([\d.]+)(k?)/,
  )
  if (limit) next.budget = Number(limit[1]) * (limit[2] ? 1000 : 1)
  else if (reduce) next.budget = dollars(Math.max(0, base - Number(reduce[1]) * (reduce[2] ? base / 100 : 1)))
  else if (/\b(cheaper|more affordable|spend less)\b/.test(t)) next.budget = dollars(base * 0.9)

  const by = deadline(t, now)
  if (by) next.deliveryBy = by
  const styles = STYLES.filter((s) =>
    pattern(s.id === 'midcentury' ? 'mid[- ]?century' : s.id + (s.id === 'minimal' ? '(?:ist)?' : '')).test(t),
  )
  if (styles.length) next.styles = styles.map((s) => s.id)
  const palette = [
    ...BRIEF_COLORS.map(({ name, hex }) => [name.toLowerCase(), hex]),
    ...NAMED,
    ['blue', '#5C7389'],
    ['green', '#6E7350'],
    ['white', '#F4F4F2'],
    ['grey|gray', '#909598'],
    ['brown', '#6B4A33'],
  ]
  const colors = palette.filter(([name]) => pattern(name).test(t))
  if (colors.length) next.colors = unique(colors.map(([, hex]) => hex)).slice(0, 4)

  const excludedStores = STORES.filter((s) =>
    pattern('(?:no|avoid|except|without|exclude) (?:from )?' + s.name.toLowerCase()).test(t),
  )
  const stores = STORES.filter((s) => !excludedStores.includes(s) && pattern(s.name.toLowerCase()).test(t))
  if (stores.length) next.stores = stores.map((s) => s.id)
  else if (excludedStores.length)
    next.stores = (brief.stores || STORES.map((s) => s.id)).filter(
      (s) => !excludedStores.some((store) => store.id === s),
    )

  const kinds = new Set(brief.kinds ?? roomById[brief.room].kinds)
  const keep = new Set(brief.keep || [])
  const replace = new Set()
  const verbs =
    /(?=\b(?:keep|leave|preserve|remove|replace|swap|change|drop|without|skip|no|add|include|need|want)\b)/
  for (const clause of t.split(verbs)) {
    const action = clause.split(' ')[0]
    if (/^keep (?:the rest|everything else)/.test(clause)) {
      for (const { product } of lines)
        if (kinds.has(product.kind) && !replace.has(product.kind)) keep.add(product.kind)
    }
    for (const [kind, name] of Object.entries(aliases)) {
      const hit = clause.match(pattern(name))
      if (!hit) continue
      const prefix = clause.slice(0, hit.index).trim()
      const target = clause.match(/\b(?:to|with|for)\s+(?:(?:a|an|one|two|three|four|\d+)\s+)?(twin[ -]xl|california king|cal king|twin|full|queen|king)\b/)?.[1]
      const size = kind === 'bed' && (bedSize(target) || bedSize(clause))
      if (kind !== 'bed' && sizeOptions(kind).length) {
        const adjective = clause.slice(0,hit.index).match(/\b(compact|small|narrow|medium|large|wide)\s+$/)?.[1]
        if (adjective) {
          next.sizes = {...next.sizes, [kind]: ['compact','small','narrow'].includes(adjective) ? 'small' : adjective==='medium' ? 'medium' : 'large'}
          keep.delete(kind)
        }
      }
      if (size && !['remove', 'drop', 'without', 'skip', 'no'].includes(action)) {
        next.sizes = { ...next.sizes, bed: size }
        kinds.add(kind)
        keep.delete(kind)
      }
      const quantity = (size ? prefix.replace(/\b(?:twin(?:[ -](?:xl|extra long))?|(?:california |cal )?king|queen|full)(?:[ -]size[d]?)?$/i, '') : prefix).trim().split(' ').pop()
      const count = Number(quantity) || numbers.indexOf(quantity)
      if (['keep', 'preserve', 'leave'].includes(action)) {
        kinds.add(kind)
        keep.add(kind)
        replace.delete(kind)
      } else if (['remove', 'drop', 'without', 'skip', 'no'].includes(action)) {
        kinds.delete(kind)
        keep.delete(kind)
      } else if (['add', 'include', 'need', 'want', 'replace', 'swap', 'change'].includes(action) || count > 0) {
        kinds.add(kind)
        keep.delete(kind)
        if (['replace', 'swap', 'change'].includes(action)) replace.add(kind)
        if (count > 0 && count <= 12) next.quantities = { ...next.quantities, [kind]: count }
      }
    }
  }
  if (!next.sizes?.bed || next.sizes.bed === brief.sizes?.bed) {
    const toSize = t.match(/\b(?:change|switch|make|use|instead|replace|swap)\b.*?\b(?:to |with |a |an )?(twin[ -]xl|california king|cal king|twin|full|queen|king)\b/)
    if (toSize && kinds.has('bed')) {
      next.sizes = { ...next.sizes, bed: bedSize(toSize[1]) }
      keep.delete('bed')
    }
  }
  for (const key of ['quantities', 'sizes']) {
    if (next[key]) next[key] = Object.fromEntries(Object.entries(next[key]).filter(([k]) => kinds.has(k)))
  }
  // Preserve unchanged array references so the optional language backend can
  // fill gaps without modifying explicitly understood criteria.
  const changed = (set, list) => set.size !== list.length || list.some((k) => !set.has(k))
  if (changed(kinds, brief.kinds ?? roomById[brief.room].kinds)) next.kinds = [...kinds]
  if (replace.size) next.replace = [...replace]
  if (changed(keep, brief.keep || [])) next.keep = [...keep]
  return next
}
