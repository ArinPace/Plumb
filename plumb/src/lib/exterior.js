// What you see through the glass: a street one storey down and the building fronts across it.
// It is only drawn where a window pane is (stencil), so the cutaway model stays a clean object,
// and it never casts shadows into the room. Deterministic for a given room.
import * as THREE from 'three'

const GROUND = -4.4 // the room sits one storey above the street
const STOREY = 3.2

// Pixels marked by a window pane get stencil 1; the outside draws only there.
export const PORTAL = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp }
export function paneMask(geometry) {
  const m = new THREE.Mesh(geometry, maskMat || (maskMat = new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  })))
  m.renderOrder = 1
  m.raycast = () => {}
  m.userData.noAO = true
  return m
}
let maskMat = null

function rng(seed) {
  let s = Math.floor(Math.abs(seed) * 9973) % 2147483647 || 1
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

// Brick bond and stone coursing as small repeating canvas textures, shared by every building.
let brickTex = null, stoneTex = null
function canvasTex(draw, size = 256) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  draw(c.getContext('2d'), size)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}
function brick() {
  return brickTex || (brickTex = canvasTex((g, n) => {
    // 8 courses x 4 bricks per tile; one tile = 0.6 m.
    g.fillStyle = '#c9c3bb'; g.fillRect(0, 0, n, n)
    const ch = n / 8, bw = n / 4
    const r = rng(7)
    for (let row = 0; row < 8; row++) for (let i = -1; i < 5; i++) {
      const x = i * bw + (row % 2 ? bw / 2 : 0)
      const v = 205 + r() * 50
      g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.94})`
      g.fillRect(x + 2, row * ch + 2, bw - 4, ch - 4)
    }
  }))
}
function stone() {
  return stoneTex || (stoneTex = canvasTex((g, n) => {
    g.fillStyle = '#efece6'; g.fillRect(0, 0, n, n)
    const r = rng(11)
    for (let i = 0; i < 1400; i++) { const v = 215 + r() * 40; g.fillStyle = `rgba(${v},${v},${v * 0.98},0.5)`; g.fillRect(r() * n, r() * n, 2, 2) }
    g.fillStyle = 'rgba(120,115,108,0.35)'
    for (let y = 0; y < n; y += n / 4) g.fillRect(0, y, n, 1.5)
    for (let y = 0; y < n; y += n / 4) for (let x = (y / (n / 4)) % 2 ? n / 4 : 0; x < n; x += n / 2) g.fillRect(x, y, 1.5, n / 4)
  }))
}

const PALETTE = [
  { kind: 'brick', color: '#9a5b45' }, { kind: 'brick', color: '#b07257' }, { kind: 'brick', color: '#7e4a3b' },
  { kind: 'brick', color: '#c0a07e' }, { kind: 'stone', color: '#d9d1c2' }, { kind: 'stone', color: '#c4c0b8' },
  { kind: 'stone', color: '#e6e0d4' }, { kind: 'render', color: '#b9b4ab' },
]

export function buildExterior(room) {
  const g = new THREE.Group()
  g.name = 'exterior'
  g.userData.noAO = true
  const r = rng((room.x1 - room.x0) * 13.1 + (room.z1 - room.z0) * 7.7 + room.height)
  const cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2
  const mats = []
  const M = (opts) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.85, ...opts, ...PORTAL }); mats.push(m); return m }
  const add = (mesh) => { mesh.renderOrder = 2; mesh.raycast = () => {}; mesh.frustumCulled = mesh.frustumCulled !== false; g.add(mesh); return mesh }

  // Sky: a gradient dome, brighter at the horizon, with a soft sun glow.
  const sky = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, ...PORTAL,
    uniforms: { top: { value: new THREE.Color('#7fa6cf') }, horizon: { value: new THREE.Color('#e9eef0') }, sun: { value: new THREE.Vector3(-0.4, 0.5, 0.6).normalize() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sun; varying vec3 vDir;
      void main(){ float h = clamp(vDir.y, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.55));
        c += vec3(1.0,0.95,0.85) * pow(max(dot(vDir, sun), 0.0), 24.0) * 0.35;
        if (vDir.y < 0.0) c = mix(horizon, vec3(0.62,0.63,0.62), clamp(-vDir.y*4.0,0.0,1.0));
        gl_FragColor = vec4(c, 1.0); }`,
  })
  mats.push(sky)
  const dome = add(new THREE.Mesh(new THREE.SphereGeometry(70, 32, 16), sky))
  dome.position.set(cx, GROUND, cz)
  dome.userData.sky = sky

  // The street level: asphalt, then pavement around the block.
  const asphalt = M({ color: '#4a4c4e', roughness: 0.95 })
  const ground = add(new THREE.Mesh(new THREE.PlaneGeometry(160, 160), asphalt))
  ground.rotation.x = -Math.PI / 2
  ground.position.set(cx, GROUND, cz)

  const pave = M({ color: '#b9b5ad', roughness: 0.9 })
  const curb = M({ color: '#9d9a94', roughness: 0.8 })
  const facadeGlass = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.08, metalness: 0.85, ...PORTAL })
  const trim = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, ...PORTAL })
  const bark = M({ color: '#4b3d33' })
  const leaf = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true, ...PORTAL })
  const metal = M({ color: '#3b3e40', roughness: 0.45, metalness: 0.6 })
  const paint = M({ color: '#e8e6e0', roughness: 0.7 })
  mats.push(facadeGlass, trim, leaf)

  // Instanced parts across all four streets.
  const glassMx = [], glassCol = [], trimMx = [], trimCol = [], treeMx = [], crownMx = [], crownCol = [], lampMx = []
  const mx = (x, y, z, sx, sy, sz, rotY = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)), new THREE.Vector3(sx, sy, sz))

  const sides = [
    { n: [0, -1], t: [1, 0], half: (room.z1 - room.z0) / 2, along: (room.x1 - room.x0) },
    { n: [1, 0], t: [0, 1], half: (room.x1 - room.x0) / 2, along: (room.z1 - room.z0) },
    { n: [0, 1], t: [-1, 0], half: (room.z1 - room.z0) / 2, along: (room.x1 - room.x0) },
    { n: [-1, 0], t: [0, -1], half: (room.x1 - room.x0) / 2, along: (room.z1 - room.z0) },
  ]
  const haze = new THREE.Color('#dfe5e8')
  for (const s of sides) {
    const rot = Math.atan2(-s.n[0], -s.n[1]) // building fronts face back toward the room
    const P = (d, u, y = 0) => new THREE.Vector3(cx + s.n[0] * (s.half + d) + s.t[0] * u, GROUND + y, cz + s.n[1] * (s.half + d) + s.t[1] * u)
    // Our own pavement (2.5 m), the road (9 m), then the opposite pavement (3.5 m) and the fronts.
    const near = 2.5, road = 9 + r() * 4, far = 3.5
    const front = near + road + far
    for (const [d0, w] of [[0, near], [near + road, far]]) {
      const slab = add(new THREE.Mesh(new THREE.BoxGeometry(70, 0.15, w), pave))
      slab.position.copy(P(d0 + w / 2, 0, 0.075)); slab.rotation.y = rot
      const c = add(new THREE.Mesh(new THREE.BoxGeometry(70, 0.16, 0.2), curb))
      c.position.copy(P(d0 === 0 ? near : d0, 0, 0.08)); c.rotation.y = rot
    }
    // Lane markings.
    for (let u = -34; u < 34; u += 6) {
      const dash = add(new THREE.Mesh(new THREE.PlaneGeometry(0.12, 3), paint))
      dash.rotation.set(-Math.PI / 2, 0, rot + Math.PI / 2)
      dash.position.copy(P(near + road / 2, u, 0.01))
    }
    // Trees and lamps along the far pavement.
    for (let u = -32 + r() * 4; u < 32; u += 7 + r() * 3) {
      const p = P(near + road + 1, u)
      const tall = 0.8 + r() * 0.5
      treeMx.push(mx(p.x, p.y + 2 * tall, p.z, 1, tall * 1.25, 1))
      // A crown is many small irregular clumps around an ellipsoid, lighter toward the top.
      const cy = p.y + 5.2 * tall, rx = 1.9 + r() * 0.8, ry = 1.7 + r() * 0.6
      const hue = 0.22 + r() * 0.07
      for (let k = 0; k < 16; k++) {
        const a = r() * Math.PI * 2, e = Math.acos(2 * r() - 1), d = 0.55 + r() * 0.45
        const ox = Math.sin(e) * Math.cos(a) * rx * d, oy = Math.cos(e) * ry * d, oz = Math.sin(e) * Math.sin(a) * rx * d
        const s2 = 0.55 + r() * 0.45
        crownMx.push(mx(p.x + ox, cy + oy, p.z + oz, s2, s2 * 0.8, s2, r() * 6))
        crownCol.push(new THREE.Color().setHSL(hue, 0.38 + r() * 0.12, 0.17 + 0.08 * (oy / ry + 1) / 2 + r() * 0.05))
      }
    }
    for (let u = -30 + r() * 6; u < 32; u += 18) { const p = P(near + 0.5, u); lampMx.push(mx(p.x, p.y, p.z, 1, 1, 1, rot)) }

    // The row of building fronts.
    let u = -38
    while (u < 38) {
      const w = 7 + r() * 9
      const style = PALETTE[Math.floor(r() * PALETTE.length)]
      const floors = 3 + Math.floor(r() * 6)
      const H = floors * STOREY + 1.2
      const depth = 12
      const dist = front + (r() < 0.25 ? 0.6 : 0)
      const fade = Math.min(0.35, (dist - 10) / 90)
      const base = new THREE.Color(style.color).lerp(haze, fade)
      const tex = style.kind === 'brick' ? brick() : style.kind === 'stone' ? stone() : null
      const wallMat = M({ color: base, roughness: 0.9 })
      if (tex) wallMat.map = tex // UVs below are in tiles: 0.6 m of brick, 1.2 m of stone
      const geo = new THREE.BoxGeometry(w, H, depth)
      if (tex) {
        const k = style.kind === 'brick' ? 0.6 : 1.2
        const { uv, position, normal } = geo.attributes
        for (let i = 0; i < uv.count; i++) {
          const nx = Math.abs(normal.getX(i)), ny = Math.abs(normal.getY(i))
          const a = nx > 0.5 ? position.getZ(i) : position.getX(i)
          const b = ny > 0.5 ? position.getZ(i) : position.getY(i)
          uv.setXY(i, a / k, b / k)
        }
      }
      const body = add(new THREE.Mesh(geo, wallMat))
      const c = P(dist + depth / 2, u + w / 2, H / 2)
      body.position.copy(c); body.rotation.y = rot
      const facePt = (du, y, out = 0) => P(dist - out, u + w / 2 + du, y)

      const trimColor = new THREE.Color(style.kind === 'brick' ? (r() < 0.5 ? '#e9e4da' : '#3a3735') : '#f2efe8').lerp(haze, fade)
      // Cornice and parapet coping.
      const corn = add(new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.45, 0.5), M({ color: trimColor, roughness: 0.7 })))
      corn.position.copy(facePt(0, H - 0.5, 0.2)); corn.rotation.y = rot
      // Shop front on the ground floor: a dark glazed band under a fascia.
      const shop = add(new THREE.Mesh(new THREE.BoxGeometry(w - 1, 2.6, 0.06), facadeGlass))
      shop.position.copy(facePt(0, 1.6, 0.02)); shop.rotation.y = rot
      const fascia = add(new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.5, 0.18), M({ color: new THREE.Color().setHSL(r(), 0.25, 0.22).lerp(haze, fade), roughness: 0.6 })))
      fascia.position.copy(facePt(0, 3.15, 0.08)); fascia.rotation.y = rot

      // Upper windows: recessed glass inside a projecting surround, a sill, a lintel band.
      const ww = 1.1 + r() * 0.5, wh = 1.6 + r() * 0.4
      const cols = Math.max(1, Math.floor((w - 1) / (ww + 1.1)))
      const gap = (w - cols * ww) / (cols + 1)
      const bands = style.kind === 'brick' && r() < 0.6
      for (let f = 1; f < floors; f++) {
        const y0 = f * STOREY + 0.9
        if (bands) trimMx.push(mx(...facePt(0, f * STOREY + 0.1, 0.04).toArray(), w, 0.18, 0.12, rot)), trimCol.push(trimColor)
        for (let i = 0; i < cols; i++) {
          const du = -w / 2 + gap + ww / 2 + i * (ww + gap)
          const gp = facePt(du, y0 + wh / 2, 0.005)
          glassMx.push(mx(gp.x, gp.y, gp.z, ww, wh, 0.02, rot))
          // Glass reads dark and slightly blue; some panes show drawn blinds or a lit room.
          const q = r()
          glassCol.push(new THREE.Color(q < 0.15 ? '#d9cdb5' : q < 0.22 ? '#f1dfb0' : '#3b4650').lerp(haze, fade * 0.6))
          for (const [ox, oy, sx, sy] of [[-ww / 2 - 0.05, wh / 2, 0.1, wh + 0.2], [ww / 2 + 0.05, wh / 2, 0.1, wh + 0.2], [0, wh + 0.05, ww + 0.2, 0.1]]) {
            const p = facePt(du + ox, y0 + oy, 0.06)
            trimMx.push(mx(p.x, p.y, p.z, sx, sy, 0.12, rot)); trimCol.push(trimColor)
          }
          const sp = facePt(du, y0 - 0.05, 0.09)
          trimMx.push(mx(sp.x, sp.y, sp.z, ww + 0.3, 0.1, 0.18, rot)); trimCol.push(trimColor)
          // A mullion splitting tall sash windows.
          const mp = facePt(du, y0 + wh / 2, 0.03)
          trimMx.push(mx(mp.x, mp.y, mp.z, 0.05, wh, 0.05, rot)); trimCol.push(trimColor)
        }
      }
      // Rooftop clutter: a tank or plant room on some roofs.
      if (r() < 0.45) {
        const tank = add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2, 12), M({ color: '#6d5a48', roughness: 0.9 })))
        tank.position.copy(P(dist + 3 + r() * 5, u + w * (0.3 + r() * 0.4), H + 2.6))
      } else if (r() < 0.5) {
        const box = add(new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.4, 2), M({ color: '#9ea2a3', roughness: 0.7, metalness: 0.3 })))
        box.position.copy(P(dist + 3 + r() * 5, u + w * 0.5, H + 0.7)); box.rotation.y = rot
      }
      u += w
    }
    // A second, taller skyline behind, plain and hazier.
    for (let v = -60; v < 60; v += 10 + r() * 10) {
      const w = 8 + r() * 10, H = 25 + r() * 35
      const m = M({ color: new THREE.Color(PALETTE[Math.floor(r() * PALETTE.length)].color).lerp(haze, 0.55), roughness: 0.9 })
      const b = add(new THREE.Mesh(new THREE.BoxGeometry(w, H, 10), m))
      b.position.copy(P(front + 22 + r() * 15, v, H / 2)); b.rotation.y = rot
    }
  }

  const inst = (geo, mat, list, colors) => {
    if (!list.length) return
    const im = new THREE.InstancedMesh(geo, mat, list.length)
    list.forEach((m, i) => { im.setMatrixAt(i, m); if (colors) im.setColorAt(i, colors[i]) })
    im.frustumCulled = false
    add(im)
  }
  inst(new THREE.BoxGeometry(1, 1, 1), facadeGlass, glassMx, glassCol)
  inst(new THREE.BoxGeometry(1, 1, 1), trim, trimMx, trimCol)
  inst(new THREE.CylinderGeometry(0.12, 0.16, 3.2, 7), bark, treeMx)
  inst(clump(), leaf, crownMx, crownCol)
  // Street lamp: pole and arm with a head, built as one merged shape per lamp.
  const lampGeo = (() => {
    const pole = new THREE.CylinderGeometry(0.06, 0.08, 6, 8).translate(0, 3, 0)
    const arm = new THREE.BoxGeometry(0.06, 0.06, 1.2).translate(0, 5.95, 0.55)
    const head = new THREE.BoxGeometry(0.28, 0.12, 0.5).translate(0, 5.9, 1.15)
    return mergeBoxes([pole, arm, head])
  })()
  inst(lampGeo, metal, lampMx)

  g.userData.dispose = () => { for (const m of mats) m.dispose() }
  g.userData.sky = sky
  return g
}

// A lumpy leaf clump: an icosphere with its vertices pushed in and out.
function clump() {
  const geo = new THREE.IcosahedronGeometry(1, 2)
  const p = geo.attributes.position, r = rng(3), seen = new Map()
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join()
    if (!seen.has(key)) seen.set(key, 0.78 + r() * 0.4)
    const k = seen.get(key)
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k)
  }
  geo.computeVertexNormals()
  return geo
}

// Minimal merge for non-indexed copies of simple geometries (positions and normals only).
function mergeBoxes(list) {
  const pos = [], nor = []
  for (const geo of list) {
    const gg = geo.index ? geo.toNonIndexed() : geo
    pos.push(...gg.attributes.position.array); nor.push(...gg.attributes.normal.array)
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  return out
}
