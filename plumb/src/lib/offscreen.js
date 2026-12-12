// One shared offscreen WebGL renderer for product shots and the sample room.
import * as THREE from 'three'
import {SoftwareRenderer} from './software.js'
import { buildModel, disposeModel, wood, solid } from './models.js'

let renderer = null
let failed = false

function getRenderer() {
  if (renderer || failed) return renderer
  try {
    const canvas=document.createElement('canvas')
    const opts={ antialias:true, preserveDrawingBuffer:true, alpha:false }
    try {
      const context=canvas.getContext('webgl2',opts)
      renderer=context?new THREE.WebGLRenderer({canvas, context, ...opts}):new SoftwareRenderer()
    }catch{renderer=new SoftwareRenderer()}
    renderer.setPixelRatio(1)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
  } catch {
    failed = true
    renderer = null
  }
  return renderer
}

// ---------- product shots ----------
const thumbCache = new Map()
let queue = Promise.resolve()

const nextFrame = () => new Promise((r) => setTimeout(r, 0))

export function productShot(product) {
  if (thumbCache.has(product.id)) return thumbCache.get(product.id)
  const job = (queue = queue.then(async () => {
    await nextFrame()
    return renderShot(product)
  }))
  thumbCache.set(product.id, job)
  return job
}

function renderShot(product) {
  const r = getRenderer()
  if (!r) return null
  const W = 360, H = 270
  r.setSize(W, H, false)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#EDEDE8')
  scene.add(new THREE.HemisphereLight('#ffffff', '#c9c4ba', 1.5))
  const sun = new THREE.DirectionalLight('#ffffff', 2.0)
  sun.position.set(2.5, 5, 3.5)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.radius = 6
  const sc = sun.shadow.camera
  sc.left = sc.bottom = -3; sc.right = sc.top = 3; sc.near = 0.5; sc.far = 15
  scene.add(sun)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ opacity: 0.16 }))
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  const model = buildModel(product)
  scene.add(model)
  const boxB = new THREE.Box3().setFromObject(model)
  const size = boxB.getSize(new THREE.Vector3())
  const center = boxB.getCenter(new THREE.Vector3())
  const isFlat = product.kind === 'rug'
  const radius = Math.max(size.x, size.y, size.z) * 0.62
  const cam = new THREE.PerspectiveCamera(28, W / H, 0.05, 50)
  const elev = isFlat ? 0.95 : 0.32
  const az = 0.62
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(28 / 2)) * 0.9
  cam.position.set(center.x + Math.sin(az) * Math.cos(elev) * dist, center.y + Math.sin(elev) * dist, center.z + Math.cos(az) * Math.cos(elev) * dist)
  cam.lookAt(center)
  r.render(scene, cam)
  const url = r.domElement.toDataURL('image/jpeg', 0.88)
  disposeModel(model)
  ground.geometry.dispose()
  return url
}

// ---------- sample room ----------
export const SAMPLE_CALIB = { h: 1.35, tilt: -13, fov: 55 }

function plankTexture() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 1024
  const ctx = c.getContext('2d')
  const rows = 8 // 8 planks across the texture width
  const pw = 1024 / rows
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < rows; i++) {
    let y = -rnd() * 400
    while (y < 1024) {
      const len = 420 + rnd() * 420
      const l = 60 + rnd() * 5
      ctx.fillStyle = `hsl(${30 + rnd() * 3}, ${36 + rnd() * 6}%, ${l}%)`
      ctx.fillRect(i * pw, y, pw, len)
      for (let k = 0; k < 14; k++) {
        ctx.strokeStyle = `rgba(90,60,30,${0.04 + rnd() * 0.06})`
        ctx.lineWidth = 1 + rnd() * 2
        const x = i * pw + rnd() * pw
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.bezierCurveTo(x + rnd() * 8 - 4, y + len / 3, x + rnd() * 8 - 4, y + (2 * len) / 3, x + rnd() * 6 - 3, y + len)
        ctx.stroke()
      }
      ctx.fillStyle = 'rgba(60,40,20,0.35)'
      ctx.fillRect(i * pw, y, pw, 2)
      y += len
    }
    ctx.fillStyle = 'rgba(60,40,20,0.3)'
    ctx.fillRect(i * pw, 0, 2, 1024)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  return tex
}

export function renderSampleRoom() {
  const r = getRenderer()
  if (!r) return null
  const W = 1500, H = 1000
  r.setSize(W, H, false)
  r.toneMappingExposure = 1.0
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#dfe6ea')

  const wallMat = new THREE.MeshStandardMaterial({ color: '#EFE9DF', roughness: 0.95 })
  const ceilMat = new THREE.MeshStandardMaterial({ color: '#EFEBE4', roughness: 1 })
  const trim = new THREE.MeshStandardMaterial({ color: '#F3F1EC', roughness: 0.6 })
  const add = (geo, mat, x, y, z, ry = 0, shadow = true) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.rotation.y = ry
    m.castShadow = shadow
    m.receiveShadow = true
    scene.add(m)
    return m
  }

  const X0 = -2.7, X1 = 3.1, Z0 = 0.6, Z1 = -5.4, CH = 2.75
  // floor
  const floorTex = plankTexture()
  floorTex.repeat.set((X1 - X0) / 1.44, (Z0 - Z1) / 1.44)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z0 - Z1), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2)
  floor.receiveShadow = true
  scene.add(floor)
  // ceiling
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z0 - Z1), ceilMat)
  ceil.rotation.x = Math.PI / 2
  ceil.position.set((X0 + X1) / 2, CH, (Z0 + Z1) / 2)
  scene.add(ceil)
  // back wall
  add(new THREE.BoxGeometry(X1 - X0, CH, 0.1), wallMat, (X0 + X1) / 2, CH / 2, Z1 - 0.05)
  // right wall
  add(new THREE.BoxGeometry(0.1, CH, Z0 - Z1), wallMat, X1 + 0.05, CH / 2, (Z0 + Z1) / 2)
  // left wall with a window opening: z from -1.3 to -3.5, y from 0.75 to 2.35
  const wz0 = -1.3, wz1 = -3.5, wy0 = 0.75, wy1 = 2.35
  const lx = X0 - 0.05
  add(new THREE.BoxGeometry(0.1, CH, Z0 - wz0), wallMat, lx, CH / 2, (Z0 + wz0) / 2)
  add(new THREE.BoxGeometry(0.1, CH, wz1 - Z1), wallMat, lx, CH / 2, (wz1 + Z1) / 2)
  add(new THREE.BoxGeometry(0.1, wy0, wz0 - wz1), wallMat, lx, wy0 / 2, (wz0 + wz1) / 2)
  add(new THREE.BoxGeometry(0.1, CH - wy1, wz0 - wz1), wallMat, lx, (wy1 + CH) / 2, (wz0 + wz1) / 2)
  // window glass glow + mullions + sill
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(wz0 - wz1, wy1 - wy0), new THREE.MeshBasicMaterial({ color: '#F4F7F8' }))
  glass.position.set(X0 - 0.12, (wy0 + wy1) / 2, (wz0 + wz1) / 2)
  glass.rotation.y = Math.PI / 2
  scene.add(glass)
  const frameMat = new THREE.MeshStandardMaterial({ color: '#E9E7E2', roughness: 0.5 })
  add(new THREE.BoxGeometry(0.06, wy1 - wy0, 0.04), frameMat, X0 - 0.06, (wy0 + wy1) / 2, (wz0 + wz1) / 2, 0, false)
  add(new THREE.BoxGeometry(0.06, 0.04, wz0 - wz1), frameMat, X0 - 0.06, wy0 + (wy1 - wy0) * 0.62, (wz0 + wz1) / 2, 0, false)
  add(new THREE.BoxGeometry(0.16, 0.035, wz0 - wz1 + 0.12), trim, X0 + 0.02, wy0 - 0.02, (wz0 + wz1) / 2)
  // baseboards
  add(new THREE.BoxGeometry(X1 - X0, 0.1, 0.02), trim, (X0 + X1) / 2, 0.05, Z1 + 0.01)
  add(new THREE.BoxGeometry(0.02, 0.1, Z0 - Z1), trim, X1 - 0.01, 0.05, (Z0 + Z1) / 2)
  add(new THREE.BoxGeometry(0.02, 0.1, Z0 - Z1), trim, X0 + 0.01, 0.05, (Z0 + Z1) / 2)
  // a door on the right wall
  const doorZ = -1.6
  add(new THREE.BoxGeometry(0.03, 2.1, 0.86), new THREE.MeshStandardMaterial({ color: '#ECEAE5', roughness: 0.5 }), X1 - 0.015, 1.05, doorZ)
  add(new THREE.BoxGeometry(0.04, 0.06, 1.0), trim, X1 - 0.02, 2.13, doorZ)
  add(new THREE.BoxGeometry(0.04, 2.1, 0.06), trim, X1 - 0.02, 1.05, doorZ + 0.47)
  add(new THREE.BoxGeometry(0.04, 2.1, 0.06), trim, X1 - 0.02, 1.05, doorZ - 0.47)
  add(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshStandardMaterial({ color: '#9a9590', metalness: 0.8, roughness: 0.35 }), X1 - 0.06, 1.0, doorZ + 0.34)
  // a framed print on the back wall
  add(new THREE.BoxGeometry(0.62, 0.82, 0.03), wood('#6B4A33'), 1.45, 1.6, Z1 + 0.015)
  add(new THREE.BoxGeometry(0.52, 0.72, 0.01), solid('#F1EEE6', 0.9), 1.45, 1.6, Z1 + 0.032)
  add(new THREE.BoxGeometry(0.3, 0.42, 0.005), solid('#B9A27E', 0.9), 1.45, 1.63, Z1 + 0.04)
  // outlet
  add(new THREE.BoxGeometry(0.07, 0.11, 0.01), trim, -0.6, 0.3, Z1 + 0.005)

  // light
  scene.add(new THREE.HemisphereLight('#f7f3ec', '#b9a284', 1.7))
  scene.add(new THREE.AmbientLight('#ffffff', 0.45))
  const sun = new THREE.DirectionalLight('#FFF1DC', 2.6)
  sun.position.set(-7, 4.6, -2.2)
  sun.target.position.set(0.2, 0, -2.6)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.radius = 4
  sun.shadow.bias = -0.0005
  const sc = sun.shadow.camera
  sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = 0.5; sc.far = 20
  scene.add(sun, sun.target)
  const fill = new THREE.PointLight('#fff7ea', 4, 9, 1.6)
  fill.position.set(0.4, 2.4, -1.6)
  scene.add(fill)

  const cam = new THREE.PerspectiveCamera(SAMPLE_CALIB.fov, W / H, 0.05, 50)
  cam.position.set(0, SAMPLE_CALIB.h, 0)
  cam.rotation.set(THREE.MathUtils.degToRad(SAMPLE_CALIB.tilt), 0, 0)
  r.render(scene, cam)
  const src = r.domElement.toDataURL('image/jpeg', 0.9)

  scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose()
    if (o.material && o.material !== wallMat) {
      const m = o.material
      if (m.map && m.map === floorTex) m.map.dispose()
    }
  })
  r.toneMappingExposure = 1.05
  return { src, w: W, h: H, calib: { ...SAMPLE_CALIB } }
}

// ---------- sample scan ----------
// Four photos of a known room, one facing each wall from the same spot, turning right each time.
// Ground truth (meters, scan position at the origin): x from -2.0 to 2.6, z from -3.6 to 1.8, 2.7 high.
export const SAMPLE_SCAN_TRUTH = {
  x0: -2.0, x1: 2.6, z0: -3.6, z1: 1.8, height: 2.7,
  windows: [{ wall: 'front', u: 0.3 }, { wall: 'left', u: -1.5 }],
  doors: [{ wall: 'right', u: -0.87 }],
}
const SCAN_CAM = { h: 1.35, tilt: -12, fov: 60 }

export async function renderSampleScan(catalog) {
  const r = getRenderer()
  if (!r) return null
  const W = 1200, H = 900
  r.setSize(W, H, false)
  r.toneMappingExposure = 1.0
  const T = SAMPLE_SCAN_TRUTH
  const { x0: X0, x1: X1, z0: Z0, z1: Z1, height: CH } = T
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#cfdde6')
  const wallMat = new THREE.MeshStandardMaterial({ color: '#ECE6DB', roughness: 0.95 })
  const trim = new THREE.MeshStandardMaterial({ color: '#F4F2ED', roughness: 0.6 })
  const add = (geo, mat, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.rotation.y = ry
    m.castShadow = true
    m.receiveShadow = true
    scene.add(m)
    return m
  }
  // Floor and ceiling.
  const floorTex = plankTexture()
  floorTex.repeat.set((X1 - X0) / 1.44, (Z1 - Z0) / 1.44)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2)
  floor.receiveShadow = true
  scene.add(floor)
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0), new THREE.MeshStandardMaterial({ color: '#F1EEE8', roughness: 1 }))
  ceil.rotation.x = Math.PI / 2
  ceil.position.set((X0 + X1) / 2, CH, (Z0 + Z1) / 2)
  scene.add(ceil)
  add(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 32), new THREE.MeshBasicMaterial({ color: '#FFFDF6' }), 0.3, CH - 0.03, -0.9)

  // A wall along x (at z) or along z (at x), with rectangular openings [a0, a1, y0, y1] in wall coords.
  const wallX = (z, a0, a1, holes, dir) => {
    const len = a1 - a0
    const pieces = []
    let a = a0
    for (const [h0, h1, y0, y1] of holes) {
      pieces.push([a, h0, 0, CH], [h0, h1, 0, y0], [h0, h1, y1, CH])
      a = h1
    }
    pieces.push([a, a1, 0, CH])
    for (const [p0, p1, y0, y1] of pieces) if (p1 - p0 > 0.001 && y1 - y0 > 0.001) add(new THREE.BoxGeometry(p1 - p0, y1 - y0, 0.1), wallMat, (p0 + p1) / 2, (y0 + y1) / 2, z + dir * 0.05)
    add(new THREE.BoxGeometry(len, 0.1, 0.02), trim, (a0 + a1) / 2, 0.05, z - dir * 0.01)
  }
  const wallZ = (x, a0, a1, holes, dir) => {
    const pieces = []
    let a = a0
    for (const [h0, h1, y0, y1] of holes) {
      pieces.push([a, h0, 0, CH], [h0, h1, 0, y0], [h0, h1, y1, CH])
      a = h1
    }
    pieces.push([a, a1, 0, CH])
    for (const [p0, p1, y0, y1] of pieces) if (p1 - p0 > 0.001 && y1 - y0 > 0.001) add(new THREE.BoxGeometry(0.1, y1 - y0, p1 - p0), wallMat, x + dir * 0.05, (y0 + y1) / 2, (p0 + p1) / 2)
    add(new THREE.BoxGeometry(0.02, 0.1, a1 - a0), trim, x - dir * 0.01, 0.05, (a0 + a1) / 2)
  }
  const winF = [-0.6, 1.2, 0.8, 2.3]
  const winL = [-2.2, -0.8, 0.9, 2.2]
  wallX(Z0, X0, X1, [winF], -1)
  wallX(Z1, X0, X1, [], 1)
  wallZ(X1, Z0, Z1, [], 1)
  wallZ(X0, Z0, Z1, [winL], -1)

  // Window frames, glass and a view outside.
  const frame = new THREE.MeshStandardMaterial({ color: '#F2F1EC', roughness: 0.5 })
  const sky = new THREE.MeshBasicMaterial({ color: '#BFD8EA' })
  const bldg = new THREE.MeshStandardMaterial({ color: '#B08A70', roughness: 1 })
  // front window (in the x-y plane at z = Z0)
  {
    const [a0, a1, y0, y1] = winF, cx = (a0 + a1) / 2, cy = (y0 + y1) / 2
    add(new THREE.BoxGeometry(a1 - a0, y1 - y0, 0.02), frame, cx, cy, Z0 - 0.12).visible = false
    add(new THREE.BoxGeometry(0.05, y1 - y0, 0.06), frame, cx, cy, Z0 - 0.04)
    add(new THREE.BoxGeometry(a1 - a0, 0.05, 0.06), frame, cx, y0 + (y1 - y0) * 0.65, Z0 - 0.04)
    add(new THREE.BoxGeometry(a1 - a0 + 0.12, 0.035, 0.18), trim, cx, y0 - 0.02, Z0 + 0.05)
    const s = new THREE.Mesh(new THREE.PlaneGeometry(30, 20), sky)
    s.position.set(cx, 3, Z0 - 12)
    scene.add(s)
    add(new THREE.BoxGeometry(6, 9, 3), bldg, cx + 2.5, 1, Z0 - 9)
  }
  // left window (in the z-y plane at x = X0)
  {
    const [a0, a1, y0, y1] = winL, cz = (a0 + a1) / 2, cy = (y0 + y1) / 2
    add(new THREE.BoxGeometry(0.06, y1 - y0, 0.05), frame, X0 - 0.04, cy, cz)
    add(new THREE.BoxGeometry(0.06, 0.05, a1 - a0), frame, X0 - 0.04, y0 + (y1 - y0) * 0.65, cz)
    add(new THREE.BoxGeometry(0.18, 0.035, a1 - a0 + 0.12), trim, X0 + 0.05, y0 - 0.02, cz)
    const s = new THREE.Mesh(new THREE.PlaneGeometry(30, 20), sky)
    s.position.set(X0 - 12, 3, cz)
    s.rotation.y = Math.PI / 2
    scene.add(s)
  }
  // Door on the right wall.
  {
    const dz = -0.87
    add(new THREE.BoxGeometry(0.04, 2.05, 0.86), new THREE.MeshStandardMaterial({ color: '#DCD6CB', roughness: 0.5 }), X1 - 0.02, 1.025, dz)
    add(new THREE.BoxGeometry(0.05, 0.06, 1.0), trim, X1 - 0.03, 2.08, dz)
    add(new THREE.BoxGeometry(0.05, 2.05, 0.06), trim, X1 - 0.03, 1.025, dz + 0.47)
    add(new THREE.BoxGeometry(0.05, 2.05, 0.06), trim, X1 - 0.03, 1.025, dz - 0.47)
    add(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshStandardMaterial({ color: '#9a9590', metalness: 0.8, roughness: 0.35 }), X1 - 0.07, 1.0, dz + 0.32)
  }
  // Print on the back wall.
  add(new THREE.BoxGeometry(0.62, 0.82, 0.03), wood('#4A3A2E'), -0.5, 1.6, Z1 - 0.015)
  add(new THREE.BoxGeometry(0.52, 0.72, 0.01), solid('#E9E3D6', 0.9), -0.5, 1.6, Z1 - 0.032)
  add(new THREE.BoxGeometry(0.32, 0.4, 0.005), solid('#8C9A86', 0.9), -0.5, 1.62, Z1 - 0.04)

  // Furniture from the catalog's own models.
  const pick = (kind, i = 0) => catalog.filter((p) => p.kind === kind)[i]
  const place = (p, x, z, rot) => {
    if (!p) return
    const m = buildModel(p)
    m.position.set(x, 0, z)
    m.rotation.y = rot
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
    scene.add(m)
  }
  const sofa = pick('sofa', 2), shelf = pick('shelf', 1), media = pick('media', 0), arm = pick('armchair', 2), lamp = pick('floorlamp', 0), plant = pick('plant', 1), rug = pick('rug', 0), coffee = pick('coffee', 0)
  if (sofa) place(sofa, 0.3, Z0 + sofa.dims.d / 200 + 0.03, 0)
  if (shelf) place(shelf, X1 - shelf.dims.d / 200 - 0.02, 0.9, -Math.PI / 2)
  if (media) place(media, 0.6, Z1 - media.dims.d / 200 - 0.02, Math.PI)
  if (arm) place(arm, X0 + arm.dims.d / 200 + 0.15, -2.75, Math.PI / 2)
  place(lamp, X0 + 0.3, -3.3, 0)
  place(plant, -1.6, 1.4, 0)
  place(rug, 0.3, -2.0, 0)
  place(coffee, 0.3, -2.1, 0)

  // Light: a bright sky, sun through the left window, a soft ceiling light.
  scene.add(new THREE.HemisphereLight('#f7f3ec', '#b9a284', 1.6))
  scene.add(new THREE.AmbientLight('#ffffff', 0.55))
  const sun = new THREE.DirectionalLight('#FFF1DC', 2.4)
  sun.position.set(-8, 5, -1.2)
  sun.target.position.set(0.5, 0, -1.5)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0005
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 0.5, far: 25 })
  scene.add(sun, sun.target)
  const fill = new THREE.PointLight('#fff7ea', 6, 10, 1.4)
  fill.position.set(0.3, 2.4, -0.9)
  scene.add(fill)

  const cam = new THREE.PerspectiveCamera(SCAN_CAM.fov, W / H, 0.05, 60)
  cam.rotation.order = 'YXZ'
  cam.position.set(0, SCAN_CAM.h, 0)
  const shots = []
  for (let k = 0; k < 4; k++) {
    const yaw = -90 * k
    cam.rotation.set(THREE.MathUtils.degToRad(SCAN_CAM.tilt), THREE.MathUtils.degToRad(yaw), 0)
    r.render(scene, cam)
    shots.push({ src: r.domElement.toDataURL('image/jpeg', 0.88), w: W, h: H, yaw, calib: { ...SCAN_CAM }, tiltFromSensor: true })
    await new Promise((res) => setTimeout(res, 0))
  }
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose() })
  floorTex.dispose()
  r.toneMappingExposure = 1.05
  return shots
}
