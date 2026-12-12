// Camera calibration from straight lines.
//
// Rooms are built on three perpendicular directions: up, and along each pair of walls. Shelf boards,
// rails, window mullions, door frames and floorboards are straight lines along those directions.
// For the right lens and orientation, every such line passes through one of three vanishing points.
// We find line segments (a small version of LSD), then search lens, pitch, yaw and roll for the
// orientation that explains the most line length. One phone took every photo, so the lens is shared.

const DEG = Math.PI / 180

// ---------- line segments ----------
export function lineSegments(px) {
  const { data, w, h } = px
  const g = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
  const mag = new Float32Array(w * h)
  const ang = new Float32Array(w * h) // level-line angle, in [0, PI)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const gx = (g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - 1] + g[i + w - 1])
      const gy = (g[i + w - 1] + 2 * g[i + w] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - w] + g[i - w + 1])
      mag[i] = Math.hypot(gx, gy) / 4
      let a = Math.atan2(gy, gx) + Math.PI / 2
      a = ((a % Math.PI) + Math.PI) % Math.PI
      ang[i] = a
    }
  }
  const TH = 12
  const order = []
  for (let i = 0; i < w * h; i++) if (mag[i] > TH) order.push(i)
  order.sort((a, b) => mag[b] - mag[a])
  const used = new Uint8Array(w * h)
  const tol = 22.5 * DEG
  const segs = []
  const angDiff = (a, b) => { const d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d) }
  const stack = []
  for (const seed of order) {
    if (used[seed]) continue
    // Grow a region of pixels whose level lines agree.
    let ra = ang[seed]
    let sx = Math.cos(2 * ra), sy = Math.sin(2 * ra)
    const reg = [seed]
    used[seed] = 1
    stack.length = 0
    stack.push(seed)
    while (stack.length) {
      const k = stack.pop()
      const kx = k % w, ky = (k - kx) / w
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const nx = kx + dx, ny = ky + dy
        if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue
        const n = ny * w + nx
        if (used[n] || mag[n] <= TH || angDiff(ang[n], ra) > tol) continue
        used[n] = 1
        reg.push(n)
        stack.push(n)
        sx += Math.cos(2 * ang[n]); sy += Math.sin(2 * ang[n])
        ra = ((Math.atan2(sy, sx) / 2) + Math.PI) % Math.PI
      }
    }
    if (reg.length < 14) continue
    // Principal axis of the region, weighted by gradient strength.
    let W = 0, mx = 0, my = 0
    for (const k of reg) { const m = mag[k]; W += m; mx += m * (k % w); my += m * Math.floor(k / w) }
    mx /= W; my /= W
    let cxx = 0, cyy = 0, cxy = 0
    for (const k of reg) {
      const m = mag[k], dx = (k % w) - mx, dy = Math.floor(k / w) - my
      cxx += m * dx * dx; cyy += m * dy * dy; cxy += m * dx * dy
    }
    const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy)
    const ux = Math.cos(th), uy = Math.sin(th)
    let lo = Infinity, hi = -Infinity, wlo = Infinity, whi = -Infinity
    for (const k of reg) {
      const dx = (k % w) - mx, dy = Math.floor(k / w) - my
      const t = dx * ux + dy * uy, s = -dx * uy + dy * ux
      if (t < lo) lo = t; if (t > hi) hi = t
      if (s < wlo) wlo = s; if (s > whi) whi = s
    }
    const len = hi - lo, wid = whi - wlo + 1
    if (len < Math.max(18, w * 0.03) || len / wid < 5) continue
    segs.push({ x1: mx + ux * lo, y1: my + uy * lo, x2: mx + ux * hi, y2: my + uy * hi, len })
  }
  return { segs, w, h }
}

// ---------- vanishing-point search ----------
// Room axes seen from a camera with pitch (rotation.x), roll (rotation.z) and yaw (rotation.y),
// three.js order YXZ: world = Ry * Rx * Rz * camera, so an axis in camera space is Rz' Rx' Ry' e.
function axes(pitch, yaw, roll) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch)
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  const cr = Math.cos(roll), sr = Math.sin(roll)
  // Ry' e for e = x, y, z
  const ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]
  return ry.map(([x, y, z]) => {
    // Rx'
    const y1 = cp * y + sp * z, z1 = -sp * y + cp * z
    // Rz'
    return [cr * x + sr * y1, -sr * x + cr * y1, z1]
  })
}

function normals(lines, vfov) {
  const { segs, w, h } = lines
  const f = h / 2 / Math.tan((vfov * DEG) / 2)
  const cx = w / 2, cy = h / 2
  const out = new Float32Array(segs.length * 4)
  segs.forEach((s, i) => {
    const a = [(s.x1 - cx) / f, -(s.y1 - cy) / f, -1]
    const b = [(s.x2 - cx) / f, -(s.y2 - cy) / f, -1]
    let nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0]
    const n = Math.hypot(nx, ny, nz) || 1
    out[i * 4] = nx / n; out[i * 4 + 1] = ny / n; out[i * 4 + 2] = nz / n; out[i * 4 + 3] = s.len / w
  })
  return out
}

const SIG = Math.sin(1.2 * DEG)
function score(N, A) {
  const [ax, ay, az] = A
  let s = 0
  const k = -1 / (2 * SIG * SIG)
  for (let i = 0; i < N.length; i += 4) {
    const nx = N[i], ny = N[i + 1], nz = N[i + 2]
    const d0 = nx * ax[0] + ny * ax[1] + nz * ax[2]
    const d1 = nx * ay[0] + ny * ay[1] + nz * ay[2]
    const d2 = nx * az[0] + ny * az[1] + nz * az[2]
    const m = Math.min(d0 * d0, d1 * d1, d2 * d2)
    s += N[i + 3] * Math.exp(m * k)
  }
  return s
}

// Best orientation for one photo at one lens, coarse then fine.
function bestPose(N, start) {
  let best = { s: -1 }
  const grid = (p0, p1, ps, y0, y1, ys, r0, r1, rs) => {
    for (let p = p0; p <= p1; p += ps) for (let y = y0; y <= y1; y += ys) for (let r = r0; r <= r1; r += rs) {
      const s = score(N, axes(p * DEG, y * DEG, r * DEG))
      if (s > best.s) best = { s, pitch: p, yaw: y, roll: r }
    }
  }
  if (start) grid(start.pitch - 3, start.pitch + 3, 1, start.yaw - 4, start.yaw + 4, 1, start.roll - 2, start.roll + 2, 1)
  else grid(-40, 16, 2, -44, 44, 4, -6, 6, 3)
  const b = best
  grid(b.pitch - 1.5, b.pitch + 1.5, 0.5, b.yaw - 2, b.yaw + 2, 0.5, b.roll - 1.5, b.roll + 1.5, 0.5)
  return best
}

// Lens (vertical field of view, degrees) and per-photo pitch, yaw offset and roll.
// knownFov: from EXIF, when the file has it.
export function calibrateLines(linesList, { knownFov = null } = {}) {
  const usable = linesList.map((l) => l && l.segs.length >= 20 ? l : null)
  if (!usable.some(Boolean)) return null
  const fovs = []
  if (knownFov) fovs.push(knownFov)
  // Phone cameras: about 45° (2x tele) to 100° (0.5x ultra-wide, portrait) vertical field of view.
  else for (let f = 44; f <= 100; f += 4) fovs.push(f)
  const curve = []
  let prev = null
  for (const fov of fovs) {
    const poses = usable.map((l, i) => {
      if (!l) return null
      const N = normals(l, fov)
      return bestPose(N, prev && prev[i])
    })
    // Normalize per photo by its total line length so busy photos don't drown the rest.
    const tot = usable.map((l) => l ? l.segs.reduce((t, s) => t + s.len / l.w, 0) : 0)
    const total = poses.reduce((t, p, i) => t + (p ? p.s / tot[i] : 0), 0)
    curve.push({ fov, total, poses })
    prev = null // a coarse search per lens is more robust than chaining
  }
  // Refine the lens around the best coarse value.
  let best = curve.reduce((a, b) => (b.total > a.total ? b : a))
  if (!knownFov) {
    for (let fov = best.fov - 3; fov <= Math.min(102, best.fov + 3); fov += 1) {
      if (fov === best.fov) continue
      const poses = usable.map((l, i) => (l ? bestPose(normals(l, fov), best.poses[i]) : null))
      const tot = usable.map((l) => l ? l.segs.reduce((t, s) => t + s.len / l.w, 0) : 0)
      const total = poses.reduce((t, p, i) => t + (p ? p.s / tot[i] : 0), 0)
      curve.push({ fov, total, poses })
      if (total > best.total) best = { fov, total, poses }
    }
  }
  // People turn roughly a quarter each time, so the photos' offsets from square agree to within a
  // few degrees. A photo far from the others (curtains, diagonal wallpaper) locked onto the wrong
  // lines: search it again near the consensus.
  // Yaw is only defined up to quarter turns; compare and unwrap around the consensus.
  const wrap = (d) => ((((d + 45) % 90) + 90) % 90) - 45
  const ys = best.poses.filter(Boolean).map((p) => p.yaw)
  if (ys.length >= 3) {
    // The consensus: the yaw most of the other photos sit near.
    const med = ys.map((y) => ({ y, n: ys.filter((z) => Math.abs(wrap(z - y)) <= 8).length })).sort((a, b) => b.n - a.n)[0].y
    const ps = best.poses.filter((p) => p && Math.abs(wrap(p.yaw - med)) <= 15).map((p) => p.pitch).sort((a, b) => a - b)
    const pMed = ps.length ? ps[Math.floor(ps.length / 2)] : null
    best.poses = best.poses.map((p, i) => {
      if (!p) return p
      if (Math.abs(wrap(p.yaw - med)) <= 15) return { ...p, yaw: med + wrap(p.yaw - med) }
      const N = normals(usable[i], best.fov)
      let alt = { s: -1 }
      // Search near the others' yaw and, since one phone was held about the same way, near their tilt too.
      const pc = pMed != null ? pMed : p.pitch
      for (let pt = pc - 7; pt <= pc + 7; pt += 1) for (let y = med - 10; y <= med + 10; y += 1) for (let r = -4; r <= 4; r += 2) {
        const sc = score(N, axes(pt * DEG, y * DEG, r * DEG))
        if (sc > alt.s) alt = { s: sc, pitch: pt, yaw: y, roll: r }
      }
      return alt.s > p.s * 0.3 ? { ...alt, refit: true } : p
    })
  }
  curve.sort((a, b) => a.fov - b.fov)
  return { fov: best.fov, poses: best.poses, curve: curve.map((c) => ({ fov: c.fov, total: +c.total.toFixed(4) })) }
}
