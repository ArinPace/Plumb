// Room scan solver.
//
// The room is assumed to be a rectangular box. Each scan photo faces one wall from roughly the same
// spot. Per photo we turn relative depth into meters using the pixels the segmenter labels "floor",
// then read off: the distance to the wall it faces, evidence for the side walls, the ceiling height,
// and every object the segmenter found, measured in 3D. Then the photos are fused in one room frame:
// the scan position is the origin, the floor is y = 0, and photo 1 faces -Z.

import { sampler, camera, autoTilt } from './reconstruct.js'
import { mix } from './color.js'
import { calibrateLines } from './vp.js'

const ZMIN = 0.3
const ZMAX = 12
const PLASTER = '#F6F6F3'
export const DEFAULT_ROOM = { x0: -2, x1: 2, z0: -2, z1: 2, height: 2.6 }

// ---------- ADE20K classes to what Inlay models ----------
// group: 'floor' | 'wall' | 'ceiling' | a wall item | a floor object | null (ignored)
const CLASS_GROUP = {
  floor: 'floor', rug: 'rug',
  wall: 'wall', column: 'wall',
  ceiling: 'ceiling',
  windowpane: 'window', sky: 'window', building: 'window', tree: 'window', skyscraper: 'window', house: 'window', blind: 'window', awning: 'window',
  door: 'door', 'screen door': 'door',
  curtain: 'curtain',
  painting: 'art', poster: 'art', 'bulletin board': 'art', signboard: 'art', clock: 'art',
  mirror: 'mirror',
  radiator: 'radiator',
  'television receiver': 'tv', monitor: 'tv', 'crt screen': 'tv', screen: 'tv',
  sofa: 'sofa',
  armchair: 'armchair', 'swivel chair': 'armchair',
  chair: 'chair', seat: 'chair', stool: 'chair', bench: 'chair',
  ottoman: 'pouf',
  bed: 'bed', cradle: 'bed',
  table: 'table', 'pool table': 'table', 'kitchen island': 'counter', counter: 'storage', countertop: 'storage',
  'coffee table': 'coffee',
  desk: 'desk',
  cabinet: 'storage', wardrobe: 'storage', 'chest of drawers': 'storage', buffet: 'storage', case: 'storage',
  shelf: 'shelf', bookcase: 'shelf',
  plant: 'plant', flower: 'plant', palm: 'plant', pot: 'plant',
  lamp: 'lamp',
  refrigerator: 'appliance', stove: 'appliance', oven: 'appliance', washer: 'appliance', dishwasher: 'appliance',
  fireplace: 'fireplace',
  person: 'occupant', blanket: 'occupant', pillow: 'occupant', cushion: 'occupant', quilt: 'occupant', bag: 'occupant',
  bathtub: 'fixture', toilet: 'fixture', sink: 'fixture',
}

// Too small to matter for the room's size or what fits in it: not measured, not drawn.
const SMALL_KINDS = new Set(['lamp', 'plant', 'pouf', 'art', 'mirror', 'book'])
export const WALL_KINDS = new Set(['window', 'door', 'curtain', 'art', 'mirror', 'radiator', 'tv'])

// Plausible sizes in meters [min, max] and a depth prior for floor objects.
const PRIOR = {
  sofa: { w: [1.3, 3.2], h: [0.65, 1.0], d: 0.92 },
  armchair: { w: [0.6, 1.1], h: [0.65, 1.1], d: 0.8 },
  chair: { w: [0.4, 0.65], h: [0.75, 1.05], d: 0.5 },
  pouf: { w: [0.4, 0.9], h: [0.3, 0.5], d: 0.5 },
  bed: { w: [0.9, 2.1], h: [0.45, 1.2], d: 2.05 },
  table: { w: [0.7, 2.6], h: [0.68, 0.8], d: 0.9 },
  counter: { w: [0.8, 3.5], h: [0.85, 0.95], d: 0.62 },
  coffee: { w: [0.5, 1.5], h: [0.3, 0.5], d: 0.6 },
  desk: { w: [0.8, 1.8], h: [0.7, 0.78], d: 0.65 },
  storage: { w: [0.4, 2.4], h: [0.4, 2.3], d: 0.48 },
  shelf: { w: [0.4, 2.4], h: [0.8, 2.4], d: 0.34 },
  plant: { w: [0.3, 1.0], h: [0.4, 2.0], d: 0.45 },
  lamp: { w: [0.25, 0.6], h: [0.4, 1.9], d: 0.35 },
  appliance: { w: [0.55, 0.95], h: [0.8, 2.0], d: 0.65 },
  fireplace: { w: [0.8, 2.0], h: [0.6, 1.4], d: 0.4 },
  fixture: { w: [0.4, 1.8], h: [0.4, 0.9], d: 0.6 },
  rug: { w: [0.6, 4.0], h: [0.01, 0.01], d: 1.6 },
}

export const KIND_LABEL = {
  window: 'Window', door: 'Door', curtain: 'Curtain', art: 'Wall art', mirror: 'Mirror', radiator: 'Radiator', tv: 'TV',
  sofa: 'Sofa', armchair: 'Armchair', chair: 'Chair', pouf: 'Ottoman', bed: 'Bed', table: 'Table', counter: 'Counter',
  coffee: 'Coffee table', desk: 'Desk', storage: 'Cabinet', shelf: 'Shelving', plant: 'Plant', lamp: 'Lamp',
  appliance: 'Appliance', fireplace: 'Fireplace', fixture: 'Fixture', rug: 'Rug',
}

// ---------- small numeric helpers ----------
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
function pct(arr, p) {
  if (!arr.length) return NaN
  const s = Float64Array.from(arr).sort()
  return s[clamp(Math.round(p * (s.length - 1)), 0, s.length - 1)]
}
function fitLine(xs, ys, idx) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0
  for (const i of idx) { n++; sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i] }
  const den = n * sxx - sx * sx
  if (n < 8 || Math.abs(den) < 1e-12) return null
  const a = (n * sxy - sx * sy) / den
  return { a, b: (sy - a * sx) / n }
}
const hex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')
function avgColor(list) {
  if (!list.length) return null
  let r = 0, g = 0, b = 0
  for (const c of list) { r += c[0]; g += c[1]; b += c[2] }
  return hex(r / list.length, g / list.length, b / list.length)
}

// Photos lie about color: a backlit room reads dark grey. Keep each surface's hue, and bring its
// lightness and saturation into the range real walls, floors and furniture have.
function tone(h, minL, maxL, maxS) {
  if (!h) return h
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
  let H = 0, S = 0
  const L0 = (mx + mn) / 2
  if (mx !== mn) {
    const d = mx - mn
    S = L0 > 0.5 ? d / (2 - mx - mn) : d / (mx + mn)
    H = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
    H /= 6
  }
  const L = clamp(L0, minL, maxL), Sn = Math.min(S, maxS)
  const q = L < 0.5 ? L * (1 + Sn) : L + Sn - L * Sn, p = 2 * L - q
  const f = (t) => {
    t = (t + 1) % 1
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
  }
  return hex(f(H + 1 / 3) * 255, f(H) * 255, f(H - 1 / 3) * 255)
}

// Pixels of the photo at a small working size, for colors.
export async function photoPixels(src, W = 160) {
  const img = new Image()
  img.src = src
  await img.decode()
  const H = Math.round((W * img.naturalHeight) / img.naturalWidth)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, W, H)
  return { data: ctx.getImageData(0, 0, W, H).data, w: W, h: H }
}

// ---------- per photo ----------
function groupMap(seg) {
  const groups = seg.labels.map((n) => CLASS_GROUP[n] || null)
  const out = new Array(seg.data.length)
  for (let i = 0; i < seg.data.length; i++) out[i] = groups[seg.data[i]]
  return out
}

// Ray through (u, v) meets the floor at this view depth, or null.
function floorZ(cam, u, v) {
  const dy = (1 - 2 * v) * cam.tanY * cam.cos + cam.sin
  if (dy >= -1e-4) return null
  return cam.h / -dy
}
function toShot(cam, u, v, Z) {
  const xc = (2 * u - 1) * cam.tanX * Z
  const yc = (1 - 2 * v) * cam.tanY * Z
  const zc = -Z
  return [xc, yc * cam.cos - zc * cam.sin + cam.h, yc * cam.sin + zc * cam.cos]
}

// Robust a, b in disparity = a / Z + b using pixels the segmenter calls floor (or rug).
function fitFloor(sample, cam, groupAt) {
  const xs = [], ys = []
  const G = 64
  for (let j = 0; j < G; j++) {
    const v = 0.35 + ((j + 0.5) / G) * 0.65
    for (let i = 0; i < G; i++) {
      const u = 0.03 + ((i + 0.5) / G) * 0.94
      const g = groupAt(u, v)
      if (g !== 'floor' && g !== 'rug') continue
      const Zf = floorZ(cam, u, v)
      if (!Zf || Zf < 0.4 || Zf > 9) continue
      xs.push(1 / Zf)
      ys.push(sample(u, v))
    }
  }
  if (xs.length < 30) return null
  let idx = xs.map((_, i) => i)
  let fit = fitLine(xs, ys, idx)
  for (let it = 0; it < 3 && fit; it++) {
    const res = idx.map((i) => ({ i, r: Math.abs(ys[i] - (fit.a * xs[i] + fit.b)) })).sort((p, q) => p.r - q.r)
    idx = res.slice(0, Math.max(24, Math.floor(res.length * 0.65))).map((p) => p.i)
    fit = fitLine(xs, ys, idx)
  }
  return fit && fit.a > 0 ? { ...fit, n: xs.length } : null
}

// Connected regions of one group on a coarse grid.
function components(groups, gw, gh, step) {
  const W = Math.floor(gw / step), H = Math.floor(gh / step)
  const lab = new Array(W * H)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // majority of the step × step cell
      const counts = {}
      let best = null, bc = 0
      for (let yy = 0; yy < step; yy++) for (let xx = 0; xx < step; xx++) {
        const g = groups[(y * step + yy) * gw + x * step + xx]
        if (!g) continue
        const c = (counts[g] = (counts[g] || 0) + 1)
        if (c > bc) { bc = c; best = g }
      }
      lab[y * W + x] = bc * 3 >= step * step ? best : null
    }
  }
  // People, blankets and cushions sit on seats: they are part of the seat they touch.
  const SEATS = new Set(['sofa', 'armchair', 'bed', 'chair'])
  for (let it = 0; it < 12; it++) {
    let changed = 0
    for (let i = 0; i < W * H; i++) {
      if (lab[i] !== 'occupant') continue
      const x = i % W, y = (i - x) / W
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const n = lab[ny * W + nx]
        if (SEATS.has(n)) { lab[i] = n; changed++; break }
      }
    }
    if (!changed) break
  }
  for (let i = 0; i < W * H; i++) if (lab[i] === 'occupant') lab[i] = null
  const seen = new Uint8Array(W * H)
  const comps = []
  for (let i = 0; i < W * H; i++) {
    const g = lab[i]
    if (seen[i] || !g || g === 'floor' || g === 'wall' || g === 'ceiling') continue
    const cells = []
    const stack = [i]
    seen[i] = 1
    while (stack.length) {
      const k = stack.pop()
      cells.push(k)
      const x = k % W, y = (k - x) / W
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const n = ny * W + nx
        if (!seen[n] && lab[n] === g) { seen[n] = 1; stack.push(n) }
      }
    }
    comps.push({ group: g, cells: cells.map((k) => ({ u: ((k % W) + 0.5) / W, v: (Math.floor(k / W) + 0.5) / H })) })
  }
  return { comps, total: W * H }
}

// Without a motion sensor, find the camera tilt that makes the wall you face stand vertical.
// At the wrong tilt the rebuilt wall leans, so its distance changes with height.
function tiltCurve(sample, aspect, base, groupAt) {
  const cells = []
  for (let j = 0; j < 48; j++) for (let i = 0; i < 48; i++) {
    const u = 0.22 + ((i + 0.5) / 48) * 0.56, v = ((j + 0.5) / 48) * 0.9
    if (groupAt(u, v) === 'wall') cells.push([u, v])
  }
  if (cells.length < 60) return null
  const curve = new Map()
  let floorN = 0
  for (let tilt = -40; tilt <= 12; tilt += 1) {
    const cam = camera({ ...base, tilt }, aspect)
    const fit = fitFloor(sample, cam, groupAt)
    if (!fit) continue
    floorN = Math.max(floorN, fit.n)
    let n = 0, sy = 0, sf = 0, syy = 0, syf = 0
    for (const [u, v] of cells) {
      const q = sample(u, v) - fit.b
      if (q <= 1e-6) continue
      const Z = clamp(fit.a / q, ZMIN, ZMAX)
      const p = toShot(cam, u, v, Z)
      const f = -p[2]
      n++; sy += p[1]; sf += f; syy += p[1] * p[1]; syf += p[1] * f
    }
    if (n < 40) continue
    const den = n * syy - sy * sy
    if (Math.abs(den) < 1e-9) continue
    const slope = (n * syf - sy * sf) / den // meters of lean per meter of height
    curve.set(tilt, Math.abs(slope))
  }
  // A view with a long run of floor in front of the wall judges tilt best: weight by floor seen.
  return curve.size ? { curve, weight: floorN * floorN } : null
}

// One tilt for the whole scan: people hold the phone the same way for all four photos, and walls
// seen from close up (little floor in view) judge tilt poorly on their own.
function sharedTilt(inputs) {
  const curves = inputs.filter(Boolean)
  if (!curves.length) return null
  let best = null
  for (let tilt = -40; tilt <= 12; tilt++) {
    let sum = 0, wsum = 0
    for (const c of curves) {
      const v = c.curve.get(tilt)
      if (v == null) continue
      // Floor-rich views (many usable cells) count for more.
      sum += Math.min(v, 1.5) * c.weight
      wsum += c.weight
    }
    if (wsum < 0.6 * curves.reduce((t, c) => t + c.weight, 0)) continue
    const score = sum / wsum
    if (!best || score < best.score) best = { tilt, score }
  }
  return best && best.tilt
}

const groupLookup = (seg) => {
  const groups = groupMap(seg)
  return (u, v) => groups[clamp(Math.floor(v * seg.h), 0, seg.h - 1) * seg.w + clamp(Math.floor(u * seg.w), 0, seg.w - 1)]
}

// Analyze every photo of a scan. raws[i] = { depth, seg, px }.
export function analyzeScan(shots, raws, camHeight, { autoScale = true } = {}) {
  // Lens, tilt and yaw offset from straight lines, when the photos have enough of them.
  const lineCal = raws.some((r) => r && r.lines) ? calibrateLines(raws.map((r) => (r && r.lines) || null), { knownFov: shots.find((s) => s.exifFov)?.exifFov || null }) : null
  if (lineCal) {
    const run = (h) => shots.map((s, i) => {
      const r = raws[i]
      const pose = lineCal.poses[i]
      if (!r) return null
      const fov = lineCal.fov
      const tilt = s.tiltFromSensor ? s.calib.tilt : pose ? pose.pitch : s.calib.tilt
      const a = analyzeShot({ ...s, calib: { ...s.calib, fov, tilt }, tiltFromSensor: true, yawOffset: pose ? pose.yaw : 0 }, r.depth, r.seg, r.px, h)
      if (!a || !a.ok) return a
      const out = { ...a, fov, yawOffset: pose ? pose.yaw : 0, roll: pose ? pose.roll : 0, camHeight: h }
      out.wall = r.big ? measureWall(wallOrtho(s, r, out, h)) : null
      return out
    })
    let res = run(camHeight)
    if (autoScale) {
      // Ordinary things have standard sizes: a desk or worktop is 0.72-0.76 m high. Everything we
      // measure scales with the phone height, so a desk that reads low means the phone was higher.
      const desks = []
      // Only things that really are desks (0.735 m) or kitchen worktops (0.91 m), and only when the
      // readings agree with each other: a sideboard or bar counter is no ruler.
      for (const a of res) if (a && a.wall) for (const d of a.wall.desks) {
        if (d.x1 - d.x0 <= 0.5 || d.kind === 'other') continue
        desks.push({ v: d.y * (d.kind === 'counter' ? 0.735 / 0.91 : 1), w: d.x1 - d.x0 })
      }
      let m = wmedian(desks)
      if (m && desks.length > 1) {
        const off = desks.filter((d) => Math.abs(d.v - m) > 0.08 * m).reduce((t, d) => t + d.w, 0)
        if (off > 0.5 * desks.reduce((t, d) => t + d.w, 0)) m = null
      }
      // A door: the door label covers leaf and frame, whose top is about 2.10 m.
      const doors = []
      for (const a of res) for (const o of (a && a.objects) || []) {
        if (!o.wall || o.kind !== 'door' || o.touchesTop || !o.pts || o.pts.length < 30) continue
        const ys = o.pts.map((p) => p[1]), xs = o.pts.map((p) => p[0])
        const top = pct(ys, 0.96), bot = pct(ys, 0.04), wid = pct(xs, 0.95) - pct(xs, 0.05)
        if (bot < 0.3 && wid > 0.6 && wid < 1.3 && top > 1.4) doors.push({ v: top, w: o.pts.length })
      }
      const md = wmedian(doors)
      // A ceiling actually seen: homes are mostly 2.4-2.7 m, so it is a weak ruler.
      // Readings stuck at the clamp limits are failures, and tall period rooms exist: keep it weak.
      const ceils = res.filter((a) => a && a.ceiling && a.ceilingSeen && a.ceiling > 2.28 && a.ceiling < 3.4).map((a) => ({ v: a.ceiling, w: 1 }))
      const mc = wmedian(ceils)
      // Each cue says how much to scale the room; combine them in log space, weighted by how
      // standard the thing is (sigma, relative). The phone height you gave is a cue too.
      const cues = [{ from: 'phone', k: 1, sigma: 0.1 }]
      if (m) cues.push({ from: 'desk', k: 0.735 / m, sigma: 0.035, ref: 0.735, read: m })
      if (md) cues.push({ from: 'door', k: 2.1 / md, sigma: 0.07, ref: 2.1, read: md })
      if (mc) cues.push({ from: 'ceiling', k: 2.55 / mc, sigma: 0.15, ref: 2.55, read: mc })
      // People hold a phone 1.2-1.8 m up, so a cue implying a height outside that is a misreading
      // (a door seen only in part, a sideboard taken for a desk): it counts for much less.
      for (const c of cues) { const hh = camHeight * c.k; if (hh < 1.15 || hh > 1.85) c.sigma *= 4 }
      // A cue far from the others is probably a misreading: down-weight it.
      const fuse = (cs) => Math.exp(cs.reduce((t, c) => t + Math.log(c.k) / (c.sigma * c.sigma), 0) / cs.reduce((t, c) => t + 1 / (c.sigma * c.sigma), 0))
      let k = fuse(cues)
      for (let it = 0; it < 3; it++) {
        cues.forEach((c) => { c.sigma = c.sigma0 || (c.sigma0 = c.sigma); const z = Math.log(c.k / k) / c.sigma0; c.sigma = c.sigma0 * Math.sqrt(1 + z * z / 4) })
        k = fuse(cues)
      }
      k = clamp(k, 1.15 / camHeight, 1.85 / camHeight)
      const main = cues.slice().sort((a, b) => a.sigma - b.sigma)[0]
      if (Math.abs(k - 1) > 0.02) res = run(+(camHeight * k).toFixed(3))
      const scale = { k: +k.toFixed(3), from: main.from, cues: cues.map((c) => ({ from: c.from, k: +c.k.toFixed(3), read: c.read && +c.read.toFixed(3), ref: c.ref })) }
      res.forEach((a) => { if (a) { a.scaledBy = main.from === 'phone' ? null : main.from; a.scale = scale } })
    }
    return res
  }
  let tilt = null
  if (shots.some((s) => !s.tiltFromSensor)) {
    tilt = sharedTilt(shots.map((s, i) => {
      const r = raws[i]
      if (!r || s.tiltFromSensor) return null
      return tiltCurve(sampler(r.depth), s.w / s.h, { ...s.calib, h: camHeight }, groupLookup(r.seg))
    }))
  }
  return shots.map((s, i) => {
    const r = raws[i]
    if (!r) return null
    const forced = !s.tiltFromSensor && tilt != null ? { ...s, calib: { ...s.calib, tilt }, tiltFromSensor: true } : s
    const result = analyzeShot(forced, r.depth, r.seg, r.px, camHeight)
    return result?.ok ? { ...result, camHeight, fov: forced.calib.fov } : result
  })
}

// shot: { w, h, calib: { h, tilt, fov }, tiltFromSensor }
export function analyzeShot(shot, depth, seg, pixels, camHeight) {
  const aspect = shot.w / shot.h
  const sample = sampler(depth)
  const groups = groupMap(seg)
  const groupAt = (u, v) => groups[clamp(Math.floor(v * seg.h), 0, seg.h - 1) * seg.w + clamp(Math.floor(u * seg.w), 0, seg.w - 1)]
  const colorAt = (u, v) => {
    const x = clamp(Math.floor(u * pixels.w), 0, pixels.w - 1), y = clamp(Math.floor(v * pixels.h), 0, pixels.h - 1)
    const o = (y * pixels.w + x) * 4
    return [pixels.data[o], pixels.data[o + 1], pixels.data[o + 2]]
  }

  const base = { ...shot.calib, h: camHeight }
  let tilt = base.tilt
  if (!shot.tiltFromSensor) {
    tilt = autoTilt(depth, shot, base)
  }
  const cam = camera({ ...base, tilt }, aspect)
  const fit = fitFloor(sample, cam, groupAt)
  if (!fit) return { ok: false, reason: 'not enough floor in view', tilt }
  const depthAt = (u, v) => {
    const q = sample(u, v) - fit.b
    return clamp(q > 1e-6 ? fit.a / q : ZMAX, ZMIN, ZMAX)
  }

  // The camera rarely faces its wall squarely: turn points into the wall-aligned frame.
  const yo = rad(shot.yawOffset || 0)
  const yc = Math.cos(yo), ys = Math.sin(yo)
  const align = (p) => [p[0] * yc + p[2] * ys, p[1], -p[0] * ys + p[2] * yc]

  // Grid of 3D points with group and color.
  const GX = 96, GY = 72
  const pts = []
  for (let j = 0; j < GY; j++) {
    for (let i = 0; i < GX; i++) {
      const u = (i + 0.5) / GX, v = (j + 0.5) / GY
      const g = groupAt(u, v)
      const Z = g === 'floor' || g === 'rug' ? floorZ(cam, u, v) || depthAt(u, v) : depthAt(u, v)
      const p = align(toShot(cam, u, v, Z))
      pts.push({ u, v, g, x: p[0], y: p[1], z: p[2], f: -p[2] })
    }
  }

  const wallPts = pts.filter((p) => p.g === 'wall' && p.y > 0.25 && p.y < 2.4)
  const sidePts = pts.filter((p) => (p.g === 'wall' || p.g === 'window' || p.g === 'door') && p.y > 0.25 && p.y < 2.4)
  const floorPts = pts.filter((p) => p.g === 'floor' || p.g === 'rug')
  const floorFar = floorPts.length > 20 ? pct(floorPts.map((p) => p.f), 0.97) : 0

  // Where the floor meets a wall, the distance is pure geometry (phone height and tilt), no depth
  // model involved. Walk each column up from the bottom; the last floor cell under a wall cell is the
  // skirting line. Through an open door the floor runs on to a farther wall, so take a median.
  const contact = []
  for (let i = 0; i < GX; i++) {
    for (let j = GY - 1; j > 0; j--) {
      const p = pts[j * GX + i]
      if (p.g !== 'floor' && p.g !== 'rug') continue
      const up = [pts[(j - 1) * GX + i], j > 1 ? pts[(j - 2) * GX + i] : null]
      if (up.some((q) => q && (q.g === 'wall' || q.g === 'door' || q.g === 'window'))) { contact.push(p); break }
      if (up[0].g !== 'floor' && up[0].g !== 'rug') break
    }
  }
  const midContact = contact.filter((p) => p.u > 0.2 && p.u < 0.8 && p.f > 0.6)

  // Facing wall: the skirting line in the middle columns; else the wall's depth there. Fall back to
  // window/curtain/door surfaces, then the floor's far edge.
  const mid = wallPts.filter((p) => p.u > 0.25 && p.u < 0.75)
  let front = null, frontConf = 0
  if (midContact.length >= 8) {
    // The nearest solid run of skirting, not a doorway's far floor: the 35th percentile.
    front = pct(midContact.map((p) => p.f), 0.35); frontConf = 1.5
  } else if (mid.length >= 12) { front = pct(mid.map((p) => p.f), 0.5); frontConf = 1 }
  else {
    const flat = pts.filter((p) => ['window', 'curtain', 'door', 'art'].includes(p.g) && p.u > 0.2 && p.u < 0.8)
    if (flat.length >= 12) { front = pct(flat.map((p) => p.f), 0.35); frontConf = 0.6 }
  }
  // The floor's far edge only pushes the wall back when the skirting wasn't seen (it runs through doors).
  if (floorFar && frontConf < 1.5) front = front ? Math.max(front, Math.min(floorFar, front * 1.25)) : floorFar + 0.15
  if (front) front = clamp(front, 0.8, 10)

  // Side walls seen at the image edges, nearer than the facing wall.
  const side = (left) => {
    // Skirting line at the image edge, nearer than the facing wall.
    const sc = contact.filter((p) => (left ? p.u < 0.2 : p.u > 0.8) && (!front || p.f < front * 0.85) && (left ? p.x < -0.3 : p.x > 0.3))
    if (sc.length >= 5) {
      const xs = sc.map((p) => Math.abs(p.x))
      if (pct(xs, 0.75) - pct(xs, 0.25) < 0.2 * pct(xs, 0.5)) return clamp(pct(xs, 0.5), 0.4, 8)
    }
    const s = sidePts.filter((p) => (left ? p.u < 0.22 : p.u > 0.78) && (!front || p.f < front * 0.85) && (left ? p.x < -0.3 : p.x > 0.3))
    if (s.length < 25) return null
    const xs = s.map((p) => Math.abs(p.x))
    const med = pct(xs, 0.5)
    // A real side wall is a plane: its points share one lateral distance.
    if (pct(xs, 0.75) - pct(xs, 0.25) > 0.25 * med) return null
    return clamp(med, 0.4, 8)
  }
  const left = side(true), right = side(false)

  // Ceiling height. The segmenter often calls a plain ceiling "wall", so use geometry too: above the
  // facing wall's top edge, rays hit the ceiling nearer than the wall, at one constant height.
  let ceiling = null, ceilingMin = null, ceilingSeen = false
  const upper = pts.filter((p) => (p.g === 'ceiling' || p.g === 'wall') && p.y > 1.9 && p.f < 9)
  const ceilPts = upper.filter((p) => p.g === 'ceiling' || (front && p.f < front * 0.85 && p.u > 0.2 && p.u < 0.8))
  const wallYs = pts.filter((p) => p.g === 'wall' && p.f < 9).map((p) => p.y)
  if (wallYs.length > 20) ceilingMin = pct(wallYs, 0.98)
  if (ceilPts.length >= 8) {
    const c = pct(ceilPts.map((p) => p.y), 0.5)
    // Wall seen higher than this "ceiling" means these were wall pixels: the ceiling isn't in view.
    const labelled = ceilPts.filter((p) => p.g === 'ceiling').length >= 8
    if (labelled || !ceilingMin || c > ceilingMin - 0.05) { ceiling = clamp(c, 2.2, 3.6); ceilingSeen = labelled }
  }

  // A rug the segmenter calls floor: a large, compact patch of floor much lighter or darker than
  // the rest. Split floor points by brightness and keep the minority patch if it is big and solid.
  const lum = (p) => { const c = colorAt(p.u, p.v); return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] }
  const extraObjects = []
  if (floorPts.length > 120 && !floorPts.some((p) => p.g === 'rug')) {
    const L = floorPts.map(lum)
    const lo = pct(L, 0.15), hi = pct(L, 0.85)
    if (hi - lo > 45) {
      let best = null
      for (let cut = lo + 15; cut <= hi - 10; cut += 8) for (const light of [true]) {
        const sel = [], rest = []
        floorPts.forEach((p, i) => ((light ? L[i] > cut : L[i] < cut) ? sel : rest).push(i))
        if (sel.length < floorPts.length * 0.12 || rest.length < floorPts.length * 0.06) continue
        const mean = (ix) => ix.reduce((t, i) => t + L[i], 0) / ix.length
        if (Math.abs(mean(sel) - mean(rest)) < 55) continue
        const P = sel.map((i) => floorPts[i])
        const xs = P.map((p) => p.x), fs = P.map((p) => p.f)
        const x0 = pct(xs, 0.06), x1 = pct(xs, 0.94), f0 = pct(fs, 0.06), f1 = pct(fs, 0.94)
        const inBox = floorPts.filter((p) => p.x > x0 && p.x < x1 && p.f > f0 && p.f < f1)
        const selSet = new Set(P)
        const fill = inBox.filter((p) => selSet.has(p)).length / Math.max(1, inBox.length)
        const aspect = Math.max(x1 - x0, f1 - f0) / Math.min(x1 - x0, f1 - f0)
        const patchL = P.reduce((t, p) => t + lum(p), 0) / P.length
        if (fill < 0.65 || x1 - x0 < 0.9 || f1 - f0 < 0.9 || aspect > 2.6 || patchL < 105) continue
        const score = fill * Math.sqrt(P.length)
        if (!best || score > best.score) best = { fill, score, x0, x1, f0, f1, P }
      }
      if (best) {
        const { x0, x1, f0, f1, P } = best
        extraObjects.push({ kind: 'rug', wall: false, x: (x0 + x1) / 2, z: -(f0 + f1) / 2, w: clamp(x1 - x0, 0.9, 4.5), d: clamp(f1 - f0, 0.9, 4.5), h: 0.01, color: avgColor(P.map((p) => colorAt(p.u, p.v))), share: (P.length / pts.length) * best.fill, partial: false })
      }
    }
  }

  // Colors.
  const colorOf = (sel) => avgColor(pts.filter(sel).map((p) => colorAt(p.u, p.v)))
  const wallColor = colorOf((p) => p.g === 'wall')
  const floorColor = colorOf((p) => p.g === 'floor')

  // Objects.
  const { comps, total } = components(groups, seg.w, seg.h, 2)
  const objects = []
  for (const c of comps) {
    const kind = c.group
    // Small things (lamps, plants, poufs, pictures, mirrors) don't change what fits: skip them.
    if (SMALL_KINDS.has(kind)) continue
    const share = c.cells.length / total
    if (share < (kind === 'window' ? 0.01 : 0.004)) continue
    const p3 = c.cells.map(({ u, v }) => {
      const Z = kind === 'rug' ? floorZ(cam, u, v) || depthAt(u, v) : depthAt(u, v)
      const p = align(toShot(cam, u, v, Z))
      return { x: p[0], y: p[1], z: p[2], u, v }
    })
    const color = avgColor(c.cells.map(({ u, v }) => colorAt(u, v)))
    const touchesTop = c.cells.some((q) => q.v < 0.03)
    const touchesBottom = c.cells.some((q) => q.v > 0.97)
    if (WALL_KINDS.has(kind)) {
      // Keep a thinned set of points; they are assigned to a wall plane after fusion.
      const keep = p3.filter((_, i) => i % Math.max(1, Math.floor(p3.length / 80)) === 0)
      objects.push({ kind, wall: true, pts: keep.map((p) => [p.x, p.y, p.z]), color, share, touchesTop })
      continue
    }
    let prior = PRIOR[kind]
    if (!prior) continue
    const xs = p3.map((p) => p.x), ys = p3.map((p) => p.y), fs = p3.map((p) => -p.z)
    const x0 = pct(xs, 0.05), x1 = pct(xs, 0.95)
    // A "chair" wider than any dining chair is a lounge chair.
    let okind = kind
    if (kind === 'chair' && x1 - x0 > 0.68) { okind = 'armchair'; prior = PRIOR.armchair }
    let w = clamp(x1 - x0, prior.w[0], prior.w[1])
    const rawH = pct(ys, 0.96)
    if (kind === 'table' && rawH < 0.55) { objects.push({ kind: 'coffee', wall: false, x: (x0 + x1) / 2, z: -(pct(fs, 0.12) + PRIOR.coffee.d / 2), w: clamp(x1 - x0, PRIOR.coffee.w[0], PRIOR.coffee.w[1]), d: PRIOR.coffee.d, h: clamp(rawH, 0.3, 0.5), color, share, partial: touchesBottom }); continue }
    let h = kind === 'rug' ? 0.01 : clamp(rawH, prior.h[0], prior.h[1])
    let d, fc
    if (kind === 'rug') {
      const f0 = pct(fs, 0.05), f1 = pct(fs, 0.95)
      d = clamp(f1 - f0, 0.6, 4)
      fc = (f0 + f1) / 2
    } else {
      d = prior.d
      // A long bed seen end-on: depth is its length, width what we saw.
      const near = pct(fs, 0.12)
      fc = near + d / 2
    }
    objects.push({ kind: okind, wall: false, x: (x0 + x1) / 2, z: -fc, w, d, h, color, share, partial: touchesBottom, near: pct(fs, 0.12) })
  }

  return {
    ok: true, tilt, front, frontConf, left, right, ceiling, ceilingMin, ceilingSeen, wallColor, floorColor,
    floorN: floorPts.length, objects: [...objects, ...extraObjects],
  }
}

// ---------- fusion ----------
const rad = (d) => (d * Math.PI) / 180
// Shot frame to room frame for a camera yawed by `yaw` degrees (three.js rotation.y).
function rot(x, z, yaw) {
  const c = Math.cos(rad(yaw)), s = Math.sin(rad(yaw))
  return [x * c + z * s, -x * s + z * c]
}
// Which room wall a yaw faces. Turning right is negative yaw.
const WALL_BY_FACING = ['front', 'left', 'back', 'right'] // yaw 0, 90, 180, 270
function facingWall(yaw, offset = 0) {
  const k = (((Math.round(yaw / 90) + offset) % 4) + 4) % 4
  return WALL_BY_FACING[k]
}

function wmedian(list) {
  if (!list.length) return null
  const s = [...list].sort((a, b) => a.v - b.v)
  const tot = s.reduce((t, e) => t + e.w, 0)
  let acc = 0
  for (const e of s) { acc += e.w; if (acc >= tot / 2) return e.v }
  return s[s.length - 1].v
}

export function snapYaw(yaw) {
  return Math.round(yaw / 90) * 90
}

// Least squares for the room box and where each photo was taken. People drift between photos,
// so each camera gets its own position; photo 1's is the origin. Every wall distance a photo
// measured is one equation: wall coordinate = camera coordinate ± distance.
const WALL_AXIS = { left: [0, -1], right: [1, 1], front: [2, -1], back: [3, 1] } // index into x0 x1 z0 z1, sign
function solveBox(obs, n, plan) {
  // unknowns: x0 x1 z0 z1, then cx, cz per shot 1..n-1
  const U = 4 + 2 * (n - 1)
  const cam = (shot, axis) => (shot === 0 ? null : 4 + 2 * (shot - 1) + (axis === 'x' ? 0 : 1))
  const seen = [false, false, false, false]
  for (const o of obs) seen[WALL_AXIS[o.wall][0]] = true
  const rows = obs.map((o) => {
    const [k, sign] = WALL_AXIS[o.wall]
    const c = cam(o.shot, k < 2 ? 'x' : 'z')
    const coef = [[k, 1]]
    if (c != null) coef.push([c, -1])
    const sigma = 0.06 + 0.06 * o.d
    return { coef, rhs: sign * o.d, w: o.w / (sigma * sigma) }
  })
  const solve = (scale) => {
    const A = Array.from({ length: U }, () => new Float64Array(U))
    const B = new Float64Array(U)
    const add = (coef, rhs, w) => {
      for (const [i, a] of coef) {
        B[i] += w * a * rhs
        for (const [j, b] of coef) A[i][j] += w * a * b
      }
    }
    if (plan) {
      // Keep the two published wall-to-wall distances while fitting camera positions to the photos.
      add([[0, -1], [1, 1]], plan.width, 1e7)
      add([[2, -1], [3, 1]], plan.depth, 1e7)
    }
    rows.forEach((r, i) => add(r.coef, r.rhs, r.w * scale[i]))
    // Cameras stay near each other unless the walls insist (people take a step, not five).
    for (let i = 4; i < U; i++) add([[i, 1]], 0, 1 / (0.35 * 0.35))
    // Walls nobody measured: a weak guess 1.2 m out.
    ;[-1.2, 1.2, -1.2, 1.2].forEach((v, k) => add([[k, 1]], v, seen[k] ? 1e-4 : 1))
    for (let i = 0; i < U; i++) {
      let p = i
      for (let r = i + 1; r < U; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r
      ;[A[i], A[p]] = [A[p], A[i]]
      ;[B[i], B[p]] = [B[p], B[i]]
      for (let r = i + 1; r < U; r++) {
        const f = A[r][i] / A[i][i]
        if (!f) continue
        for (let c = i; c < U; c++) A[r][c] -= f * A[i][c]
        B[r] -= f * B[i]
      }
    }
    const X = new Float64Array(U)
    for (let i = U - 1; i >= 0; i--) {
      let t = B[i]
      for (let c = i + 1; c < U; c++) t -= A[i][c] * X[c]
      X[i] = t / A[i][i]
    }
    return X
  }
  // Robust: a reading that disagrees with the rest (a doorway, a mirror, furniture against the wall)
  // is discounted rather than dragging a camera across the room.
  let scale = rows.map(() => 1), X = solve(scale)
  for (let it = 0; it < 4; it++) {
    scale = rows.map((r) => {
      const res = r.coef.reduce((t, [i, a]) => t + a * X[i], 0) - r.rhs
      return 1 / (1 + (res / 0.3) ** 2)
    })
    X = solve(scale)
  }
  const cams = [[0, 0]]
  for (let i = 1; i < n; i++) cams.push([X[4 + 2 * (i - 1)], X[5 + 2 * (i - 1)]])
  return { x0: X[0], x1: X[1], z0: X[2], z1: X[3], cams, seen }
}

export function fuseRoom(shots, analyses, floorPlan = null) {
  const obs = []
  const ceilings = [], ceilingMins = []
  const wallColors = [], floorColors = []
  shots.forEach((s, i) => {
    const a = analyses[i]
    if (!a || !a.ok) return
    const yaw = snapYaw(s.yaw)
    if (a.front) obs.push({ shot: i, wall: facingWall(yaw), d: a.front, w: 1 + a.frontConf })
    if (a.left) obs.push({ shot: i, wall: facingWall(yaw, 1), d: a.left, w: 0.8 })
    if (a.right) obs.push({ shot: i, wall: facingWall(yaw, -1), d: a.right, w: 0.8 })
    if (a.ceiling) ceilings.push({ v: a.ceiling, w: 1 })
    if (a.ceilingMin) ceilingMins.push(a.ceilingMin)
    if (a.wallColor) wallColors.push(a.wallColor)
    if (a.floorColor) floorColors.push(a.floorColor)
  })
  let box = solveBox(obs, shots.length)
  if (floorPlan?.width && floorPlan?.depth) {
    // Listings seldom identify which numbered photo faces the long wall. Retain the orientation
    // whose aspect ratio best matches the unconstrained photo fit.
    const ratio = Math.max(1, box.x1 - box.x0) / Math.max(1, box.z1 - box.z0)
    const direct = Math.abs(Math.log(ratio * floorPlan.depth / floorPlan.width))
    const turned = Math.abs(Math.log(ratio * floorPlan.width / floorPlan.depth))
    const dims = turned < direct ? { width: floorPlan.depth, depth: floorPlan.width } : floorPlan
    box = solveBox(obs, shots.length, dims)
    const cx = (box.x1 + box.x0) / 2, cz = (box.z1 + box.z0) / 2
    Object.assign(box, { x0: cx - dims.width / 2, x1: cx + dims.width / 2, z0: cz - dims.depth / 2, z1: cz + dims.depth / 2 })
  }
  const assumed = {}
  ;['left', 'right', 'front', 'back'].forEach((k) => { if (!box.seen[WALL_AXIS[k][0]]) assumed[k] = true })
  const room = {
    x0: Math.min(box.x0, box.x1 - 1), x1: box.x1, z0: Math.min(box.z0, box.z1 - 1), z1: box.z1,
    // No photo saw the ceiling: it is at least as high as the highest wall seen, and most rooms are 2.5 m or more.
    height: ceilings.length
      ? Math.max(wmedian(ceilings), ceilingMins.length ? pct(ceilingMins, 0.75) : 0)
      : Math.max(2.5, ceilingMins.length ? pct(ceilingMins, 0.75) + 0.05 : 2.6),
    assumed: { ...assumed, ...(ceilings.length ? {} : { height: true }) },
    wallColor: tone(blendHex(wallColors) || '#EDEAE4', 0.86, 0.94, 0.16),
    floorColor: tone(blendHex(floorColors) || '#C8B79E', 0.5, 0.78, 0.4),
    cameras: box.cams.map(([x, z], i) => ({ x, z, yaw: snapYaw(shots[i].yaw) + ((analyses[i] && analyses[i].yawOffset) || 0) })),
  }
  if (floorPlan) {
    room.floorPlan = floorPlan
    room.provenance = floorPlan.kind === 'unscaled' ? 'photo' : floorPlan.kind
  }
  room.width = room.x1 - room.x0
  room.depth = room.z1 - room.z0
  room.floorWood = isWoodish(room.floorColor)

  // Objects into the room frame.
  const floorObjs = [], wallObjs = []
  shots.forEach((s, i) => {
    const a = analyses[i]
    if (!a || !a.ok) return
    // Points are already square to the walls; turn to the room and move to where the photo was taken.
    const yaw = snapYaw(s.yaw)
    const [cx, cz] = box.cams[i]
    for (const o of a.objects) {
      if (o.wall) {
        const pts = o.pts.map(([x, y, z]) => { const [X, Z] = rot(x, z, yaw); return [X + cx, y, Z + cz] })
        wallObjs.push({ ...o, pts, shot: i })
      } else {
        const [X, Z] = rot(o.x, o.z, yaw)
        floorObjs.push({ ...o, x: X + cx, z: Z + cz, rot: rad(yaw), shot: i, cam: [cx, cz] })
      }
    }
  })

  // Walls measured on their orthophotos: shelving systems, glazing, screens.
  const measured = wallSystems(shots, analyses, box, room)
  room.wallSystems = measured.systems
  const fromOrtho = new Set(measured.items.map((it) => it.wall + ':' + (it.kind === 'glazing' ? 'window' : it.kind)))
  const generic = wallObjs.map((o) => onWall(o, room)).filter(Boolean).filter((it) => {
    // The orthophoto's reading of a wall wins over the rough one for the same kind of thing.
    if (fromOrtho.has(it.wall + ':' + it.kind)) return false
    if ((it.kind === 'door' || it.kind === 'window') && fromOrtho.has(it.wall + ':window')) return false
    return true
  })
  room.wallItems = removeCornerEchoes(mergeWall([...measured.items, ...generic]), room)
  let items = mergeFloor(floorObjs.map((o) => settle(o, room)), room, room.wallItems)
  // Shelves, desks and cabinets against a wall with a measured shelving system are that system.
  items = items.filter((o) => {
    if (!['shelf', 'desk', 'storage', 'table', 'counter'].includes(o.kind)) return true
    const r = footRect(o)
    return !room.wallSystems.some((sy) => {
      const gap = { front: r.z0 - room.z0, back: room.z1 - r.z1, left: r.x0 - room.x0, right: room.x1 - r.x1 }[sy.wall]
      if (gap > 0.9) return false
      const [a0, a1] = sy.wall === 'front' || sy.wall === 'back' ? [r.x0, r.x1] : [r.z0, r.z1]
      return sy.extent && Math.min(a1, sy.extent[1]) - Math.max(a0, sy.extent[0]) > 0.3 * (a1 - a0)
    })
  })
  room.items = items
  return room
}

function blendHex(list) {
  if (!list.length) return null
  const rgb = list.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))
  return avgColor(rgb)
}
function isWoodish(h) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  return r > g && g > b && r - b > 30
}

// Push a floor object against a nearby wall, face it into the room, keep it inside.
function settle(o, room) {
  const out = { ...o }
  if (o.kind !== 'rug') {
    // Footprint in the room frame for the shot's facing direction.
    const facingX = Math.abs(Math.sin(o.rot)) > 0.5
    let fw = facingX ? o.d : o.w, fd = facingX ? o.w : o.d
    const gaps = [
      { wall: 'front', gap: o.z - fd / 2 - room.z0 },
      { wall: 'back', gap: room.z1 - (o.z + fd / 2) },
      { wall: 'left', gap: o.x - fw / 2 - room.x0 },
      { wall: 'right', gap: room.x1 - (o.x + fw / 2) },
    ].sort((a, b) => a.gap - b.gap)
    const near = gaps[0]
    if (near.gap < 0.45) {
      // Back to that wall: the object's depth runs away from it.
      // Width runs along the wall, depth away from it (a bed's headboard goes to the wall).
      const along = near.wall === 'front' || near.wall === 'back'
      fw = along ? o.w : o.d
      fd = along ? o.d : o.w
      out.rot = { front: 0, back: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[near.wall]
      if (near.wall === 'front') out.z = room.z0 + fd / 2 + 0.02
      if (near.wall === 'back') out.z = room.z1 - fd / 2 - 0.02
      if (near.wall === 'left') out.x = room.x0 + fw / 2 + 0.02
      if (near.wall === 'right') out.x = room.x1 - fw / 2 - 0.02
    } else {
      // Free-standing: face the middle of the room (+Z is an object's front).
      out.rot = Math.atan2((room.x0 + room.x1) / 2 - o.x, (room.z0 + room.z1) / 2 - o.z)
      out.rot = Math.round(out.rot / (Math.PI / 2)) * (Math.PI / 2)
    }
    const fx = Math.abs(Math.sin(out.rot)) > 0.5 ? o.d : o.w
    const fz = Math.abs(Math.sin(out.rot)) > 0.5 ? o.w : o.d
    out.x = clamp(out.x, room.x0 + fx / 2 + 0.02, room.x1 - fx / 2 - 0.02)
    out.z = clamp(out.z, room.z0 + fz / 2 + 0.02, room.z1 - fz / 2 - 0.02)
  } else {
    out.rot = Math.round(o.rot / (Math.PI / 2)) * (Math.PI / 2)
  }
  out.color = tone(mix(o.color || '#BDB6AA', PLASTER, 0.15), o.kind === 'rug' ? 0.45 : 0.4, 0.86, 0.5)
  return out
}

function footRect(o) {
  const sx = Math.abs(Math.sin(o.rot)) > 0.5
  const w = sx ? o.d : o.w, d = sx ? o.w : o.d
  return { x0: o.x - w / 2, x1: o.x + w / 2, z0: o.z - d / 2, z1: o.z + d / 2, a: w * d }
}
function iou(a, b) {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
  const iz = Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0))
  const i = ix * iz
  return i / (a.a + b.a - i || 1)
}
const FAMILY = { armchair: 'seat', chair: 'seat', sofa: 'sofa', bed: 'sofa', table: 'table', desk: 'table', coffee: 'coffee', counter: 'storage', storage: 'storage', shelf: 'storage' }

function mergeFloor(objs, room, wallItems) {
  // Bigger evidence first, so the clearest view of each object wins.
  // A piece cut off by the bottom of the photo, right in front of the camera, is measured badly:
  // a whole view of it from another photo wins.
  const weight = (o) => o.share * (o.partial ? 0.25 : 1)
  const sorted = [...objs].sort((a, b) => weight(b) - weight(a))
  const out = []
  for (const o of sorted) {
    const r = footRect(o)
    const fam = FAMILY[o.kind] || o.kind
    // Same kind of thing overlapping or nearly touching: one object seen twice, or seen in pieces.
    const dup = out.find((k) => {
      if ((FAMILY[k.kind] || k.kind) !== fam) return false
      const a = footRect(k)
      const gx = Math.max(a.x0, r.x0) - Math.min(a.x1, r.x1)
      const gz = Math.max(a.z0, r.z0) - Math.min(a.z1, r.z1)
      // Long pieces against the same wall merge across a wider gap (a media unit seen in parts).
      const lim = (fam === 'storage' || fam === 'table') && Math.abs(k.rot - o.rot) < 0.1 ? 0.45 : 0.25
      return gx < lim && gz < lim
    })
    if (dup) {
      if (fam === 'storage' || fam === 'table' || fam === 'sofa') {
        // Pieces of one long thing: take the union along the wall it stands on.
        const a = footRect(dup)
        const u = { x0: Math.min(a.x0, r.x0), x1: Math.max(a.x1, r.x1), z0: Math.min(a.z0, r.z0), z1: Math.max(a.z1, r.z1) }
        const sx = Math.abs(Math.sin(dup.rot)) > 0.5
        const along = sx ? u.z1 - u.z0 : u.x1 - u.x0
        const prior = PRIOR[dup.kind]
        dup.w = Math.min(prior ? prior.w[1] : 3, along)
        if (sx) dup.z = (u.z0 + u.z1) / 2
        else dup.x = (u.x0 + u.x1) / 2
        dup.h = Math.max(dup.h, o.h)
      }
      continue
    }
    // Two different things on the same spot: keep the bigger one, unless one is a rug.
    const inside = (a, b) => {
      const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)), iz = Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0))
      return (ix * iz) / Math.min(a.a, b.a)
    }
    const clash = o.kind !== 'rug' && out.find((k) => k.kind !== 'rug' && (iou(footRect(k), r) > 0.5 || inside(footRect(k), r) > 0.55))
    if (clash) {
      // A clearly bigger piece seen with more of the photo wins over a small one inside it
      // (a whole armchair from one photo must not erase the bed another photo is full of).
      const kr = footRect(clash)
      if (r.a > kr.a * 1.8 && o.share > clash.share) out.splice(out.indexOf(clash), 1, { ...o })
      continue
    }
    out.push({ ...o })
  }
  // Nothing stands in a doorway: drop pieces against a wall right in front of a door.
  const blocked = (o) => wallItems.some((d) => {
    // A bed or sofa against a "door" means the door is a misread wardrobe or panel: keep the piece.
    if (d.kind !== 'door' || o.kind === 'bed' || o.kind === 'sofa' || d.u1 - d.u0 > 1.3) return false
    const r = footRect(o)
    const near = { front: r.z0 - room.z0, back: room.z1 - r.z1, left: r.x0 - room.x0, right: room.x1 - r.x1 }[d.wall]
    if (near > 0.5) return false
    const [a0, a1] = d.wall === 'front' || d.wall === 'back' ? [r.x0, r.x1] : [r.z0, r.z1]
    return Math.min(a1, d.u1) - Math.max(a0, d.u0) > 0.4 * (a1 - a0)
  })
  return out.filter((o) => !blocked(o)).map((o, i) => ({ id: `ex-${i}`, kind: o.kind, x: o.x, z: o.z, w: o.w, d: o.d, h: o.h, rot: o.rot, color: o.color }))
}

// Assign a wall item to the nearest wall plane and measure it there.
function onWall(o, room) {
  const mx = pct(o.pts.map((p) => p[0]), 0.5), mz = pct(o.pts.map((p) => p[2]), 0.5)
  const d = [
    { wall: 'front', d: Math.abs(mz - room.z0) },
    { wall: 'back', d: Math.abs(room.z1 - mz) },
    { wall: 'left', d: Math.abs(mx - room.x0) },
    { wall: 'right', d: Math.abs(room.x1 - mx) },
  ].sort((a, b) => a.d - b.d)
  const wall = d[0].wall
  const along = wall === 'front' || wall === 'back' ? (p) => p[0] : (p) => p[2]
  const lo = wall === 'front' || wall === 'back' ? room.x0 : room.z0
  const hi = wall === 'front' || wall === 'back' ? room.x1 : room.z1
  let u0 = clamp(pct(o.pts.map(along), 0.04), lo, hi), u1 = clamp(pct(o.pts.map(along), 0.96), lo, hi)
  let v0 = clamp(pct(o.pts.map((p) => p[1]), 0.04), 0, room.height), v1 = clamp(pct(o.pts.map((p) => p[1]), 0.96), 0, room.height)
  if (o.touchesTop && o.kind === 'window') v1 = Math.max(v1, room.height - 0.25)
  const k = o.kind
  if (k === 'door') { v0 = 0; v1 = clamp(Math.max(v1, 1.95), 1.95, Math.min(2.4, room.height - 0.05)); const c = (u0 + u1) / 2, w = clamp(u1 - u0, 0.7, 1.8); u0 = c - w / 2; u1 = c + w / 2 }
  if (k === 'window') { v1 = Math.min(v1, room.height - 0.08); v0 = Math.max(v0, 0.05); if (u1 - u0 < 0.35 || v1 - v0 < 0.4) return null }
  if (k === 'curtain') { v1 = Math.min(room.height - 0.05, Math.max(v1, v0 + 1.2)) }
  if (k === 'radiator') { v0 = Math.max(0.08, v0); v1 = clamp(v1, v0 + 0.3, 1.0) }
  if (k === 'art' || k === 'mirror' || k === 'tv') { if (u1 - u0 < 0.15 || v1 - v0 < 0.15) return null }
  return { kind: k, wall, u0, u1, v0, v1, color: tone(o.color || '#CFCAC0', 0.4, 0.88, 0.45), share: o.share }
}

// A full-height window seen at the edge of a neighbouring shot may create
// a second, narrow opening. Preserve doors, divided returns and matching heights.
export function removeCornerEchoes(items, room) {
  const alongX = wall => wall === 'front' || wall === 'back'
  const end = { front: room.z0, back: room.z1, left: room.x0, right: room.x1 }
  const touches = (a, b) => Math.min(Math.abs(a.u0-end[b.wall]),Math.abs(a.u1-end[b.wall])) < .1
  return items.filter(a => {
    if (a.kind !== 'glazing' || a.door || a.mullions?.length || a.u1-a.u0 > .65) return true
    return !items.some(b => b.kind === 'glazing' && alongX(a.wall) !== alongX(b.wall)
      && touches(a,b) && touches(b,a) && b.u1-b.u0 > 2 && b.v1-a.v1 > .45
      && Math.abs(a.v0-b.v0) < .3 && b.mullions?.length >= 3)
  })
}

function mergeWall(items) {
  const sorted = [...items].sort((a, b) => b.share - a.share)
  const out = []
  for (const it of sorted) {
    const same = out.find((k) => k.kind === it.kind && k.wall === it.wall && Math.min(k.u1, it.u1) - Math.max(k.u0, it.u0) > 0.3 * Math.min(k.u1 - k.u0, it.u1 - it.u0))
    if (same) {
      // Windows and doors seen twice: take the union, they are the same opening.
      if (it.kind === 'window' || it.kind === 'curtain') {
        same.u0 = Math.min(same.u0, it.u0); same.u1 = Math.max(same.u1, it.u1)
        same.v0 = Math.min(same.v0, it.v0); same.v1 = Math.max(same.v1, it.v1)
      }
      continue
    }
    out.push({ ...it })
  }
  // A door can't overlap a window on the same wall: keep the bigger.
  return out.filter((a) => !out.some((b) => b !== a && b.wall === a.wall && ((a.kind === 'art' && (b.kind === 'window' || b.kind === 'door' || b.kind === 'glazing')) || (a.kind === 'window' && b.kind === 'door' && b.share > a.share)) && Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) > 0.5 * (a.u1 - a.u0)))
    .map((it, i) => ({ id: `wi-${i}`, ...it }))
}

// Bounds used to keep new furniture inside the room.
// The same room, k times bigger: every length the scan measured scales with the phone height.
export function scaleRoom(room, k) {
  const m = (v) => (v == null ? v : v * k)
  const out = {
    ...room,
    x0: m(room.x0), x1: m(room.x1), z0: m(room.z0), z1: m(room.z1), height: m(room.height),
    width: m(room.width), depth: m(room.depth),
    items: room.items.map((o) => ({ ...o, x: m(o.x), z: m(o.z), w: m(o.w), d: m(o.d), h: m(o.h) })),
    wallItems: room.wallItems.map((i) => ({ ...i, u0: m(i.u0), u1: m(i.u1), v0: m(i.v0), v1: m(i.v1),
      mullions: i.mullions && i.mullions.map(m), transoms: i.transoms && i.transoms.map(m), door: i.door && i.door.map(m) })),
    cameras: room.cameras && room.cameras.map((c) => ({ ...c, x: m(c.x), z: m(c.z) })),
    wallSystems: room.wallSystems && room.wallSystems.map((sy) => ({
      ...sy,
      shelves: sy.shelves.map((b) => ({ ...b, u0: m(b.u0), u1: m(b.u1), y: m(b.y) })),
      rails: sy.rails.map((r) => ({ ...r, u: m(r.u), y0: m(r.y0), y1: m(r.y1) })),
      desks: sy.desks.map((d) => ({ ...d, u0: m(d.u0), u1: m(d.u1), y: m(d.y) })),
      drawers: sy.drawers.map((d) => ({ ...d, u0: m(d.u0), u1: m(d.u1), y0: m(d.y0), y1: m(d.y1) })),
      books: sy.books.map((b) => ({ ...b, u0: m(b.u0), u1: m(b.u1), y: m(b.y), h: m(b.h) })),
      extent: sy.extent && sy.extent.map(m),
    })),
  }
  if (room.cleared) out.cleared = scaleRoom(room.cleared, k)
  return out
}

export function roomBounds(room) {
  return room ? { minX: room.x0, maxX: room.x1, minZ: room.z0, maxZ: room.z1, box: true } : null
}

// ---------- lens and tilt from the room itself ----------
// Without EXIF, the field of view is unknown, and a wrong one shears the rebuilt room. A box room
// gives two checks that hold for the right lens only: walls stand vertical, and the wall you face
// meets the side walls at a right angle. Score a candidate (fov, tilt) on one photo.
function robustLine(xs, ys) {
  // y = a x + b, refit on the best 70% twice.
  let idx = xs.map((_, i) => i)
  let fit = fitLine(xs, ys, idx)
  for (let it = 0; it < 2 && fit; it++) {
    const r = idx.map((i) => ({ i, r: Math.abs(ys[i] - (fit.a * xs[i] + fit.b)) })).sort((p, q) => p.r - q.r)
    idx = r.slice(0, Math.max(10, Math.floor(r.length * 0.7))).map((p) => p.i)
    fit = fitLine(xs, ys, idx)
  }
  return fit
}

function wallCells(groupAt) {
  const cells = []
  for (let j = 0; j < 40; j++) for (let i = 0; i < 64; i++) {
    const u = (i + 0.5) / 64, v = ((j + 0.5) / 40) * 0.92
    if (groupAt(u, v) === 'wall') cells.push([u, v])
  }
  return cells
}

export function boxScore(sample, groupAt, cells, aspect, fov, tilt, h) {
  const cam = camera({ fov, tilt, h }, aspect)
  const fit = fitFloor(sample, cam, groupAt)
  if (!fit) return null
  const mid = { y: [], f: [], x: [] }, L = { x: [], f: [] }, R = { x: [], f: [] }
  for (const [u, v] of cells) {
    const q = sample(u, v) - fit.b
    if (q <= 1e-6) continue
    const Z = clamp(fit.a / q, ZMIN, ZMAX)
    const p = toShot(cam, u, v, Z)
    if (p[1] < 0.3 || p[1] > 2.3) continue
    const f = -p[2]
    if (u > 0.3 && u < 0.7) { mid.y.push(p[1]); mid.f.push(f); mid.x.push(p[0]) }
    else if (u < 0.2) { L.x.push(p[0]); L.f.push(f) }
    else if (u > 0.8) { R.x.push(p[0]); R.f.push(f) }
  }
  if (mid.y.length < 30) return null
  // Lean: distance changing with height.
  const lean = fitLine(mid.y, mid.f, mid.y.map((_, i) => i))
  const vert = lean ? Math.abs(lean.a) : 1
  // Facing wall direction in plan, then the angle to each side wall.
  const fl = robustLine(mid.x, mid.f)
  let square = 0, sw = 0
  for (const S of [L, R]) {
    if (S.x.length < 25 || !fl) continue
    const sl = robustLine(S.f, S.x) // x = c f + d: a wall running away from the camera
    if (!sl) continue
    const fx = 1, ff = fl.a, sx = sl.a, sf = 1
    const cos = Math.abs(fx * sx + ff * sf) / Math.hypot(fx, ff) / Math.hypot(sx, sf)
    square += cos * S.x.length
    sw += S.x.length
  }
  return { vert, square: sw ? square / sw : null, sideN: sw, floorN: fit.n, yaw: fl ? Math.atan(fl.a) : 0 }
}

// One lens and one tilt for the whole scan (one phone, held the same way).
export function calibrateScan(shots, raws, camHeight, { fov: knownFov = null } = {}) {
  const inputs = shots.map((s, i) => {
    const r = raws[i]
    if (!r) return null
    const groupAt = groupLookup(r.seg)
    return { sample: sampler(r.depth), groupAt, cells: wallCells(groupAt), aspect: s.w / s.h }
  }).filter(Boolean)
  if (!inputs.length) return null
  const fovs = knownFov ? [knownFov] : []
  if (!knownFov) for (let f = 40; f <= 104; f += 2) fovs.push(f)
  let best = null
  const evalAt = (fov, tilt) => {
    let vs = 0, vw = 0, sq = 0, sw = 0
    for (const inp of inputs) {
      const sc = boxScore(inp.sample, inp.groupAt, inp.cells, inp.aspect, fov, tilt, camHeight)
      if (!sc) continue
      const w = sc.floorN
      vs += Math.min(sc.vert, 1.5) * w; vw += w
      if (sc.square != null) { sq += sc.square * sc.sideN; sw += sc.sideN }
    }
    if (!vw) return null
    return { fov, tilt, vert: vs / vw, square: sw ? sq / sw : 0, score: vs / vw + (sw ? sq / sw : 0) }
  }
  const curve = []
  for (const fov of fovs) {
    let fb = null
    for (let tilt = -36; tilt <= 10; tilt += 2) {
      const e = evalAt(fov, tilt)
      if (e && (!fb || e.score < fb.score)) fb = e
    }
    if (fb) curve.push(fb)
    if (fb && (!best || fb.score < best.score)) best = fb
  }
  if (!best) return null
  // Refine tilt by single degrees around the best.
  for (let tilt = best.tilt - 2; tilt <= best.tilt + 2; tilt++) {
    const e = evalAt(best.fov, tilt)
    if (e && e.score < best.score) best = e
  }
  return { ...best, curve }
}

// ---------- wall orthophotos ----------
// With the camera solved against the wall it faces, resample that wall from the photo into a metric
// image: columns are meters along the wall (aligned shot frame, camera at x = 0), rows meters above
// the floor. Wall-mounted things are measured here, square and to scale, instead of in perspective.
export const ORTHO_RES = 0.02
export function wallOrtho(shot, raw, a, camHeight) {
  if (!a || !a.ok || !a.front || !raw.big) return null
  const aspect = shot.w / shot.h
  const cam = camera({ fov: a.fov, tilt: a.tilt, h: camHeight }, aspect)
  const yo = rad(a.yawOffset || 0), c = Math.cos(yo), s = Math.sin(yo)
  const Zw = -a.front
  const H = Math.min(3.4, (a.ceiling || 2.8) + 0.1)
  const X0 = -6, X1 = 6
  const cols = Math.round((X1 - X0) / ORTHO_RES), rows = Math.round(H / ORTHO_RES)
  const gray = new Float32Array(cols * rows).fill(NaN)
  const rgb = new Uint8ClampedArray(cols * rows * 3)
  const lab = new Array(cols * rows).fill(null)
  const { data, w: bw, h: bh } = raw.big
  const seg = raw.seg
  const groups = seg.labels
  let minC = cols, maxC = -1
  for (let j = 0; j < rows; j++) {
    const Y = (j + 0.5) * ORTHO_RES // height
    for (let i = 0; i < cols; i++) {
      const X = X0 + (i + 0.5) * ORTHO_RES
      // aligned -> camera frame (undo the yaw alignment), then undo tilt.
      const xs = X * c - Zw * s, zs = X * s + Zw * c
      const yr = Y - camHeight
      const yc = yr * cam.cos + zs * cam.sin
      const zc = -yr * cam.sin + zs * cam.cos
      if (zc > -0.05) continue
      const u = (xs / -zc / cam.tanX + 1) / 2
      const v = (1 - yc / -zc / cam.tanY) / 2
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue
      const px = Math.floor(u * bw), py = Math.floor(v * bh)
      const o = (py * bw + px) * 4
      const k = (rows - 1 - j) * cols + i // row 0 at the top
      rgb[k * 3] = data[o]; rgb[k * 3 + 1] = data[o + 1]; rgb[k * 3 + 2] = data[o + 2]
      gray[k] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]
      lab[k] = groups[seg.data[Math.floor(v * seg.h) * seg.w + Math.floor(u * seg.w)]]
      if (i < minC) minC = i
      if (i > maxC) maxC = i
    }
  }
  return { cols, rows, X0, res: ORTHO_RES, H, gray, rgb, lab, minC, maxC, front: a.front, camH: camHeight }
}

// ---------- measuring a wall on its orthophoto ----------
const SHELFY = new Set(['shelf', 'book', 'bookcase', 'box'])
const DESKY = new Set(['desk', 'table', 'counter', 'cabinet', 'chest of drawers', 'countertop', 'buffet'])
const TVY = new Set(['crt screen', 'monitor', 'screen', 'television receiver', 'computer'])
const GLAZY = new Set(['windowpane', 'door', 'screen door', 'glass', 'sky', 'building', 'skyscraper', 'blind', 'curtain', 'house', 'tree'])

function runsOf(flags, gap, minLen) {
  const out = []
  let s = -1, last = -1
  for (let i = 0; i <= flags.length; i++) {
    const on = i < flags.length && flags[i]
    if (on) { if (s < 0) s = i; last = i }
    else if (s >= 0 && (i - last > gap || i === flags.length)) { if (last - s + 1 >= minLen) out.push([s, last]); s = -1 }
  }
  return out
}
function peaks(arr, minDist, thr) {
  const idx = []
  for (let i = 1; i < arr.length - 1; i++) if (arr[i] >= thr && arr[i] >= arr[i - 1] && arr[i] >= arr[i + 1]) idx.push(i)
  idx.sort((a, b) => arr[b] - arr[a])
  const keep = []
  for (const i of idx) if (keep.every((k) => Math.abs(k - i) >= minDist)) keep.push(i)
  return keep.sort((a, b) => a - b)
}

export function measureWall(o) {
  if (!o) return null
  const { cols, rows, res, gray, rgb, lab, minC, maxC } = o
  const at = (x, y) => y * o.cols + x // y = 0 at the top
  const height = (y) => (rows - y - 0.5) * res
  const X = (x) => o.X0 + (x + 0.5) * res
  const near = (x, y, set, r = 3) => {
    for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < rows && set.has(lab[at(x, yy)])) return true }
    return false
  }
  const colorOf = (cells) => {
    if (!cells.length) return null
    let r = 0, g = 0, b = 0
    for (const k of cells) { r += rgb[k * 3]; g += rgb[k * 3 + 1]; b += rgb[k * 3 + 2] }
    return hex(r / cells.length, g / cells.length, b / cells.length)
  }
  const out = { shelves: [], rails: [], desks: [], drawers: [], books: [], tv: null, glazing: null }

  // Shelf boards: long horizontal edges inside shelving.
  const E = new Float32Array(cols * rows)
  for (let y = 1; y < rows - 1; y++) for (let x = minC; x <= maxC; x++) {
    const a = gray[at(x, y - 1)], b = gray[at(x, y + 1)]
    if (Number.isNaN(a) || Number.isNaN(b)) continue
    E[at(x, y)] = Math.abs(a - b)
  }
  const cand = []
  for (let y = 2; y < rows - 2; y++) {
    const hgt = height(y)
    if (hgt < 0.25 || hgt > o.H - 0.12) continue
    const flags = []
    for (let x = minC; x <= maxC; x++) flags.push(E[at(x, y)] > 14 && near(x, y, SHELFY, 4))
    const rs = runsOf(flags, 4, Math.round(0.35 / res))
    const len = rs.reduce((t, [a, b]) => t + b - a + 1, 0)
    if (len) cand.push({ y, len, rs: rs.map(([a, b]) => [a + minC, b + minC]) })
  }
  // One board gives several edges (its face, its lip, the books' tops): keep the strongest per 16 cm.
  cand.sort((a, b) => b.len - a.len)
  const boards = []
  for (const c of cand) if (boards.every((b) => Math.abs(b.y - c.y) >= Math.round(0.16 / res))) boards.push(c)
  boards.sort((a, b) => a.y - b.y)
  for (const b of boards) {
    for (const [x0, x1] of b.rs) out.shelves.push({ x0: X(x0), x1: X(x1), y: +height(b.y).toFixed(3) })
  }

  // Desks and drawer units: the desk-labelled band near desk height and anything solid below it.
  const deskTop = []
  const deskCols = []
  const deskLab = {}
  for (let x = minC; x <= maxC; x++) {
    let top = -1, bottom = -1
    for (let y = 0; y < rows; y++) {
      const h = height(y)
      if (h > 1.05 || h < 0.1) continue
      const l = lab[at(x, y)]
      if (DESKY.has(l)) { if (top < 0) top = y; bottom = y; deskLab[l] = (deskLab[l] || 0) + 1 }
    }
    deskCols.push(top >= 0 && height(top) > 0.55 ? [top, bottom] : null)
    if (top >= 0 && height(top) > 0.55) deskTop.push(height(top))
  }
  if (deskTop.length > 0.4 / res) {
    const topH = clamp(pct(deskTop, 0.5), 0.62, 0.95)
    const rs = runsOf(deskCols.map(Boolean), Math.round(0.3 / res), Math.round(0.4 / res))
    for (const [a, b] of rs) {
      // What it mostly is decides whether it can serve as a ruler (desks and worktops have standard heights).
      const tot = Object.values(deskLab).reduce((t, v) => t + v, 0)
      const share = (ks) => ks.reduce((t, k) => t + (deskLab[k] || 0), 0) / tot
      const kind = share(['desk']) > 0.5 ? 'desk' : share(['counter', 'countertop']) > 0.5 ? 'counter' : 'other'
      out.desks.push({ x0: X(a + minC), x1: X(b + minC), y: +topH.toFixed(3), kind })
      // Drawer columns: solid for 25 cm or more below the top.
      const solid = []
      // Drawer fronts are bright, solid faces; under a floating desk you see shadowed wall instead.
      const val = []
      for (let x = a; x <= b; x++) {
        const c = deskCols[x]
        let sum = 0, n = 0
        // The desk top is 0.6 m deep: on the wall it projects down to its front edge. Look below that.
        if (c) {
          const ch = o.camH || 1.4, dd = o.front, topH0 = height(c[0])
          const pf = ch + (topH0 - ch) * dd / Math.max(0.5, dd - 0.6)
          const y0 = Math.round(rows - (pf - 0.05) / res), y1 = Math.round(rows - (pf - 0.25) / res)
          for (let y = Math.max(0, y0); y <= Math.min(rows - 1, y1); y++) { const g = gray[at(x + minC, y)]; if (!Number.isNaN(g)) { sum += g; n++ } }
        }
        val.push(n ? sum / n : NaN)
      }
      const vs = val.filter((v) => !Number.isNaN(v))
      const lo = pct(vs, 0.2), hi = pct(vs, 0.9)
      const cut = hi - lo > 22 ? (lo + hi) / 2 : -1
      for (let x = a; x <= b; x++) solid.push(cut > 0 && val[x - a] > cut)
      for (const [s0, s1] of runsOf(solid, 3, Math.round(0.3 / res))) {
        // The fronts stand ~0.58 m out from the wall, so their bottom edge projects low on it.
        // Floating units stop short of the floor; most hang about 0.3 m up. Their bottom edge is
        // hard to see, so trust the brightness run below the desk front.
        const ch = o.camH || 1.4, dd = o.front
        let pb = 0
        for (let x = s0 + a; x <= s1 + a; x++) {
          let yy = Math.round(rows - (ch + (topH - ch) * dd / Math.max(0.5, dd - 0.6) - 0.05) / res)
          while (yy < rows - 1 && !Number.isNaN(gray[at(x + minC, yy)]) && gray[at(x + minC, yy)] > cut) yy++
          pb += height(yy)
        }
        pb /= (s1 - s0 + 1)
        const yb = ch + (pb - ch) * (dd - 0.58) / dd
        out.drawers.push({ x0: X(s0 + a + minC), x1: X(s1 + a + minC), y0: +clamp(yb, 0.08, topH - 0.15).toFixed(3), y1: +(topH - 0.03).toFixed(3) })
      }
    }
  }

  // Rails: vertical edges that run through most of the shelving height.
  if (out.shelves.length >= 2) {
    const ys = out.shelves.map((s) => s.y)
    const yTop = Math.max(...ys), yBot = Math.min(...ys)
    const r0 = Math.round(rows - yTop / res - 0.5), r1 = Math.round(rows - yBot / res - 0.5)
    const prof = new Float32Array(cols)
    for (let x = minC + 1; x < maxC; x++) {
      let n = 0, s = 0
      for (let y = r0; y <= r1; y++) {
        const a = gray[at(x - 1, y)], b = gray[at(x + 1, y)]
        if (Number.isNaN(a) || Number.isNaN(b)) continue
        n++
        if (Math.abs(a - b) > 10) s++
      }
      prof[x] = n ? s / n : 0
    }
    const pk = peaks(prof, Math.round(0.25 / res), 0.35)
    const span = [Math.min(...out.shelves.map((s) => s.x0)), Math.max(...out.shelves.map((s) => s.x1))]
    for (const x of pk) {
      const xm = X(x)
      if (xm < span[0] - 0.1 || xm > span[1] + 0.1) continue
      out.rails.push({ x: xm, y0: Math.max(0.05, yBot - 0.45), y1: yTop + 0.08 })
    }
  }

  // Board colour. What stands on the boards (books, boxes, plants) is not measured: small things
  // don't change the room's size or what fits in it.
  const boardCells = []
  for (const b of boards) for (const [x0, x1] of b.rs) for (let x = x0; x <= x1; x += 2) boardCells.push(at(x, b.y))
  out.shelfColor = colorOf(boardCells)

  // Screen.
  const tvX = [], tvY = []
  for (let y = 0; y < rows; y++) for (let x = minC; x <= maxC; x++) if (TVY.has(lab[at(x, y)])) { tvX.push(X(x)); tvY.push(height(y)) }
  if (tvX.length > (0.25 / res) * (0.25 / res)) out.tv = { x0: pct(tvX, 0.02), x1: pct(tvX, 0.98), y0: pct(tvY, 0.02), y1: pct(tvY, 0.98) }

  // Glazing: the window/door region and its grid of bars.
  const gx = [], gy = []
  let doorX = [], paneN = 0
  for (let y = 0; y < rows; y++) for (let x = minC; x <= maxC; x++) {
    const l = lab[at(x, y)]
    if (GLAZY.has(l)) { gx.push(x); gy.push(y); if (l === 'door' || l === 'screen door') doorX.push(x); else paneN++ }
  }
  if (gx.length > (0.6 / res) * (0.6 / res)) {
    const bx0 = Math.round(pct(gx, 0.01)), bx1 = Math.round(pct(gx, 0.99))
    const by0 = Math.round(pct(gy, 0.01)), by1 = Math.round(pct(gy, 0.99))
    const colProf = new Float32Array(bx1 - bx0 + 1), rowProf = new Float32Array(by1 - by0 + 1)
    for (let x = bx0; x <= bx1; x++) { let s = 0, n = 0; for (let y = by0; y <= by1; y++) { const g = gray[at(x, y)]; if (!Number.isNaN(g)) { s += g; n++ } } colProf[x - bx0] = n ? s / n : 0 }
    for (let y = by0; y <= by1; y++) { let s = 0, n = 0; for (let x = bx0; x <= bx1; x++) { const g = gray[at(x, y)]; if (!Number.isNaN(g)) { s += g; n++ } } rowProf[y - by0] = n ? s / n : 0 }
    // Bars are thin lines darker (or lighter) than the glass around them.
    const bars = (p) => {
      const W = Math.round(0.18 / res)
      const base = Array.from(p, (_, i) => { const win = []; for (let j = Math.max(0, i - W); j <= Math.min(p.length - 1, i + W); j++) win.push(p[j]); return pct(win, 0.6) })
      const dark = Array.from(p, (v, i) => base[i] - v)
      const mx = Math.max(...dark)
      return { idx: peaks(dark, Math.round(0.14 / res), Math.max(10, mx * 0.35)), dark: mx > 25 }
    }
    const vb = bars(colProf), hb = bars(rowProf)
    const barCells = []
    for (const i of vb.idx) for (let y = by0; y <= by1; y += 3) barCells.push(at(i + bx0, y))
    // The bar sits on bright glass, so a column sample mixes both: the darkest quarter is the bar.
    const valid = barCells.filter((k) => !Number.isNaN(gray[k])).sort((p, q) => gray[p] - gray[q])
    const frame = colorOf(valid.slice(0, Math.max(1, Math.floor(valid.length / 4))))
    // A plain door (no glass seen, no bars) is a door, not glazing.
    // Panelled wardrobes and doors have bars too: glass needs a fair share labelled as glass.
    const glassy = paneN / gx.length > 0.35 || (vb.idx.length >= 2 && paneN / gx.length > 0.15)
    if (!glassy) {
      out.door = { x0: X(bx0), x1: X(bx1), y1: height(by0) }
    } else out.glazing = {
      x0: X(bx0), x1: X(bx1), y0: Math.max(0, height(by1)), y1: height(by0),
      mullions: vb.idx.map((i) => X(i + bx0)).filter((v) => v > X(bx0) + 0.08 && v < X(bx1) - 0.08),
      transoms: hb.idx.map((i) => height(i + by0)).filter((v) => v > height(by1) + 0.08 && v < height(by0) - 0.08),
      frame: frame || '#2B2D2C',
      door: doorX.length > (0.3 / res) * (1.0 / res) ? { x0: X(Math.round(pct(doorX, 0.05))), x1: X(Math.round(pct(doorX, 0.95))) } : null,
    }
  }
  return out
}

// Orthophoto measurements (aligned shot frame) to room walls.
function wallSystems(shots, analyses, box, room) {
  const systems = [], items = []
  shots.forEach((s, i) => {
    const a = analyses[i]
    if (!a || !a.ok || !a.wall || !a.front) return
    const yaw = snapYaw(s.yaw)
    const wall = facingWall(yaw)
    const [cx, cz] = box.cams[i]
    const along = wall === 'front' || wall === 'back'
    const lo = along ? room.x0 : room.z0, hi = along ? room.x1 : room.z1
    const U = (X) => { const [x, z] = rot(X, -a.front, yaw); return clamp(along ? x + cx : z + cz, lo, hi) }
    const span = (x0, x1) => { const p = U(x0), q = U(x1); return [Math.min(p, q), Math.max(p, q)] }
    const m = a.wall
    const H = room.height
    const sys = { wall, shelves: [], rails: [], desks: [], drawers: [], books: [], color: tone(m.shelfColor || '#EFEDE8', 0.82, 0.95, 0.12) }
    for (const b of m.shelves) { const [u0, u1] = span(b.x0, b.x1); if (u1 - u0 > 0.3 && b.y < H - 0.1) sys.shelves.push({ u0, u1, y: b.y }) }
    for (const d of m.desks) { const [u0, u1] = span(d.x0, d.x1); if (u1 - u0 > 0.35) sys.desks.push({ u0, u1, y: d.y }) }
    for (const d of m.drawers) { const [u0, u1] = span(d.x0, d.x1); if (u1 - u0 > 0.25) sys.drawers.push({ u0, u1, y0: d.y0, y1: d.y1 }) }
    for (const r of m.rails) sys.rails.push({ u: U(r.x), y0: r.y0, y1: Math.min(H - 0.05, r.y1) })
    for (const b of m.books) { const [u0, u1] = span(b.x0, b.x1); if (u1 - u0 > 0.06) sys.books.push({ u0, u1, y: b.y, h: b.h, color: tone(b.color || '#BBB', 0.3, 0.85, 0.45) }) }
    const all = [...sys.shelves, ...sys.desks, ...sys.drawers]
    if (all.length) {
      sys.extent = [Math.min(...all.map((e) => e.u0)), Math.max(...all.map((e) => e.u1))]
      // Rails only where there are shelves; drop strays outside.
      sys.rails = sys.rails.filter((r) => r.u > sys.extent[0] - 0.1 && r.u < sys.extent[1] + 0.1)
      systems.push(sys)
    }
    if (m.tv) {
      const [u0, u1] = span(m.tv.x0, m.tv.x1)
      if (u1 - u0 > 0.3) items.push({ kind: 'tv', wall, u0, u1, v0: m.tv.y0, v1: m.tv.y1, color: '#1C1E1D', share: 1 })
    }
    if (m.door) {
      const [u0, u1] = span(m.door.x0, m.door.x1)
      const c = (u0 + u1) / 2, w = clamp(u1 - u0, 0.75, 1.8)
      items.push({ kind: 'door', wall, u0: c - w / 2, u1: c + w / 2, v0: 0, v1: clamp(m.door.y1, 1.95, Math.min(2.4, H - 0.05)), color: '#E9E6E0', share: 2 })
    }
    if (m.glazing) {
      const g = m.glazing
      const [u0, u1] = span(g.x0, g.x1)
      if (u1 - u0 > 0.4) {
        const v0 = g.y0 < 0.12 ? 0 : g.y0
        const v1 = Math.min(H - 0.03, g.y1 > H - 0.3 ? H - 0.03 : g.y1)
        items.push({
          kind: 'glazing', wall, u0, u1, v0, v1, share: 2,
          mullions: g.mullions.map(U).filter((u) => u > u0 + 0.05 && u < u1 - 0.05),
          transoms: g.transoms.filter((v) => v > v0 + 0.05 && v < v1 - 0.05),
          color: tone(g.frame, 0.08, 0.75, 0.2),
          door: g.door ? span(g.door.x0, g.door.x1) : null,
        })
      }
    }
  })
  return { systems, items }
}
