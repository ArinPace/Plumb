// The scanned room as an architect's study model: a box with real openings, and simple
// polygon stand-ins for what is already in it. Optional scan-derived surface maps.
import { viewKey } from './scanFinishes.js'
import { cushionGeometry, installStudy } from './study.js'
import * as THREE from 'three'
import { mix } from './color.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { buildExterior, paneMask } from './exterior.js'

const T = 0.08 // wall thickness, built outside the room
const mats = new Map()
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts)
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, ...opts }))
  return mats.get(key)
}
// Float glass: light passes through (the street behind shows), with Fresnel reflections and a
// faint green body tint, strongest where you look along the pane.
let glassMat = null
const GLASS = () => glassMat || (glassMat = new THREE.MeshPhysicalMaterial({
  color: '#f4faf7', roughness: 0.03, metalness: 0, transmission: 1, thickness: 0.012, ior: 1.52,
  attenuationColor: '#cfe3da', attenuationDistance: 0.35, specularIntensity: 1, envMapIntensity: 1.4,
  side: THREE.DoubleSide,
}))
const FRAME = () => mat('#F4F3EF', { roughness: 0.55, flatShading: false })

// A softened edge catches light the way a real frame or sill does.
function rbox(w, h, d, m, x = 0, y = 0, z = 0, r = 0.004) {
  const rr = Math.min(r, w / 2.2, h / 2.2, d / 2.2)
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(Math.max(w, 0.002), Math.max(h, 0.002), Math.max(d, 0.002), 2, rr), m)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

// An insulated glass unit: one transmissive pane, the stencil mask that lets the street show
// through it, and the dark spacer bar visible just inside the frame on both faces.
function glassUnit(w, h, z) {
  const g = new THREE.Group()
  if (w < 0.02 || h < 0.02) return g
  const geo = new THREE.PlaneGeometry(w, h)
  const pane = new THREE.Mesh(geo, GLASS())
  pane.renderOrder = 3
  pane.userData.noAO = true
  pane.material.castShadow = false
  pane.castShadow = false
  g.add(pane, paneMask(geo))
  const sp = mat('#5b5f61', { roughness: 0.5, metalness: 0.4 })
  const s = 0.008
  for (const side of [-1, 1]) {
    g.add(box(w, s, 0.003, sp, 0, h / 2 - s / 2, side * 0.007))
    g.add(box(w, s, 0.003, sp, 0, -h / 2 + s / 2, side * 0.007))
    g.add(box(s, h, 0.003, sp, w / 2 - s / 2, 0, side * 0.007))
    g.add(box(s, h, 0.003, sp, -w / 2 + s / 2, 0, side * 0.007))
  }
  g.position.z = z
  return g
}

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

function buildWall(room, name, items, paint, views) {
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
    m.castShadow = !guessed && items.some(it => it.kind === 'window' || it.kind === 'glazing')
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
  // Skirting: a 90 mm board with a softened top edge, broken at doors.
  const base = mat(lighter(room.wallColor, 0.35), { flatShading: false, roughness: 0.45 })
  const runs = []
  let bu = 0
  for (const hl of holes.filter((h) => h.v0 < 0.05)) {
    if (hl.u0 - bu > 0.02) runs.push([bu, hl.u0])
    bu = hl.u1
  }
  if (W.len - bu > 0.02) runs.push([bu, W.len])
  for (const [a, b] of runs) g.add(rbox(b - a, 0.09, 0.016, base, (a + b) / 2, 0.045, 0.008, 0.005))

  // Sockets every couple of metres along the skirting and a switch by each door, on measured walls.
  if (!guessed) {
    const plate = mat('#F3F2EE', { roughness: 0.35, flatShading: false })
    const slot = mat('#2a2b2c')
    const socket = (x, y) => {
      g.add(rbox(0.075, 0.12, 0.007, plate, x, y, 0.0035, 0.004))
      for (const dy of [-0.025, 0.025]) {
        g.add(box(0.004, 0.012, 0.002, slot, x - 0.008, y + dy, 0.0075), box(0.004, 0.012, 0.002, slot, x + 0.008, y + dy, 0.0075))
      }
    }
    for (const [a, b] of runs) {
      const n = Math.floor((b - a - 0.6) / 2.4)
      for (let i = 0; i <= n && b - a > 1.2; i++) socket(a + 0.6 + i * 2.4, 0.3)
    }
    for (const it of items.filter((i) => i.kind === 'door' || (i.kind === 'glazing' && i.door))) {
      const a = toLocal(it.u0), b = toLocal(it.u1)
      const x = Math.max(a, b) + 0.16
      if (x < W.len - 0.1 && !holes.some((h) => x > h.u0 - 0.05 && x < h.u1 + 0.05)) {
        g.add(rbox(0.085, 0.085, 0.008, plate, x, 1.1, 0.004, 0.004))
        g.add(rbox(0.03, 0.045, 0.006, plate, x, 1.1, 0.011, 0.003))
      }
    }
  }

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
      const view = views?.[viewKey(it)]
      if (view) {
        const map = new THREE.CanvasTexture(view.canvas)
        map.colorSpace = THREE.SRGBColorSpace
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(u1-u0,it.v1-it.v0),
          new THREE.MeshStandardMaterial({color:0x000000,emissive:0xffffff,emissiveMap:map,emissiveIntensity:.88}))
        plate.material.castShadow=false
        plate.position.set(0,(it.v1-it.v0)/2,-T-.004)
        plate.userData.noPick=true
        plate.userData.dispose=()=>{map.dispose();plate.material.dispose()}
        m.add(plate)
      }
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
    const f = mat(it.color || '#2B2D2C', { metalness: 0.68, roughness: 0.31, flatShading: false })
    const t = 0.05, D = T + 0.02, z = -T / 2
    // Perimeter frame in a slightly deeper section than the bars.
    g.add(rbox(w, t, D, f, 0, t / 2, z), rbox(w, t, D, f, 0, h - t / 2, z))
    g.add(rbox(t, h, D, f, -w / 2 + t / 2, h / 2, z), rbox(t, h, D, f, w / 2 - t / 2, h / 2, z))
    // T-section bars: a 30 mm face on each side of the glass, with a narrow web between.
    const xs = (it.mullions || []).map(local).sort((a, b) => a - b)
    const ys = (it.transoms || []).map((v) => v - it.v0).filter((v) => v > t && v < h - t).sort((a, b) => a - b)
    for (const x of xs) for (const side of [-1, 1]) g.add(rbox(0.03, h - t * 2, 0.018, f, x, h / 2, z + side * 0.016, 0.003))
    for (const y of ys) for (const side of [-1, 1]) g.add(rbox(w - t * 2, 0.03, 0.018, f, 0, y, z + side * 0.016, 0.003))
    // One glass unit per bay, so the spacer bars outline every light like real glazing.
    const cx = [-w / 2 + t, ...xs, w / 2 - t], cy = [t, ...ys, h - t]
    for (let i = 0; i + 1 < cx.length; i++) for (let j = 0; j + 1 < cy.length; j++) {
      const a = cx[i] + (i ? 0.015 : 0), b = cx[i + 1] - (i + 2 < cx.length ? 0.015 : 0)
      const c = cy[j] + (j ? 0.015 : 0), d = cy[j + 1] - (j + 2 < cy.length ? 0.015 : 0)
      const u = glassUnit(b - a, d - c, z)
      u.position.set((a + b) / 2, (c + d) / 2, z)
      g.add(u)
    }
    if (it.door) {
      // The door leaf: heavier stiles, a threshold and a long bar pull on standoffs.
      const a = local(it.door[0]), b = local(it.door[1])
      const dh = Math.min(h, 2.3)
      g.add(rbox(0.05, dh, 0.065, f, a, dh / 2, z), rbox(0.05, dh, 0.065, f, b, dh / 2, z))
      g.add(rbox(Math.abs(b - a), 0.012, 0.12, mat('#7d7f80', { metalness: 0.7, roughness: 0.35 }), (a + b) / 2, 0.006, z))
      const pull = mat('#1d1e1f', { metalness: 0.8, roughness: 0.25, flatShading: false })
      const px = b - Math.sign(b - a) * 0.11
      g.add(cyl(0.013, 0.013, 0.95, pull, px, 1.05, 0.06, 14))
      for (const y of [0.66, 1.44]) g.add(cyl(0.008, 0.008, 0.05, pull, px, y, 0.03, 8).rotateX(Math.PI / 2))
    }
    return g
  },
  window(w, h) {
    const g = new THREE.Group()
    const f = FRAME()
    const t = 0.06, z = -T / 2, D = 0.07
    // Outer frame, then a sash set 8 mm inside it, then glazing beads holding each glass unit.
    g.add(rbox(w, t, D, f, 0, t / 2, z), rbox(w, t, D, f, 0, h - t / 2, z))
    g.add(rbox(t, h, D, f, -w / 2 + t / 2, h / 2, z), rbox(t, h, D, f, w / 2 - t / 2, h / 2, z))
    const n = Math.max(1, Math.round(w / 0.9))
    const sw = (w - t * 2) / n, sh = h - t * 2, s = 0.045
    const hasTransom = h > 1.4
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + t + i * sw
      const cx = x0 + sw / 2
      // Sash stiles and rails.
      g.add(rbox(sw - 0.008, s, 0.05, f, cx, t + s / 2, z + 0.006), rbox(sw - 0.008, s, 0.05, f, cx, h - t - s / 2, z + 0.006))
      g.add(rbox(s, sh, 0.05, f, x0 + s / 2 + 0.004, h / 2, z + 0.006), rbox(s, sh, 0.05, f, x0 + sw - s / 2 - 0.004, h / 2, z + 0.006))
      const ty = hasTransom ? h * 0.72 : null
      if (ty) g.add(rbox(sw - s * 2, 0.04, 0.05, f, cx, ty, z + 0.006))
      const gw = sw - s * 2 - 0.012
      const parts = ty ? [[t + s, ty - 0.02], [ty + 0.02, h - t - s]] : [[t + s, h - t - s]]
      for (const [y0, y1] of parts) {
        const u = glassUnit(gw, y1 - y0, z)
        u.position.set(cx, (y0 + y1) / 2, z)
        g.add(u)
        // Glazing beads on the room side.
        const b = 0.012
        g.add(box(gw, b, 0.014, f, cx, y0 + b / 2, z + 0.017), box(gw, b, 0.014, f, cx, y1 - b / 2, z + 0.017))
        g.add(box(b, y1 - y0, 0.014, f, cx - gw / 2 + b / 2, (y0 + y1) / 2, z + 0.017), box(b, y1 - y0, 0.014, f, cx + gw / 2 - b / 2, (y0 + y1) / 2, z + 0.017))
      }
      // A lever handle on alternate sashes.
      if (i % 2 === 0) {
        const hm = mat('#c9c8c3', { metalness: 0.85, roughness: 0.3, flatShading: false })
        const hx = x0 + sw - s / 2 - 0.004
        g.add(rbox(0.03, 0.07, 0.012, hm, hx, h * 0.45, z + 0.038, 0.004))
        g.add(rbox(0.014, 0.11, 0.014, hm, hx, h * 0.45 - 0.05, z + 0.05, 0.005))
      }
    }
    // Interior sill board with a rounded nosing, and the sloped stone sill outside with a drip.
    g.add(rbox(w + 0.1, 0.025, 0.11 + T / 2, mat('#EFEDE7', { roughness: 0.4, flatShading: false }), 0, -0.0125, 0.055 - T / 4, 0.008))
    const out = rbox(w + 0.08, 0.04, 0.09, mat('#C9C5BC', { roughness: 0.75, flatShading: false }), 0, -0.03, -T - 0.035, 0.006)
    out.rotation.x = -0.12
    g.add(out)
    return g
  },
  door(w, h, it, room) {
    const g = new THREE.Group()
    const f = FRAME()
    const panel = mat(mix(room.wallColor, '#D9D3C8', 0.6), { flatShading: false, roughness: 0.5 })
    const inset = mat(darker(mix(room.wallColor, '#D9D3C8', 0.6), 0.06), { flatShading: false, roughness: 0.5 })
    // Leaf with two recessed panels.
    const lw = w - 0.08, lh = h - 0.04, lz = -T + 0.03
    g.add(rbox(lw, lh, 0.04, panel, 0, lh / 2, lz, 0.003))
    const pw = lw - 0.24
    g.add(rbox(pw, lh * 0.36, 0.008, inset, 0, lh * 0.25, lz + 0.022, 0.006))
    g.add(rbox(pw, lh * 0.4, 0.008, inset, 0, lh * 0.7, lz + 0.022, 0.006))
    // Architrave around the opening, proud of the wall with softened edges.
    const a = 0.07
    g.add(rbox(a, h + a, 0.018, f, -w / 2 - a / 2 + 0.01, (h + a) / 2, 0.009, 0.005))
    g.add(rbox(a, h + a, 0.018, f, w / 2 + a / 2 - 0.01, (h + a) / 2, 0.009, 0.005))
    g.add(rbox(w + a * 2 - 0.02, a, 0.018, f, 0, h + a / 2, 0.009, 0.005))
    // Lining inside the reveal.
    g.add(box(0.012, h, T, f, -w / 2 + 0.006, h / 2, -T / 2), box(0.012, h, T, f, w / 2 - 0.006, h / 2, -T / 2), box(w, 0.012, T, f, 0, h - 0.006, -T / 2))
    // Lever on a round rose, and three hinges on the other stile.
    const steel = mat('#B9B7B1', { metalness: 0.85, roughness: 0.28, flatShading: false })
    const hx = w / 2 - 0.1
    g.add(cyl(0.026, 0.026, 0.01, steel, hx, 1.0, lz + 0.025, 16).rotateX(Math.PI / 2))
    const lever = rbox(0.13, 0.018, 0.018, steel, hx - 0.055, 1.0, lz + 0.06, 0.008)
    g.add(lever, cyl(0.009, 0.009, 0.04, steel, hx, 1.0, lz + 0.04, 10).rotateX(Math.PI / 2))
    for (const y of [0.25, h / 2 + 0.15, h - 0.25]) g.add(cyl(0.008, 0.008, 0.1, steel, -lw / 2 - 0.004, y, lz + 0.02, 10))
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
    const g=new THREE.Group()
    const folds=Math.max(3,Math.round(w/.145))
    const geo=new THREE.PlaneGeometry(w,h,folds*12,24)
    const {position,uv}=geo.attributes
    for(let i=0;i<position.count;i++){
      const u=uv.getX(i), v=uv.getY(i)
      const angle=u*folds*2*Math.PI+.36*Math.sin(8*u+3*v)*(1-v)
      const depth=.043*Math.cos(angle)+.008*Math.sin(2*angle)
      position.setXYZ(i,position.getX(i)*(1-.06*v),h*v+.009*Math.sin(13*u)*(1-v),.072+depth)
      uv.setXY(i,u*w*3,v*h*3)
    }
    geo.computeVertexNormals()
    const cloth=new THREE.Mesh(geo,mat(it.color,{side:THREE.DoubleSide,flatShading:false}))
    cloth.castShadow=cloth.receiveShadow=true
    g.add(cloth)
    g.add(cyl(0.012, 0.012, w + 0.2, mat('#6F6A63', { metalness: 0.4 }), 0, h + 0.03, 0.08).rotateZ(Math.PI / 2))
    return g
  },
}

// ---------- floor objects ----------
// Built with the front facing +Z, centered on the origin, standing on y = 0.
const FLOOR_ITEM = {
  sofa(o, c) {
    const g = new THREE.Group()
    const m = mat(c), trim = mat(darker(c,.13))
    const {w,h,d}=o, arm=Math.min(.16,w*.12), depth=d*.73
    const count=Math.max(1, Math.round((w-2*arm)/.69)), width=(w-2*arm)/count
    g.add(rbox(w,.24*h,d,trim,0,.19*h,0,.035))
    for(const side of [-1,1]){
      g.add(rbox(arm,h*.61,d,m,side*(w-arm)/2,h*.39,0,.047))
      for(const z of [-1,1]) g.add(cyl(.035,.028,h*.08,mat('#49382b'),side*w*.41,h*.04,z*d*.41,20))
    }
    g.add(rbox(w-arm*2,h*.72,d*.14,trim,0,h*.54,-d*.43,.04))
    for(let i=0;i<count;i++){
      const x=(i+.5-count/2)*width
      for(const back of [false,true]){
        const pad=new THREE.Mesh(cushionGeometry(width*.99,h*(back?.54:.19),back?d*.23:depth,back,.31),m)
        pad.position.set(x,h*(back?.73:.405),d*(back?-.245:.126))
        if(back) pad.rotation.x=-.105
        pad.castShadow=pad.receiveShadow=true
        g.add(pad)
      }
      const points=Array.from({length:48},(_,k)=>{
        const curve=t=>Math.sign(t)*Math.abs(t)**.31
        return new THREE.Vector3(x+width*.495*curve(Math.cos(k*Math.PI/24)),h*.405,
          d*.126+depth*.5*curve(Math.sin(k*Math.PI/24)))
      })
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points,true),72,.003,6,true),trim))
    }
    return g
  },
  armchair(o, c) {
    return FLOOR_ITEM.sofa({ ...o, w: Math.max(o.w, 0.6) }, c)
  },
  chair(o, c) {
    const g = new THREE.Group()
    const m = mat(c), leg = mat(darker(c, 0.3))
    const s = Math.min(o.w, 0.5)
    g.add(rbox(s, 0.07, s, m, 0, 0.45, 0,.03))
    g.add(rbox(s, o.h - 0.47, 0.04, m, 0, 0.47 + (o.h - 0.47) / 2, -s / 2 + 0.02))
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(rbox(0.035, 0.43, 0.035, leg, (x * (s - 0.05)) / 2, 0.215, (z * (s - 0.05)) / 2))
    return g
  },
  pouf(o, c) {
    const g = new THREE.Group()
    g.add(cyl(o.w / 2, o.w / 2, o.h, mat(c), 0, o.h / 2, 0, 48))
    return g
  },
  bed(o, c) {
    const g = new THREE.Group()
    const frame = mat(darker(c, 0.15)), sheet = mat(lighter(c, 0.45)), pillow = mat('#F3F1EC')
    g.add(rbox(o.w, 0.3, o.d, frame, 0, 0.15, 0))
    g.add(rbox(o.w - 0.06, 0.2, o.d - 0.08, sheet, 0, 0.4, 0.02))
    g.add(rbox(o.w, Math.max(o.h, 0.8), 0.07, frame, 0, Math.max(o.h, 0.8) / 2, -o.d / 2 + 0.035))
    const pw = o.w > 1.3 ? (o.w - 0.2) / 2 : o.w - 0.2
    for (let i = 0; i < (o.w > 1.3 ? 2 : 1); i++) g.add(rbox(pw - 0.06, 0.1, 0.36, pillow, o.w > 1.3 ? (i ? 1 : -1) * (pw / 2 + 0.03) : 0, 0.55, -o.d / 2 + 0.3,.047))
    g.add(rbox(o.w - 0.04, 0.05, o.d * 0.45, mat(c), 0, 0.52, o.d * 0.25))
    return g
  },
  table(o, c) {
    const g = new THREE.Group()
    const m = mat(c), leg = mat(darker(c, 0.2))
    g.add(rbox(o.w, 0.04, o.d, m, 0, o.h - 0.02, 0))
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(rbox(0.05, o.h - 0.04, 0.05, leg, x * (o.w / 2 - 0.06), (o.h - 0.04) / 2, z * (o.d / 2 - 0.06)))
    return g
  },
  coffee(o, c) { return FLOOR_ITEM.table(o, c) },
  desk(o, c) { return FLOOR_ITEM.table(o, c) },
  counter(o, c) {
    const g = new THREE.Group()
    g.add(rbox(o.w, o.h - 0.04, o.d - 0.03, mat(c), 0, (o.h - 0.04) / 2, 0.015))
    g.add(rbox(o.w + 0.02, 0.04, o.d, mat(lighter(c, 0.35)), 0, o.h - 0.02, 0))
    return g
  },
  storage(o, c) {
    const g = new THREE.Group()
    const m = mat(c), line = mat(darker(c, 0.25))
    g.add(rbox(o.w, o.h - 0.06, o.d, m, 0, (o.h - 0.06) / 2 + 0.06, 0))
    g.add(rbox(o.w - 0.04, 0.06, o.d - 0.04, line, 0, 0.03, 0))
    const n = Math.max(1, Math.round(o.w / 0.5))
    for (let i = 1; i < n; i++) g.add(rbox(0.01, o.h - 0.12, 0.004, line, -o.w / 2 + (o.w * i) / n, o.h / 2 + 0.03, o.d / 2 + 0.002))
    return g
  },
  shelf(o, c) {
    const g = new THREE.Group()
    const m = mat(c)
    const t = 0.025
    g.add(rbox(t, o.h, o.d, m, -o.w / 2 + t / 2, o.h / 2, 0))
    g.add(rbox(t, o.h, o.d, m, o.w / 2 - t / 2, o.h / 2, 0))
    g.add(rbox(o.w, o.h, 0.012, mat(darker(c, 0.08)), 0, o.h / 2, -o.d / 2 + 0.006))
    const n = Math.max(2, Math.round(o.h / 0.36))

    for (let i = 0; i <= n; i++) g.add(rbox(o.w - t * 2, t, o.d, m, 0, (o.h - t) * (i / n) + t / 2, 0))
    return g
  },
  plant(o) {
    const g = new THREE.Group()
    const pot = Math.min(0.32, o.w * 0.6)
    g.add(cyl(pot / 2, pot * 0.38, pot * 0.9, mat('#D8D2C7'), 0, pot * 0.45, 0, 10))
    const soil=pot*.9
    g.add(cyl(pot*.46,pot*.46,.013,mat('#45352b'),0,soil,0,32))
    const height=Math.max(.12,o.h-soil)
    const stem=mat('#5e653b',{flatShading:false})
    g.add(cyl(.004,.012,height,stem,0,soil+height/2,0,12))
    for(let i=0;i<32;i++){
      const f=i/32, angle=i*2.39996
      const length=Math.min(o.w,o.d)*(.33+.14*Math.sin(i*3.8))*(1-.5*f*f)
      const geo=new THREE.PlaneGeometry(1,1,6,12)
      const {position,uv}=geo.attributes
      for(let j=0;j<position.count;j++){
        const t=uv.getY(j), side=uv.getX(j)-.5
        const x=length*.42*side*Math.sin(Math.PI*t)**.7
        const y=length*(.65*t-.78*t*t+.42*f*t)+Math.abs(x)*.31
        position.setXYZ(j,x,y,length*t)
      }
      geo.computeVertexNormals()
      const leaf=new THREE.Mesh(geo,mat(['#526438','#607c45','#829358'][i%3],
        {side:THREE.DoubleSide,roughness:.57,flatShading:false}))
      leaf.position.y=soil+height*(.23+.72*f)
      leaf.rotation.y=angle
      leaf.castShadow=leaf.receiveShadow=true
      g.add(leaf)
    }
    return g
  },
  lamp(o) {
    const g = new THREE.Group()
    const metal = mat('#55524D', { metalness: .76, roughness: .34, flatShading:false })
    g.add(cyl(0.13, 0.15, 0.03, metal, 0, 0.015, 0, 48))
    g.add(cyl(0.012, 0.012, o.h - 0.3, metal, 0, (o.h - 0.3) / 2, 0, 24))
    g.add(cyl(0.12, 0.2, 0.3, mat('#F1ECE1', { emissive: '#3a3020' }), 0, o.h - 0.15, 0, 48))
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
    // Repeatable grain and staggered end joints at an 18 cm plank width.
    for (let board=0; board<8; board++) {
      const x=board*64
      ctx.fillStyle = board%3===0 ? 'rgba(255,244,215,.09)' : 'rgba(78,49,27,.035)'
      ctx.fillRect(x,0,64,512)
      for(let grain=1;grain<24;grain++) {
        ctx.strokeStyle = grain%4 ? 'rgba(82,52,33,.045)' : 'rgba(255,244,213,.12)'
        ctx.lineWidth = grain%4 ? 1 : 1.5
        ctx.beginPath()
        for(let y=0;y<=512;y+=8) {
          const dx=x+grain*2.6+Math.sin(y/82+board+grain*.17)*1.7
          if(y) ctx.lineTo(dx,y); else ctx.moveTo(dx,y)
        }
        ctx.stroke()
      }
      ctx.strokeStyle='rgba(70,47,31,.22)'
      ctx.lineWidth=1.25
      ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,512)
      const joint=(board*173+79)%512
      ctx.moveTo(x,joint);ctx.lineTo(x+64,joint);ctx.stroke()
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
  if (room.floorWood) {
    const backing=box(W,.001,D,mat(darker(room.floorColor,.44)),x,-.001, z)
    backing.castShadow=false
    g.add(backing)
  }
  const span = crosswise ? D : W, length = crosswise ? W : D
  const boards = room.floorWood ? Math.max(1, Math.round(span / .15)) : 1
  const width = span / boards
  const deck = new THREE.Group()
  deck.position.set(x, 0, z)
  if (crosswise) deck.rotation.y = Math.PI / 2
  g.add(deck)
  for (let j=0; j<boards; j++) {
    // Stagger plank ends and shift each UV origin to avoid repeated knots.
    let start=0, segment=0
    while(start<length){
      const next=boards===1 ? length : start+(segment===0 ? .48+(j*.73)%1.53 : 1.95)
      const end=length-next<.22 ? length : next
      const gap=boards===1 ? 0 : .0013
      const geo=new THREE.PlaneGeometry(width-gap,end-start-gap)
      const {uv,position}=geo.attributes
      for(let i=0;i<uv.count;i++){
        uv.setXY(i,position.getX(i)+j*.371+segment*.147,position.getY(i)+j*.717+segment*.363)
      }
      const board=new THREE.Mesh(geo,material)
      board.rotation.x=-Math.PI/2
      board.position.set(width*(j+.5)-span/2,0,(start+end-length)/2)
      board.receiveShadow=true
      board.userData.floor=true
      deck.add(board)
      start=end
      segment++
    }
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
    const w = buildWall(room, name, room.wallItems.filter((i) => i.wall === name), paint, surfaces?.views)
    walls.push(w)
    g.add(w)
  }
  const furniture = new THREE.Group()
  const fabrics = new Map(), finishes = new Map()
  function detailFurniture(object, kind) {
    const textile=['sofa','armchair','pouf','rug','bed','chair','curtain'].includes(kind)
    const name=['sofa','armchair','pouf'].includes(kind) && surfaces?.swatches?.suede ? 'suede' : textile ? 'weave' : 'veneer'
    const swatch=surfaces?.swatches?.[name]
    if(!swatch || !(textile || ['storage','table','desk','coffee','counter','shelf'].includes(kind))) return
    if(!fabrics.has(name)){
      const map=new THREE.CanvasTexture(swatch)
      map.wrapS=map.wrapT=THREE.MirroredRepeatWrapping
      map.anisotropy=8
      map.colorSpace=THREE.SRGBColorSpace
      fabrics.set(name,map)
    }
    object.traverse(mesh=>{
      if(!mesh.isMesh || mesh.material.metalness || mesh.geometry.type==='TubeGeometry') return
      const key=name+mesh.material.uuid
      if(!finishes.has(key)){
        const m=mesh.material.clone()
        m.map=m.bumpMap=fabrics.get(name)
        m.bumpScale=textile?.0012:.0006
        m.flatShading=false
        m.roughness=textile?.86:.43
        m.color.multiplyScalar(1.18)
        finishes.set(key,m)
      }
      mesh.material=finishes.get(key)
      if(kind==='curtain') return
      const {position,normal,uv}=mesh.geometry.attributes
      const scale=textile ? 5 : 2.6
      for(let i=0;i<uv.count;i++){
        const x=Math.abs(normal.getX(i)),y=Math.abs(normal.getY(i)),z=Math.abs(normal.getZ(i))
        uv.setXY(i,scale*(x>y && x>z ? position.getZ(i):position.getX(i)),
          scale*(y>x && y>z ? position.getZ(i):position.getY(i)))
      }
    })
  }
  for(const w of walls) for(const child of w.children){
    if(child.userData.item?.kind==='curtain') detailFurniture(child,'curtain')
  }
  furniture.userData.dispose=()=>{
    fabrics.forEach(m=>m.dispose())
    finishes.forEach(m=>m.dispose())
  }
  if(!study) g.userData.scanFurniture=furniture
  for (const o of room.items) {
    const make = FLOOR_ITEM[o.kind]
    if (!make) continue
    const m = make(o, o.color || '#BDB6AA')
    m.position.set(o.x, 0, o.z)
    m.rotation.y = o.rot || 0
    detailFurniture(m,o.kind)
    m.userData.existing = o
    furniture.add(m)
  }
  g.add(furniture)
  // The street outside the glass. The calibrated study brings its own photographed view.
  if (!study && room.wallItems.some((i) => ['window', 'glazing'].includes(i.kind))) g.add(buildExterior(room))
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
