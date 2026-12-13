// Places pieces on the floor the way a designer would start a plan: anchor piece first,
// then the rest arranged around it. Coordinates are meters; the camera looks down -Z.

import { clampToRoom } from './reconstruct.js'

const deg = (d) => (d * Math.PI) / 180

export function footprint(p, rot = 0) {
  const w = p.dims.w / 100, d = p.dims.d / 100
  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot))
  return { w: w * c + d * s, d: w * s + d * c }
}

function overlaps(a, b) {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w - 0.02 && Math.abs(a.z - b.z) * 2 < a.d + b.d - 0.02
}

// Find the nearest free spot to `near` for a product, given already placed pieces.
export function freeSpot(product, placed, near, rot = 0, maxZ = -0.8, bounds = null, snap = false) {
  const fit = (x, z) => clampToRoom({ x, z, rot }, product, bounds, snap)
  if (product.kind === 'rug') return fit(near.x, near.z)
  const fp = footprint(product, rot)
  const others = placed
    .filter((p) => p.product.kind !== 'rug' && p.placed)
    .map((p) => ({ x: p.placed.x, z: p.placed.z, ...footprint(p.product, p.placed.rot || 0) }))
  for (let ring = 0; ring < 14; ring++) {
    const steps = ring === 0 ? 1 : ring * 8
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      const x = near.x + Math.cos(a) * ring * 0.35
      const z = Math.min(maxZ, near.z + Math.sin(a) * ring * 0.3)
      const position = fit(x, z)
      const cand = { ...position, ...fp }
      if (!others.some((o) => overlaps(cand, o))) return position
    }
  }
  return fit(near.x, near.z)
}

// Arrange a whole set around a center point. items: [{ uid, product }]
export function planSet(items, center, room, options = {}) {
  const C = center
  const out = {}
  const byKind = {}
  for (const it of items) (byKind[it.product.kind] ||= []).push(it)
  const first = (k) => byKind[k] && byKind[k][0]
  const w = (it) => (it ? it.product.dims.w / 100 : 0)
  const d = (it) => (it ? it.product.dims.d / 100 : 0)
  const set = (it, x, z, rot = 0) => { if (it) out[it.uid] = { x, z: options.box ? z : Math.min(-0.8, z), rot } }

  if (room === 'living') {
    const sofa = first('sofa')
    const backZ = C.z - 0.9
    set(first('rug'), C.x, C.z - 0.2)
    set(sofa, C.x, backZ)
    set(first('coffee'), C.x, backZ + d(sofa) / 2 + 0.45 + d(first('coffee')) / 2)
    set(first('armchair'), C.x + Math.max(1.3, w(sofa) / 2 + 0.6), C.z + 0.15, deg(-55))
    set(first('floorlamp'), C.x - w(sofa) / 2 - 0.3, backZ - 0.1)
    set(first('side'), C.x + w(sofa) / 2 + 0.3, backZ + 0.05)
    set(first('shelf'), C.x - w(sofa) / 2 - 1.0, backZ - 0.25)
    set(first('media'), C.x + w(sofa) / 2 + 1.25, C.z - 0.3, deg(-90))
    set(first('plant'), C.x - w(sofa) / 2 - 0.4, C.z + 0.5)
    set(first('pouf'), C.x - 0.85, C.z + 0.45)
  } else if (room === 'bedroom') {
    const bed = first('bed')
    const headZ = C.z - 1.6
    const bedZ = headZ + d(bed) / 2
    const beds = byKind.bed || []
    const span = beds.reduce((sum, item) => sum + w(item), 0) + Math.max(0, beds.length - 1) * .58
    let edge = C.x - span / 2
    for (const item of beds) {
      set(item, edge + w(item) / 2, headZ + d(item) / 2)
      edge += w(item) + .58
    }
    set(first('wardrobe'), C.x + span / 2 + .48, C.z + .2, deg(-90))
    set(first('desk'), C.x - span / 2 - .65, C.z + .55, deg(90))
    set(first('rug'), C.x, bedZ + 0.4)
    const ns = byKind.nightstand || []
    ns.forEach((n, i) => set(n, C.x + (i % 2 ? 1 : -1) * (w(bed) / 2 + 0.35), headZ + 0.25))
    set(first('dresser'), C.x + w(bed) / 2 + 1.2, C.z + 0.1, deg(-90))
    set(first('mirror'), C.x - w(bed) / 2 - 1.1, C.z - 0.2, deg(90))
    set(first('floorlamp'), C.x - w(bed) / 2 - 0.9, headZ + 0.2)
    set(first('armchair'), C.x - w(bed) / 2 - 0.6, C.z + 0.9, deg(40))
    set(first('plant'), C.x + w(bed) / 2 + 0.9, headZ + 0.1)
  } else if (room === 'office') {
    const desk = first('desk')
    const deskZ = C.z - 0.9
    set(first('rug'), C.x, C.z - 0.4)
    set(desk, C.x, deskZ)
    ;(byKind.chair || []).forEach((c, i) => set(c, C.x + i * 0.6, deskZ + d(desk) / 2 + 0.15, Math.PI))
    set(first('shelf'), C.x - w(desk) / 2 - 0.8, deskZ - 0.15)
    set(first('floorlamp'), C.x + w(desk) / 2 + 0.35, deskZ - 0.1)
    set(first('armchair'), C.x + w(desk) / 2 + 0.9, C.z + 0.4, deg(-50))
    set(first('plant'), C.x - w(desk) / 2 - 0.3, C.z + 0.3)
  } else if (room === 'dining' || room === 'kitchen') {
    const table = first('dtable')
    const tz = C.z - 0.5
    set(first('rug'), C.x, tz)
    set(table, C.x, tz)
    const chairs = byKind.chair || []
    const round = table && table.product.variant === 'pedestal'
    chairs.forEach((c, i) => {
      if (round) {
        const a = (i / Math.max(chairs.length, 1)) * Math.PI * 2 + Math.PI / 4
        const r = w(table) / 2 + 0.25
        set(c, C.x + Math.sin(a) * r, tz + Math.cos(a) * r, a + Math.PI)
      } else {
        const back = i % 2 === 0
        const col = Math.floor(i / 2)
        const cols = Math.ceil(chairs.length / 2)
        const x = C.x + (col - (cols - 1) / 2) * Math.min(0.62, (w(table) - 0.3) / Math.max(cols - 1, 1))
        set(c, x, back ? tz - d(table) / 2 - 0.22 : tz + d(table) / 2 + 0.22, back ? 0 : Math.PI)
      }
    })
    set(first('media'), C.x, tz - (d(table) / 2 + 1.25))
    set(first('mirror'), C.x - w(table) / 2 - 1.2, tz, deg(90))
    set(first('floorlamp'), C.x + w(table) / 2 + 1.0, tz - 0.8)
    set(first('plant'), C.x - w(table) / 2 - 0.9, tz - 1.0)
  }

  // Anything left unplaced goes to the nearest free spot.
  const placedSoFar = items.filter((it) => out[it.uid]).map((it) => ({ product: it.product, placed: out[it.uid] }))
  for (const it of items) {
    if (!out[it.uid]) {
      out[it.uid] = freeSpot(it.product, placedSoFar, C)
      placedSoFar.push({ product: it.product, placed: out[it.uid] })
    }
  }
  return out
}
