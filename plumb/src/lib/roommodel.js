// The scanned room as an architect's study model: a box with real openings, and simple
// polygon stand-ins for what is already in it. Optional scan-derived surface maps.
import { installStudy } from './study.js'
import * as THREE from 'three'
import { mix } from './color.js'

const T = 0.08 // wall thickness, built outside the room
const mats = new Map()
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts)
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, ...opts }))
  return mats.get(key)
}
const GLASS = () => mat('#BFD6E2', { transparent: true, opacity: 0.34, roughness: 0.075, metalness: 0.18, depthWrite: false })
const FRAME = () => mat('#F4F3EF', { roughness: 0.6 })

function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.001), Math.max(h, 0.001), Math.max(d, 0.001)), m)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}
function cyl(rt, rb, h, m, x, y, z, seg = 10) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}
const darker = (c, t = 0.18) => mix(c, '#1C1E1D', t)
const lighter = (c, t = 0.25) => mix(c, '#FFFFFF', t)

// ---------- walls ----------
// A wall is built in its own frame: u along the wall (left to right seen from inside), v up,
// interior face at local z = 0, thickness toward -z. Then placed and turned into the room.
const WALLS = {
  front: (r) => ({ len: r.x1 - r.x0, origin: [r.x0, r.z0], ang: 0, u0: r.x0, outward: [0, -1] }),
  right: (r) => ({ len: r.z1 - r.z0, origin: [r.x1, r.z0], ang: -Math.PI / 2, u0: r.z0, outward: [1, 0] }),
  back: (r) => ({ len: r.x1 - r.x0, origin: [r.x1, r.z1], ang: Math.PI, u0: r.x0, outward: [0, 1], flip: true }),
  left: (r) => ({ len: r.z1 - r.z0, origin: [r.x0, r.z1], ang: Math.PI / 2, u0: r.z0, outward: [-1, 0], flip: true }),
}

function mergeIntervals(list) {
  const s = [...list].sort((a, b) => a.u0 - b.u0)
  const out = []
  for (const o of s) {
    const last = out[out.length - 1]
    if (last && o.u0 <= last.u1 + 0.05) {
      last.u1 = Math.max(last.u1, o.u1)
      last.v0 = Math.min(last.v0, o.v0)
      last.v1 = Math.max(last.v1, o.v1)
      last.kinds.push(o.kind)
    } else out.push({ ...o, kinds: [o.kind] })
  }
  return out
}

// Each finish belongs to this scan only. Never cache a user's texture globally.
function finish(sample, floor) {
  if (!sample) return null
  const texture = (pixels) => {
    const tex = new THREE.DataTexture(new Uint8Array(pixels.buffer), sample.n, sample.n)
    tex.flipY = true
    tex.generateMipmaps = true
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.anisotropy = 4
    tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping
    tex.repeat.setScalar(1 / sample.size)
    tex.needsUpdate = true
    return tex
  }
  const map = texture(sample.color)
  map.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshStandardMaterial({
    map, roughness: 1, roughnessMap: texture(sample.rough),
    ...(sample.normal ? {
      normalMap: texture(sample.normal),
      normalScale: new THREE.Vector2(1,1).multiplyScalar(floor ? .45 : .16),
    } : { bumpMap: map, bumpScale: floor ? .0012 : .00045 }),
  })
}

function buildWall(room, name, items, paint) {
  const W = WALLS[name](room)
  const H = room.height
  const g = new THREE.Group()
  // A wall no photo measured is drawn as a ghost, so nobody mistakes a guess for a measurement.
  const guessed = room.assumed && room.assumed[name]
  const wallMat = guessed ? mat(room.wallColor, { transparent: true, opacity: 0.32, depthWrite: false }) : paint || mat(room.wallColor)
  const capMat = mat(darker(room.wallColor, 0.12))
  // Local u: distance from the wall's left end as seen from inside.
  const toLocal = (u) => (W.flip ? W.len - (u - W.u0) : u - W.u0)
  const holes = mergeIntervals(
    items.filter((i) => i.kind === 'window' || i.kind === 'door' || i.kind === 'glazing').map((i) => {
      const a = toLocal(i.u0), b = toLocal(i.u1)
      return { u0: Math.max(0.02, Math.min(a, b)), u1: Math.min(W.len - 0.02, Math.max(a, b)), v0: i.v0, v1: i.v1, kind: i.kind }
    })
  )
  const piece = (u0, u1, v0, v1) => {
    if (u1 - u0 < 0.005 || v1 - v0 < 0.005) return
    const m = box(u1 - u0, v1 - v0, T, wallMat, (u0 + u1) / 2, (v0 + v1) / 2, -T / 2)
    if (paint && !guessed) {
      // Project UVs in metres across the entire wall, including pieces above openings.
      const { uv, position } = m.geometry.attributes
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, position.getX(i) + m.position.x, position.getY(i) + m.position.y)
    }
    m.castShadow = false // keep the inside of the model evenly lit
    g.add(m)
  }
  let u = 0
  for (const hl of holes) {
    piece(u, hl.u0, 0, H)
    piece(hl.u0, hl.u1, 0, hl.v0)
    piece(hl.u0, hl.u1, hl.v1, H)
    u = hl.u1
  }
  piece(u, W.len, 0, H)
  // Dark cap on top, the cut line of a section model.
  g.add(box(W.len + T * 2, 0.012, T, capMat, W.len / 2, H + 0.006, -T / 2))
  // Baseboard, broken at doors.
  const base = mat(lighter(room.wallColor, 0.35))
  let bu = 0
  for (const hl of holes.filter((h) => h.v0 < 0.05)) {
    if (hl.u0 - bu > 0.02) g.add(box(hl.u0 - bu, 0.09, 0.015, base, (bu + hl.u0) / 2, 0.045, 0.0075))
    bu = hl.u1
  }
  if (W.len - bu > 0.02) g.add(box(W.len - bu, 0.09, 0.015, base, (bu + W.len) / 2, 0.045, 0.0075))

  // A narrow contact shadow belongs to the wall, so it vanishes with the cutaway.
  const strip = new THREE.PlaneGeometry(W.len, .16)
  const shadow = new THREE.MeshBasicMaterial({
    color: 0x241912, transparent: true, depthWrite: false, vertexColors: true,
  })
  strip.setAttribute('color', new THREE.Float32BufferAttribute([
    1,1,1,.23, 1,1,1,.23, 1,1,1,0, 1,1,1,0,
  ], 4))
  const edge = new THREE.Mesh(strip, shadow)
  edge.rotation.x = -Math.PI / 2
  edge.position.set(W.len / 2, .001, .08)
  edge.userData.noPick = true
  edge.userData.dispose = () => shadow.dispose()
  g.add(edge)

  // Openings and things on the wall.
  for (const it of items) {
    const a = toLocal(it.u0), b = toLocal(it.u1)
    const u0 = Math.min(a, b), u1 = Math.max(a, b)
    const piece = WALL_ITEM[it.kind]
    if (piece) {
      const m = piece(u1 - u0, it.v1 - it.v0, it, room, (u) => toLocal(u) - (u0 + u1) / 2)
      m.position.set((u0 + u1) / 2, it.v0, 0)
      m.userData.item = it
      g.add(m)
    }
  }

  // A measured shelving system on this wall.
  for (const sys of (room.wallSystems || []).filter((x) => x.wall === name)) g.add(buildSystem(sys, toLocal))

  g.position.set(W.origin[0], 0, W.origin[1])
  g.rotation.y = W.ang
  g.userData.wall = name
  g.userData.outward = new THREE.Vector3(W.outward[0], 0, W.outward[1])
  const mid = new THREE.Vector3(W.origin[0], H / 2, W.origin[1])
  // center of the wall in room coordinates
  if (name === 'front' || name === 'back') mid.x = (room.x0 + room.x1) / 2
  else mid.z = (room.z0 + room.z1) / 2
  g.userData.center = mid
  return g
}

// Wall-mounted shelving: aluminium rails, boards with upturned ends, floating desks, drawer units,
// and the books standing on the boards. Everything comes from the wall's orthophoto.
function buildSystem(sys, toLocal) {
  const g = new THREE.Group()
  const board = mat(sys.color)
  const edge = mat(darker(sys.color, 0.1))
  const rail = mat('#9A9C9B', { metalness: 0.35, roughness: 0.5 })
  const L = (u0, u1) => { const a = toLocal(u0), b = toLocal(u1); return [Math.min(a, b), Math.max(a, b)] }
  for (const r of sys.rails) {
    const x = toLocal(r.u)
    g.add(box(0.03, r.y1 - r.y0, 0.012, rail, x, (r.y0 + r.y1) / 2, 0.006))
  }
  const D = 0.3
  for (const sh of sys.shelves) {
    const [a, b] = L(sh.u0, sh.u1)
    g.add(box(b - a, 0.018, D, board, (a + b) / 2, sh.y - 0.009, D / 2 + 0.012))
    // Upturned ends, as on rail shelving.
    for (const x of [a + 0.006, b - 0.006]) g.add(box(0.012, 0.09, D * 0.8, edge, x, sh.y + 0.045, D * 0.4 + 0.012))
  }
  for (const d of sys.desks) {
    const [a, b] = L(d.u0, d.u1)
    g.add(box(b - a, 0.025, 0.6, board, (a + b) / 2, d.y - 0.0125, 0.312))
    g.add(box(b - a, 0.05, 0.02, edge, (a + b) / 2, d.y - 0.05, 0.6))
  }
  const front = mat(lighter(sys.color, 0.1))
  for (const k of sys.drawers) {
    const [a, b] = L(k.u0, k.u1)
    const h = k.y1 - k.y0
    g.add(box(b - a, h, 0.55, board, (a + b) / 2, k.y0 + h / 2, 0.3))
    const n = Math.max(1, Math.round(h / 0.22))
    for (let i = 0; i < n; i++) {
      const y = k.y0 + (h * (i + 0.5)) / n
      g.add(box(b - a - 0.02, h / n - 0.012, 0.01, front, (a + b) / 2, y, 0.58))
      g.add(box(Math.min(0.16, (b - a) * 0.4), 0.012, 0.012, mat('#3A3C3B'), (a + b) / 2, y + h / n / 2 - 0.03, 0.592))
    }
  }
  for (const bk of sys.books) {
    const [a, b] = L(bk.u0, bk.u1)
    const c = mat(bk.color), c2 = mat(darker(bk.color, 0.15))
    // Split long runs into volumes of uneven width, so a row reads as books.
    let x = a, i = 0
    while (x < b - 0.01) {
      const w = Math.min(b - x, 0.03 + ((i * 37) % 7) * 0.012)
      const h = bk.h * (0.82 + ((i * 53) % 5) * 0.045)
      g.add(box(w - 0.003, h, 0.2, i % 3 === 1 ? c2 : c, x + w / 2, bk.y + h / 2, 0.13))
      x += w
      i++
    }
  }
  return g
}

// Wall items are built with their bottom center at the origin, interior face at z = 0.
const WALL_ITEM = {
  // A glazed wall or window with its measured bars: steel partition, curtain wall, shop front.
  glazing(w, h, it, room, local) {
    const g = new THREE.Group()
    const f = mat(it.color || '#2B2D2C', { metalness: 0.68, roughness: 0.31 })
    const t = 0.05
    g.add(box(w, t, T + 0.02, f, 0, t / 2, -T / 2))
    g.add(box(w, t, T + 0.02, f, 0, h - t / 2, -T / 2))
    g.add(box(t, h, T + 0.02, f, -w / 2 + t / 2, h / 2, -T / 2))
    g.add(box(t, h, T + 0.02, f, w / 2 - t / 2, h / 2, -T / 2))
    for (const u of it.mullions || []) g.add(box(0.03, h - t * 2, 0.045, f, local(u), h / 2, -T / 2))
    for (const v of it.transoms || []) g.add(box(w - t * 2, 0.03, 0.045, f, 0, v - it.v0, -T / 2))
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - t * 2, h - t * 2), GLASS())
    glass.position.set(0, h / 2, -T / 2)
    glass.renderOrder = 2
    g.add(glass)
    if (it.door) {
      // The door leaf: a heavier frame and a long pull.
      const a = local(it.door[0]), b = local(it.door[1])
      g.add(box(0.045, Math.min(h, 2.3), 0.06, f, a, Math.min(h, 2.3) / 2, -T / 2))
      g.add(box(0.045, Math.min(h, 2.3), 0.06, f, b, Math.min(h, 2.3) / 2, -T / 2))
      g.add(box(0.025, 0.9, 0.025, f, b - 0.12, 1.05, 0.02))
    }
    return g
  },
  window(w, h) {
    const g = new THREE.Group()
    const f = FRAME()
    const t = 0.05
    g.add(box(w, t, T + 0.02, f, 0, t / 2, -T / 2))
    g.add(box(w, t, T + 0.02, f, 0, h - t / 2, -T / 2))
    g.add(box(t, h, T + 0.02, f, -w / 2 + t / 2, h / 2, -T / 2))
    g.add(box(t, h, T + 0.02, f, w / 2 - t / 2, h / 2, -T / 2))
    // Mullions: one per ~0.9 m of width, one transom at two thirds up.
    const n = Math.max(1, Math.round(w / 0.9))
    for (let i = 1; i < n; i++) g.add(box(0.035, h - t * 2, 0.04, f, -w / 2 + (w * i) / n, h / 2, -T / 2))
    if (h > 1.1) g.add(box(w - t * 2, 0.035, 0.04, f, 0, h * 0.66, -T / 2))
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - t * 2, h - t * 2), GLASS())
    glass.position.set(0, h / 2, -T / 2)
    glass.renderOrder = 2
    g.add(glass)
    g.add(box(w + 0.1, 0.03, 0.12, f, 0, -0.015, 0.04)) // sill
    return g
  },
  door(w, h, it, room) {
    const g = new THREE.Group()
    const f = FRAME()
    const panel = mat(mix(room.wallColor, '#D9D3C8', 0.6))
    g.add(box(w - 0.08, h - 0.04, 0.04, panel, 0, (h - 0.04) / 2, -T + 0.03))
    g.add(box(0.05, h, 0.03, f, -w / 2 + 0.025, h / 2, 0.012))
    g.add(box(0.05, h, 0.03, f, w / 2 - 0.025, h / 2, 0.012))
    g.add(box(w, 0.05, 0.03, f, 0, h - 0.025, 0.012))
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), mat('#8E8A84', { metalness: 0.5, roughness: 0.4 }))
    knob.position.set(w / 2 - 0.12, 1.0, -T + 0.07)
    g.add(knob)
    return g
  },
  art(w, h, it) {
    const g = new THREE.Group()
    g.add(box(w, h, 0.03, mat('#3B3530'), 0, h / 2, 0.015))
    g.add(box(w - 0.06, h - 0.06, 0.01, mat(lighter(it.color, 0.2)), 0, h / 2, 0.032))
    return g
  },
  mirror(w, h) {
    const g = new THREE.Group()
    g.add(box(w, h, 0.025, mat('#B9B3A8'), 0, h / 2, 0.0125))
    g.add(box(w - 0.05, h - 0.05, 0.008, mat('#D7E1E5', { roughness: 0.15, metalness: 0.3 }), 0, h / 2, 0.028))
    return g
  },
  tv(w, h) {
    const g = new THREE.Group()
    g.add(box(w, h, 0.045, mat('#222425', { roughness: 0.35 }), 0, h / 2, 0.03))
    g.add(box(w - 0.05, h - 0.05, 0.004, mat('#3B4652', { roughness: 0.2 }), 0, h / 2, 0.054))
    return g
  },
  radiator(w, h, it) {
    const g = new THREE.Group()
    const m = mat(lighter(it.color, 0.3))
    const n = Math.max(4, Math.round(w / 0.07))
    for (let i = 0; i < n; i++) g.add(box(w / n - 0.012, h, 0.08, m, -w / 2 + (w * (i + 0.5)) / n, h / 2, 0.06))
    return g
  },
  curtain(w, h, it) {
    // Pleats: alternating shallow boxes.
    const g = new THREE.Group()
    const m = mat(it.color)
    const m2 = mat(darker(it.color, 0.1))
    const n = Math.max(3, Math.round(w / 0.12))
    for (let i = 0; i < n; i++) g.add(box(w / n + 0.01, h, 0.05, i % 2 ? m2 : m, -w / 2 + (w * (i + 0.5)) / n, h / 2, 0.06 + (i % 2) * 0.03))
    g.add(cyl(0.012, 0.012, w + 0.2, mat('#6F6A63', { metalness: 0.4 }), 0, h + 0.03, 0.08).rotateZ(Math.PI / 2))
    return g
  },
}

// ---------- floor objects ----------
// Built with the front facing +Z, centered on the origin, standing on y = 0.
const FLOOR_ITEM = {
  sofa(o, c) {
    const g = new THREE.Group()
    const m = mat(c), m2 = mat(darker(c, 0.08))
    const arm = Math.min(0.18, o.w * 0.1)
    g.add(box(o.w, 0.2, o.d, m2, 0, 0.16, 0))
    g.add(box(o.w - arm * 2, 0.16, o.d - 0.22, m, 0, 0.34, 0.08))
    g.add(box(o.w, o.h - 0.06, 0.22, m, 0, (o.h - 0.06) / 2 + 0.06, -o.d / 2 + 0.11))
    g.add(box(arm, 0.58, o.d, m, -o.w / 2 + arm / 2, 0.35, 0))
    g.add(box(arm, 0.58, o.d, m, o.w / 2 - arm / 2, 0.35, 0))
    return g
  },
  armchair(o, c) {
    return FLOOR_ITEM.sofa({ ...o, w: Math.max(o.w, 0.6) }, c)
  },
  chair(o, c) {
    const g = new THREE.Group()
    const m = mat(c), leg = mat(darker(c, 0.3))
    const s = Math.min(o.w, 0.5)
    g.add(box(s, 0.05, s, m, 0, 0.45, 0))
    g.add(box(s, o.h - 0.47, 0.04, m, 0, 0.47 + (o.h - 0.47) / 2, -s / 2 + 0.02))
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(box(0.035, 0.43, 0.035, leg, (x * (s - 0.05)) / 2, 0.215, (z * (s - 0.05)) / 2))
    return g
  },
  pouf(o, c) {
    const g = new THREE.Group()
    g.add(cyl(o.w / 2, o.w / 2, o.h, mat(c), 0, o.h / 2, 0, 12))
    return g
  },
  bed(o, c) {
    const g = new THREE.Group()
    const frame = mat(darker(c, 0.15)), sheet = mat(lighter(c, 0.45)), pillow = mat('#F3F1EC')
    g.add(box(o.w, 0.3, o.d, frame, 0, 0.15, 0))
    g.add(box(o.w - 0.06, 0.2, o.d - 0.08, sheet, 0, 0.4, 0.02))
    g.add(box(o.w, Math.max(o.h, 0.8), 0.07, frame, 0, Math.max(o.h, 0.8) / 2, -o.d / 2 + 0.035))
    const pw = o.w > 1.3 ? (o.w - 0.2) / 2 : o.w - 0.2
    for (let i = 0; i < (o.w > 1.3 ? 2 : 1); i++) g.add(box(pw - 0.06, 0.1, 0.36, pillow, o.w > 1.3 ? (i ? 1 : -1) * (pw / 2 + 0.03) : 0, 0.55, -o.d / 2 + 0.3))
    g.add(box(o.w - 0.04, 0.05, o.d * 0.45, mat(c), 0, 0.52, o.d * 0.25))
    return g
  },
  table(o, c) {
    const g = new THREE.Group()
    const m = mat(c), leg = mat(darker(c, 0.2))
    g.add(box(o.w, 0.04, o.d, m, 0, o.h - 0.02, 0))
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(box(0.05, o.h - 0.04, 0.05, leg, x * (o.w / 2 - 0.06), (o.h - 0.04) / 2, z * (o.d / 2 - 0.06)))
    return g
  },
  coffee(o, c) { return FLOOR_ITEM.table(o, c) },
  desk(o, c) { return FLOOR_ITEM.table(o, c) },
  counter(o, c) {
    const g = new THREE.Group()
    g.add(box(o.w, o.h - 0.04, o.d - 0.03, mat(c), 0, (o.h - 0.04) / 2, 0.015))
    g.add(box(o.w + 0.02, 0.04, o.d, mat(lighter(c, 0.35)), 0, o.h - 0.02, 0))
    return g
  },
  storage(o, c) {
    const g = new THREE.Group()
    const m = mat(c), line = mat(darker(c, 0.25))
    g.add(box(o.w, o.h - 0.06, o.d, m, 0, (o.h - 0.06) / 2 + 0.06, 0))
    g.add(box(o.w - 0.04, 0.06, o.d - 0.04, line, 0, 0.03, 0))
    const n = Math.max(1, Math.round(o.w / 0.5))
    for (let i = 1; i < n; i++) g.add(box(0.01, o.h - 0.12, 0.004, line, -o.w / 2 + (o.w * i) / n, o.h / 2 + 0.03, o.d / 2 + 0.002))
    return g
  },
  shelf(o, c) {
    const g = new THREE.Group()
    const m = mat(c)
    const t = 0.025
    g.add(box(t, o.h, o.d, m, -o.w / 2 + t / 2, o.h / 2, 0))
    g.add(box(t, o.h, o.d, m, o.w / 2 - t / 2, o.h / 2, 0))
    g.add(box(o.w, o.h, 0.012, mat(darker(c, 0.08)), 0, o.h / 2, -o.d / 2 + 0.006))
    const n = Math.max(2, Math.round(o.h / 0.36))
    // Boards only: what sits on them doesn't matter for fit.
    for (let i = 0; i <= n; i++) g.add(box(o.w - t * 2, t, o.d, m, 0, (o.h - t) * (i / n) + t / 2, 0))
    return g
  },
  plant(o) {
    const g = new THREE.Group()
    const pot = Math.min(0.32, o.w * 0.6)
    g.add(cyl(pot / 2, pot * 0.38, pot * 0.9, mat('#D8D2C7'), 0, pot * 0.45, 0, 10))
    const leaves = mat('#7C9070')
    const r = Math.max(0.18, o.w / 2)
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), leaves)
    crown.position.set(0, Math.max(o.h - r, pot + r * 0.7), 0)
    crown.scale.set(1, Math.max(1, (o.h - pot) / (2 * r)) * 0.9, 1)
    crown.castShadow = true
    g.add(crown)
    return g
  },
  lamp(o) {
    const g = new THREE.Group()
    const metal = mat('#55524D', { metalness: 0.4, roughness: 0.5 })
    g.add(cyl(0.13, 0.15, 0.03, metal, 0, 0.015, 0, 12))
    g.add(cyl(0.012, 0.012, o.h - 0.3, metal, 0, (o.h - 0.3) / 2, 0, 6))
    g.add(cyl(0.12, 0.2, 0.3, mat('#F1ECE1', { emissive: '#3a3020' }), 0, o.h - 0.15, 0, 12))
    return g
  },
  appliance(o, c) {
    const g = new THREE.Group()
    g.add(box(o.w, o.h, o.d, mat(lighter(c, 0.2)), 0, o.h / 2, 0))
    g.add(box(o.w - 0.04, 0.008, 0.004, mat(darker(c, 0.3)), 0, o.h * 0.62, o.d / 2 + 0.002))
    return g
  },
  fireplace(o, c) {
    const g = new THREE.Group()
    g.add(box(o.w, o.h, o.d, mat(lighter(c, 0.2)), 0, o.h / 2, 0))
    g.add(box(o.w * 0.55, o.h * 0.55, 0.02, mat('#2A2826'), 0, o.h * 0.3, o.d / 2 + 0.005))
    return g
  },
  fixture(o, c) {
    const g = new THREE.Group()
    g.add(box(o.w, o.h, o.d, mat(lighter(c, 0.4)), 0, o.h / 2, 0))
    return g
  },
  rug(o, c) {
    const g = new THREE.Group()
    const m = box(o.w, 0.012, o.d, mat(c), 0, 0.006, 0)
    m.castShadow = false
    g.add(m)
    return g
  },
}

function fallbackFloor(room) {
  const W = room.x1 - room.x0, D = room.z1 - room.z0
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const ctx = c.getContext('2d')
  ctx.fillStyle = room.floorColor
  ctx.fillRect(0, 0, 512, 512)
  if (room.floorWood) {
    // Faint board joints, one board every 18 cm.
    ctx.strokeStyle = 'rgba(40,28,16,0.16)'
    ctx.lineWidth = 2
    for (let i = 0; i < 512; i += 512 / (1.44 / 0.18)) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke() }
    for (let k = 0; k < 18; k++) {
      const x = Math.floor(Math.random() * 8) * (512 / 8), y = Math.random() * 512
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 512 / 8, y); ctx.stroke()
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(W / 1.44, D / 1.44)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.set((room.x0 + room.x1) / 2, 0, (room.z0 + room.z1) / 2)
  floor.receiveShadow = true
  floor.userData.floor = true
  // Slab edge, so the model reads as a cut section.
  const slab = box(W + T * 2, 0.12, D + T * 2, mat(darker(room.wallColor, 0.2)), floor.position.x, -0.061, floor.position.z)
  slab.castShadow = false
  const g = new THREE.Group()
  g.add(floor, slab)
  g.userData.dispose = () => { tex.dispose(); floor.material.dispose() }
  return g
}

// Build the whole room. `existing` controls the furniture already there.
function texturedFloor(room, material, crosswise) {
  const g = new THREE.Group()
  const W = room.x1 - room.x0, D = room.z1 - room.z0
  const x = (room.x0 + room.x1) / 2, z = (room.z0 + room.z1) / 2
  const slab = box(W + 2*T, .12, D + 2*T, mat(darker(room.wallColor, .3)), x, -.062, z)
  slab.castShadow = false
  g.add(slab)
  const span = crosswise ? D : W, length = crosswise ? W : D
  const boards = room.floorWood ? Math.max(1, Math.round(span / .15)) : 1
  const width = span / boards
  const deck = new THREE.Group()
  deck.position.set(x, 0, z)
  if (crosswise) deck.rotation.y = Math.PI / 2
  g.add(deck)
  for (let j=0; j<boards; j++) {
    const geo = new THREE.PlaneGeometry(width - (boards > 1 ? .001 : 0), length)
    const { uv, position } = geo.attributes
    for (let i=0; i<uv.count; i++) {
      uv.setXY(i, position.getX(i) + j*.371, position.getY(i) + j*.717)
    }
    const board = new THREE.Mesh(geo, material)
    board.rotation.x = -Math.PI/2
    board.position.set(width*(j+.5) - span/2, 0, 0)
    board.receiveShadow = true
    board.userData.floor = true
    deck.add(board)
  }
  return g
}

export function buildRoom(room, surfaces = null, study = null) {
  if (study) room = { ...room, items: [], wallSystems: [], wallItems:room.wallItems.filter(i=>['glazing','door','window'].includes(i.kind)).map(i=>{
    if(i.wall==='right' && i.kind==='glazing')return {...i,door:[i.u0,i.mullions[1]??i.u0+.9]}
    if(i.wall==='left' && i.kind==='glazing')return {...i,transoms:[.51,1.64,2.49]}
    return i
  }) }
  const g = new THREE.Group()
  const paint = finish(surfaces?.wall, false), floor = finish(surfaces?.floor, true)
  g.add(floor ? texturedFloor(room, floor, surfaces.floor.crosswise) : fallbackFloor(room))
  g.userData.dispose = () => {
    for (const material of [paint, floor]) if (material) {
      material.map.dispose()
      material.roughnessMap.dispose()
      material.normalMap?.dispose()
      material.dispose()
    }
  }
  const walls = []
  for (const name of ['front', 'right', 'back', 'left']) {
    const w = buildWall(room, name, room.wallItems.filter((i) => i.wall === name), paint)
    walls.push(w)
    g.add(w)
  }
  const furniture = new THREE.Group()
  for (const o of room.items) {
    const make = FLOOR_ITEM[o.kind]
    if (!make) continue
    const m = make(o, o.color || '#BDB6AA')
    m.position.set(o.x, 0, o.z)
    m.rotation.y = o.rot || 0
    m.userData.existing = o
    furniture.add(m)
  }
  g.add(furniture)
  if (study) installStudy(g,room,walls,study)
  g.userData.walls = walls
  return g
}

export function disposeRoom(g) {
  g.userData.studyDispose?.()
  g.traverse((o) => {
    if (o.geometry) o.geometry.dispose()
    if (o.userData.dispose) o.userData.dispose()
  })
}

// The generic room shown before the scan is solved: a chalk outline box.
export function genericBox(room = { x0: -2, x1: 2, z0: -2, z1: 2, height: 2.6 }) {
  const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(room.x1 - room.x0, room.height, room.z1 - room.z0))
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#1F4CC9', transparent: true, opacity: 0.8 }))
  lines.position.set((room.x0 + room.x1) / 2, room.height / 2, (room.z0 + room.z1) / 2)
  return lines
}
