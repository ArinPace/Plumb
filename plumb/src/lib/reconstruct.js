// Turns a relative depth map into a metric 3D model of the room.
//
// The depth model returns disparity d, known only up to scale and shift: d ≈ a·(1/Z) + b.
// The floor calibration (camera height, tilt, lens) tells us the true depth Z of every pixel
// that sees floor, so we fit a and b on floor pixels, robustly, and recover metric depth everywhere.
// World frame matches the furniture: camera at (0, h, 0) looking down -Z, floor at y = 0.

const ZMIN = 0.3
const ZMAX = 12

// Area-average the depth map down to a working size. This removes the high-frequency noise that
// textured surfaces (fabric, foliage) put into monocular depth, which would otherwise tear the mesh.
const smoothCache = new WeakMap()
function smoothed(depth, maxW = 320) {
  if (depth.w <= maxW) return depth
  if (smoothCache.has(depth)) return smoothCache.get(depth)
  const f = depth.w / maxW
  const w = maxW, h = Math.max(1, Math.round(depth.h / f))
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * f), y1 = Math.min(depth.h, Math.floor((y + 1) * f))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * f), x1 = Math.min(depth.w, Math.floor((x + 1) * f))
      let sum = 0, n = 0
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { sum += depth.data[yy * depth.w + xx]; n++ }
      out[y * w + x] = n ? sum / n : 0
    }
  }
  const res = { data: out, w, h }
  smoothCache.set(depth, res)
  return res
}

export function sampler(raw) {
  const depth = smoothed(raw)
  const { data, w, h } = depth
  // Bilinear sample at normalized (u, v) in [0, 1].
  return (u, v) => {
    const x = Math.min(w - 1, Math.max(0, u * w - 0.5))
    const y = Math.min(h - 1, Math.max(0, v * h - 0.5))
    const x0 = Math.floor(x), y0 = Math.floor(y)
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1)
    const fx = x - x0, fy = y - y0
    const a = data[y0 * w + x0], b = data[y0 * w + x1], c = data[y1 * w + x0], d = data[y1 * w + x1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
  }
}

export function camera(calib, aspect) {
  const tanY = Math.tan(((calib.fov * Math.PI) / 180) / 2)
  const tilt = (calib.tilt * Math.PI) / 180
  return { tanY, tanX: tanY * aspect, cos: Math.cos(tilt), sin: Math.sin(tilt), h: calib.h }
}

// View depth at which the ray through (u, v) meets the floor, or null.
function floorDepth(cam, u, v) {
  const ny = 1 - 2 * v
  const dy = ny * cam.tanY * cam.cos + cam.sin // world y of the ray direction (camera z = -1)
  if (dy >= -1e-4) return null
  return cam.h / -dy
}

function toWorld(cam, u, v, Z, out, o) {
  const xc = (2 * u - 1) * cam.tanX * Z
  const yc = (1 - 2 * v) * cam.tanY * Z
  const zc = -Z
  out[o] = xc
  out[o + 1] = yc * cam.cos - zc * cam.sin + cam.h
  out[o + 2] = yc * cam.sin + zc * cam.cos
}

function fitLine(xs, ys, idx) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0
  for (const i of idx) { n++; sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i] }
  const den = n * sxx - sx * sx
  if (n < 8 || Math.abs(den) < 1e-12) return null
  const a = (n * sxy - sx * sy) / den
  return { a, b: (sy - a * sx) / n }
}

function percentile(sorted, p) {
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))]
}

export function floorFit(sample, cam) {
  const xs = [], ys = []
  const G = 56
  for (let j = 0; j < G; j++) {
    const v = 0.5 + (j + 0.5) / G * 0.5
    for (let i = 0; i < G; i++) {
      const u = 0.04 + (i + 0.5) / G * 0.92
      const Zf = floorDepth(cam, u, v)
      if (!Zf || Zf < 0.5 || Zf > 8) continue
      xs.push(1 / Zf)
      ys.push(sample(u, v))
    }
  }
  if (xs.length < 40) return null
  let idx = xs.map((_, i) => i)
  let fit = fitLine(xs, ys, idx)
  let res = []
  for (let it = 0; it < 3 && fit; it++) {
    res = idx.map((i) => ({ i, r: Math.abs(ys[i] - (fit.a * xs[i] + fit.b)) })).sort((p, q) => p.r - q.r)
    idx = res.slice(0, Math.max(30, Math.floor(res.length * 0.6))).map((p) => p.i)
    fit = fitLine(xs, ys, idx)
  }
  if (!fit || fit.a <= 0) return null
  // Relative error in depth over the kept floor pixels.
  const errs = idx.map((i) => Math.abs((fit.a * xs[i]) / (ys[i] - fit.b) - 1)).filter((e) => isFinite(e)).sort((p, q) => p - q)
  return { a: fit.a, b: fit.b, err: percentile(errs, 0.5), count: xs.length }
}

// Tilt from one photo. The floor alone can't fix it (a flat floor fits any tilt once scale and
// shift are free), but walls are vertical. For each candidate tilt we rebuild the upper part of the
// room and score how upright its surfaces stand; the true tilt makes walls stand straightest.
// Camera height only sets overall scale, so it stays the user's (chest height by default).
function uprightness(sample, cam) {
  const f = floorFit(sample, cam)
  if (!f) return null
  const G = 40
  const P = []
  for (let j = 0; j <= G; j++) {
    const v = 0.08 + (j / G) * 0.5
    const row = []
    for (let i = 0; i <= G; i++) {
      const u = 0.1 + (i / G) * 0.8
      const q = sample(u, v) - f.b
      const Z = q > 1e-6 ? Math.min(ZMAX, f.a / q) : ZMAX
      const p = new Float32Array(3)
      toWorld(cam, u, v, Z, p, 0)
      row.push([p[0], p[1], p[2], Z])
    }
    P.push(row)
  }
  const ny = []
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const p = P[j][i], a = P[j][i + 1], b = P[j + 1][i]
      const zs = [p[3], a[3], b[3]]
      if (Math.max(...zs) / Math.min(...zs) > 1.15 || p[3] >= ZMAX - 0.1) continue
      const e1 = [a[0] - p[0], a[1] - p[1], a[2] - p[2]]
      const e2 = [b[0] - p[0], b[1] - p[1], b[2] - p[2]]
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
      const L = Math.hypot(n[0], n[1], n[2])
      if (L > 1e-9) ny.push(Math.abs(n[1] / L))
    }
  }
  if (!ny.length) return null
  ny.sort((x, y) => x - y)
  return { score: percentile(ny, 0.5), n: ny.length }
}

export function autoTilt(depth, photo, calib) {
  const aspect = photo.w / photo.h
  const sample = sampler(depth)
  const scored = []
  for (let tilt = -36; tilt <= 4; tilt += 1) {
    const r = uprightness(sample, camera({ ...calib, tilt }, aspect))
    if (r) scored.push({ tilt, ...r })
  }
  if (!scored.length) return calib.tilt
  const maxN = Math.max(...scored.map((s) => s.n))
  // Ignore tilts that leave too little of the room to judge.
  const valid = scored.filter((s) => s.n >= maxN * 0.6)
  valid.sort((a, b) => a.score - b.score)
  return valid[0].tilt
}

export function reconstruct(depth, photo, calib) {
  const aspect = photo.w / photo.h
  const cam = camera(calib, aspect)
  const sample = sampler(depth)

  // 1. Fit disparity = a/Z + b on pixels that should see floor.
  const fit = floorFit(sample, cam)
  if (!fit) return { ok: false, reason: 'Inlay couldn\u2019t match the depth to a floor. Fit the floor grid and it will rebuild.' }
  const { a, b } = fit
  const depthAt = (u, v) => {
    const q = sample(u, v) - b
    const Z = q > 1e-6 ? a / q : ZMAX
    return Math.min(ZMAX, Math.max(ZMIN, Z))
  }
  const floorError = fit.err

  // 2. Unproject a grid into world space.
  const cols = 200
  const rows = Math.max(40, Math.min(300, Math.round(cols / aspect)))
  const N = (cols + 1) * (rows + 1)
  const positions = new Float32Array(N * 3)
  const uvs = new Float32Array(N * 2)
  const Zs = new Float32Array(N)
  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const k = j * (cols + 1) + i
      const Z = depthAt(u, v)
      Zs[k] = Z
      toWorld(cam, u, v, Z, positions, k * 3)
      uvs[k * 2] = u
      uvs[k * 2 + 1] = 1 - v
    }
  }

  // 3. Triangles, skipping depth discontinuities. A second index leaves out floor triangles,
  //    for occlusion in the photo view, so the real floor never clips furniture legs.
  const all = [], solid = []
  const isFloor = (k) => Math.abs(positions[k * 3 + 1]) < 0.08
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k0 = j * (cols + 1) + i, k1 = k0 + 1, k2 = k0 + cols + 1, k3 = k2 + 1
      const z0 = Zs[k0], z1 = Zs[k1], z2 = Zs[k2], z3 = Zs[k3]
      const zmax = Math.max(z0, z1, z2, z3), zmin = Math.min(z0, z1, z2, z3)
      if (zmax / zmin > 1.2 + zmin * 0.012) continue
      if (zmax >= ZMAX - 0.01) continue
      all.push(k0, k2, k1, k1, k2, k3)
      if (!(isFloor(k0) && isFloor(k1) && isFloor(k2) && isFloor(k3))) solid.push(k0, k2, k1, k1, k2, k3)
    }
  }

  // 4. Measure the room from floor points and the back wall.
  const fx = [], fz = [], wall = []
  for (let k = 0; k < N; k++) {
    const y = positions[k * 3 + 1]
    if (Math.abs(y) < 0.06 && Zs[k] < 10) { fx.push(positions[k * 3]); fz.push(positions[k * 3 + 2]) }
  }
  for (let j = Math.round(rows * 0.15); j <= Math.round(rows * 0.45); j++) {
    for (let i = Math.round(cols * 0.3); i <= Math.round(cols * 0.7); i++) {
      const k = j * (cols + 1) + i
      if (positions[k * 3 + 1] > 0.3) wall.push(-positions[k * 3 + 2])
    }
  }
  fx.sort((p, q) => p - q)
  fz.sort((p, q) => p - q)
  wall.sort((p, q) => p - q)
  const bounds = fx.length > 50
    ? { minX: percentile(fx, 0.03), maxX: percentile(fx, 0.97), minZ: percentile(fz, 0.03), maxZ: percentile(fz, 0.97) }
    : null
  const backWall = wall.length ? percentile(wall, 0.6) : null
  if (bounds && backWall) bounds.minZ = Math.min(bounds.minZ, -backWall)

  return {
    ok: true,
    positions,
    uvs,
    index: all,
    solidIndex: solid,
    bounds,
    backWall,
    floorWidth: bounds ? bounds.maxX - bounds.minX : null,
    floorDepth: bounds ? bounds.maxZ - bounds.minZ : null,
    floorError,
    center: bounds ? { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 } : { x: 0, z: -3 },
  }
}

export const GRID_CM = 10

function fitAxis(value, lo, hi, snap) {
  if (lo > hi) return (lo + hi) / 2
  if (snap) {
    const ticks = 100 / GRID_CM
    const first = Math.ceil(lo * ticks - 1e-8)
    const last = Math.floor(hi * ticks + 1e-8)
    if (first <= last) return Math.min(last, Math.max(first, Math.round(value * ticks))) / ticks
  }
  // A snug piece can fit between grid lines without its center landing on one.
  return Math.min(hi, Math.max(lo, value))
}

// Keep the rotated footprint inside the measured floor, including when snapping near a wall.
export function clampToRoom(placed, product, bounds, snap = false) {
  if (!placed || (!bounds && !snap)) return placed
  const w = product.dims.w / 100, d = product.dims.d / 100
  const r = placed.rot || 0
  const hw = (Math.abs(Math.cos(r)) * w + Math.abs(Math.sin(r)) * d) / 2
  const hd = (Math.abs(Math.sin(r)) * w + Math.abs(Math.cos(r)) * d) / 2
  const farZ = !bounds ? Infinity : bounds.box ? bounds.maxZ : Math.min(-0.6, bounds.maxZ + 0.6)
  return {
    ...placed,
    x: fitAxis(placed.x, (bounds?.minX ?? -Infinity) + hw, (bounds?.maxX ?? Infinity) - hw, snap),
    z: fitAxis(placed.z, (bounds?.minZ ?? -Infinity) + hd, farZ - hd, snap),
  }
}
