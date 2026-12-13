import { attachLamp, lampProfile, SOFT_DAYLIGHT } from '../lib/lighting.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { buildModel, disposeModel } from '../lib/models.js'
import { KINDS, dimsText, storeById, money } from '../lib/catalog.js'
import { buildRoom, disposeRoom, genericBox } from '../lib/roommodel.js'
import '../stage.css'
import { clampToRoom, GRID_CM } from '../lib/reconstruct.js'
import { SoftwareRenderer } from '../lib/software.js'

const CHALK = '#135641'
const ROT_STEP = Math.PI / 12 // 15 degrees

let blobTex = null
function blobTexture() {
  if (blobTex) return blobTex
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64)
  g.addColorStop(0, 'rgba(0,0,0,0.55)')
  g.addColorStop(0.55, 'rgba(0,0,0,0.25)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  blobTex = new THREE.CanvasTexture(c)
  return blobTex
}

// Map one texture tile to one world meter, even when a scanned room has an offset origin.
function gridGeometry({ x0 = -6, x1 = 6, z0 = -12, z1 = 0 } = {}) {
  const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0)
  geo.rotateX(-Math.PI / 2)
  geo.translate((x0 + x1) / 2, 0.005, (z0 + z1) / 2)
  const { position, uv } = geo.attributes
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i), -position.getZ(i))
  return geo
}

function gridTexture(stepCm) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 256
  const ctx = tile.getContext('2d')
  for (let cm = 0; cm <= 100; cm += stepCm) {
    const major = cm % 50 === 0
    const width = major ? 3 : 2
    const edge = cm * tile.width / 100 - width / 2
    ctx.fillStyle = major ? 'rgba(28, 67, 53, .46)' : 'rgba(28, 67, 53, .22)'
    ctx.fillRect(edge, 0, width, tile.height)
    ctx.fillRect(0, edge, tile.width, width)
  }
  const texture = new THREE.CanvasTexture(tile)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  return texture
}

function selectionOutline(fp) {
  const pad = 0.06
  const w = fp.w / 2 + pad, d = fp.d / 2 + pad
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-w, 0.01, -d), new THREE.Vector3(w, 0.01, -d), new THREE.Vector3(w, 0.01, d), new THREE.Vector3(-w, 0.01, d),
  ])
  const line = new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color: CHALK, depthTest: false, transparent: true }))
  line.renderOrder = 10
  line.userData.noPick = true
  return line
}


// GLBs are optional. Never let a project make Three fetch arbitrary hosts or
// external resources referenced by a glTF file. Stick to self-contained assets.
const GLB_MAX = 16 * 1024 * 1024
const sources = { wayfair:'wayfair.com', nathan:'nathanjames.com', ikea: 'ikea.com', article: 'article.com' }

function retailerUrl(product, field) {
  try {
    const url = new URL(product[field])
    const domain = field === 'modelUrl' ? sources[product.store] : storeById[product.store]?.domain
    if (!domain || url.protocol !== 'https:' || url.port || url.username || url.password) return null
    const shopify = product.store === 'nathan' && url.hostname === 'cdn.shopify.com' && url.pathname.startsWith('/s/files/1/2179/1185/')
    const wayfair = field === 'modelUrl' && product.store === 'wayfair' && (url.hostname === 'wfcdn.com' || url.hostname.endsWith('.wfcdn.com'))
    const targetImage = field === 'image' && product.store === 'target' && url.hostname === 'target.scene7.com' && url.pathname.startsWith('/is/image/Target/')
    if (!shopify && !wayfair && !targetImage && url.hostname !== domain && !url.hostname.endsWith('.' + domain)) return null
    if (field === 'modelUrl' && !/\.glb$/i.test(url.pathname)) return null
    return url.href
  } catch { return null }
}

async function loadRetailModel(url, signal) {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal })
  if (!response.ok) {
    await response.body?.cancel()
    throw Object.assign(Error('Invalid model'), { status: response.status })
  }
  if (Number(response.headers.get('Content-Length')) > GLB_MAX) throw Error('Invalid model')
  const parts = []
  let size = 0
  const reader = response.body.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > GLB_MAX) { await reader.cancel(); throw Error('Model too large') }
    parts.push(value)
  }
  const buffer = await new Blob(parts).arrayBuffer()
  const view = new DataView(buffer)
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== size || view.getUint32(16, true) !== 0x4e4f534a) throw Error('Invalid GLB')
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, view.getUint32(12, true))))
  if ([...(json.images || []), ...(json.buffers || [])].some(resource => resource.uri != null) ||
      json.extensionsUsed?.includes('KHR_lights_punctual') || json.nodes?.length > 4096 ||
      json.accessors?.some(a => a.count > 3000000)) throw Error('Unsupported GLB')
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(resource => {
    if (!resource.startsWith('blob:')) throw Error('External resource')
    return resource
  })
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  signal.throwIfAborted()
  // IKEA's files are Draco-compressed. The decoder ships with this app and is
  // fetched from here, never from another host.
  const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js')
  const draco = json.extensionsUsed?.includes('KHR_draco_mesh_compression') ? new DRACOLoader().setDecoderPath('/draco/') : null
  try {
    const loader = new GLTFLoader(manager)
    if (draco) loader.setDRACOLoader(draco)
    const { scene } = await loader.parseAsync(buffer, '')
    scene.traverse(o => {
      o.userData = {}
      if (o.isMesh) o.castShadow = o.receiveShadow = true
    })
    return scene
  } finally { draco?.dispose() }
}

// IKEA publishes one official file per product number, but not for every product
// and with nothing in the product data that says which. Its host also refuses
// requests from a browser, so the file arrives through this app's own endpoint.
// The editor keeps its own model whenever a number has no file.
const IKEA_MODEL = 'https://web-api.ikea.com/us/en/rotera/static/models/'
const IKEA_FILE = /^https:\/\/web-api\.ikea\.com\/us\/en\/rotera\/static\/models\/\d{8}-mini\.glb$/
const absentModels = new Set()
function retailModelRoute(product) {
  const published = retailerUrl(product, 'modelUrl')
  let url = published
  if (!url && product.store === 'ikea' && /^\d{8}$/.test(String(product.sku ?? ''))) url = IKEA_MODEL + product.sku + '-mini.glb'
  return IKEA_FILE.test(url || '') ? '/api/model?url=' + encodeURIComponent(url) : url
}

function freeRetailModel(model) {
  const owned = new Set()
  model.traverse(o => {
    if (o.geometry) owned.add(o.geometry)
    for (const material of [o.material].flat().filter(Boolean)) {
      owned.add(material)
      for (const value of Object.values(material)) if (value?.isTexture) owned.add(value)
    }
  })
  for (const asset of owned) {
    asset.dispose()
    if (asset.isTexture) asset.image?.close?.()
  }
}

function disposePiece(piece) {
  piece.abort?.abort()
  if (piece.retail) {
    piece.retail.removeFromParent()
    freeRetailModel(piece.retail)
  }
  piece.shadow?.material.dispose()
  disposeModel(piece.group)
}

// Keep a single parent for picking, outlines, occlusion and placement while the
// inner geometry changes. Units here are metres and the published dims win.
function fitModel(scene, { w, d, h }) {
  const model = new THREE.Group()
  model.add(scene)
  // Files are drawn on whichever axis suits the retailer. When a file's outline
  // matches the published footprint turned a quarter, turn it instead of squashing it.
  const drawn = new THREE.Box3().setFromObject(scene, true).getSize(new THREE.Vector3())
  if (drawn.x > 0 && drawn.z > 0) {
    const want = w / d
    const asIs = Math.abs(Math.log(drawn.x / drawn.z / want))
    const turned = Math.abs(Math.log(drawn.z / drawn.x / want))
    if (turned < asIs) scene.rotation.y = Math.PI / 2
  }
  const box = new THREE.Box3().setFromObject(scene, true)
  const size = box.getSize(new THREE.Vector3())
  if (![size.x, size.y, size.z].every(n => n > 0 && Number.isFinite(n))) throw Error('Invalid mesh')
  const center = box.getCenter(new THREE.Vector3())
  scene.position.sub(new THREE.Vector3(center.x, box.min.y, center.z))
  model.scale.set(w / size.x, Math.max(0.003, h) / size.y, d / size.z)
  return model
}

function displayRoom(room, surfaces = null, study = null, software = false) {
  const model = buildRoom(room, surfaces, study)
  // Exterior portals depend on stencil buffers and transmissive glass. Keep the
  // fallback cutaway readable on devices where those GPU features are absent.
  if (software) model.traverse(object => {
    if (object.name === 'exterior' || object.userData.noAO) object.visible = false
  })
  // The dark top trim is a cut line, not a beam suspended over the furniture.
  for (const wall of model.userData.walls) {
    for (const child of wall.children) if (child.position.y >= room.height) child.castShadow = false
  }
  // A soft contact shadow, authored in the room plane, stays aligned on orbit.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const context = canvas.getContext('2d')
  context.filter = 'blur(11px)'
  context.fillStyle = 'rgba(49,33,20,.3)'
  context.fillRect(30, 26, 196, 196)
  const texture = new THREE.CanvasTexture(canvas)
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry((room.x1 - room.x0 + .14) * 256 / 196, (room.z1 - room.z0 + .14) * 256 / 196),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false })
  )
  shade.rotation.x = -Math.PI / 2
  shade.position.set((room.x0 + room.x1) / 2, -0.13, (room.z0 + room.z1) / 2)
  shade.raycast = () => {}
  shade.userData.dispose = () => { texture.dispose(); shade.material.dispose() }
  model.add(shade)
  return model
}

function frameRoom(st, room, overhead = false) {
  const { orbit, controls } = st
  const { x, z } = st.roomCenter
  const width = room.x1 - room.x0, depth = room.z1 - room.z0
  const forward = (overhead ? new THREE.Vector3(0,1,.005) : new THREE.Vector3(.62,1.17,1)).normalize()
  const side = new THREE.Vector3().crossVectors(orbit.up, forward).normalize()
  const up = new THREE.Vector3().crossVectors(forward, side)
  const slope = Math.tan(THREE.MathUtils.degToRad(orbit.fov / 2))
  // Choose the closest distance that contains each visible corner. The nearest
  // upper corner is cut away, so only its floor point has to stay in frame.
  let distance = 1
  const h = room.height * .21
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
    for (const y of [-.14, room.height]) {
      if (dx > 0 && dz > 0 && y > 0) continue
      const p = new THREE.Vector3(dx * (width / 2 + .08), y - h, dz * (depth / 2 + .08))
      const horizontal = Math.abs(p.dot(side)) / (slope * orbit.aspect * .91)
      const vertical = Math.abs(p.dot(up)) / (slope * .83)
      distance = Math.max(distance, p.dot(forward) + Math.max(horizontal, vertical))
    }
  }
  controls.maxDistance = Math.max(20, distance * 2)
  orbit.far = Math.max(80, controls.maxDistance * 2)
  orbit.updateProjectionMatrix()
  controls.target.set(x, h, z)
  orbit.position.copy(controls.target).addScaledVector(forward, distance)
  orbit.lookAt(controls.target)
  controls.update()
}

const Stage = forwardRef(function Stage(props,ref){
  const [software, useSoftware]=useState(false)
  return <Viewport key={software?'cpu':'gl'} {...props} ref={ref} software={software} fallback={()=>useSoftware(true)}/>
})

const Viewport = forwardRef(function Viewport(
  { software, fallback, photo, calib = {h:1.4, tilt:-10, fov:55}, onCalib, fitMode, setFitMode, lines, tags, selected, onSelect, onPlace, onUnplace, onSwap, onClear, canClear, read, recon, view: requestedView = 'photo', occlusion = true, snapToGrid, setSnapToGrid, measureMode = false, room = null, surfaces = null, study = null, bounds = null, onMeasure = null },
  ref
) {
  const view = photo ? requestedView : 'model'
  const [compare, setCompare] = useState(false)
  const [showTags, setShowTags] = useState(false)
  const [split, setSplit] = useState(50)
  const canCompare = !fitMode && !measureMode && lines.some(l => l.placed)
  const comparing = compare && canCompare
  const [, refreshModel] = useState(0)
  useEffect(() => { if (!canCompare) setCompare(false) }, [canCompare])
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const tagLayerRef = useRef(null)
  const measureLabelRef = useRef(null)
  const [frame, setFrame] = useState({ w: 0, h: 0 })
  const [glError, setGlError] = useState(false)
  const t = useRef({}) // three.js state lives here
  const propsRef = useRef({})
  propsRef.current = { lines, selected, onSelect, onPlace, onUnplace, tags, measureMode, snapToGrid, bounds, onMeasure }

  // ---- fit the frame to the photo's aspect ratio ----
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const fit = () => {
      const W = el.clientWidth, H = el.clientHeight
      if (view === 'model') { setFrame({ w: Math.floor(W), h: Math.floor(H) }); return }
      const aspect = photo.w / photo.h
      let fw = W, fh = W / aspect
      if (fh > H) { fh = H; fw = H * aspect }
      setFrame({ w: Math.floor(fw), h: Math.floor(fh) })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [photo?.w, photo?.h, view])

  // ---- set up three.js once ----
  useEffect(() => {
    const canvas = canvasRef.current
    let renderer
    try {
      if(software) renderer = new SoftwareRenderer(canvas)
      else {
        const opts={antialias:true,alpha:true,stencil:true,preserveDrawingBuffer:true}
        const context=canvas.getContext('webgl2',opts) || canvas.getContext('webgl2',{alpha:true})
        if(!context) return fallback()
        renderer=new THREE.WebGLRenderer({canvas, context, ...opts})
        canvas.dataset.renderer='webgl'
        canvas.addEventListener('webglcontextlost',fallback,{once:true})
      }
    } catch {
      if(!software) return fallback()
      setGlError(true)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.0
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.setClearColor(0x000000, 0)

    const scene = new THREE.Scene()
    let reflections = null
    if (!software) {
      const pmrem = new THREE.PMREMGenerator(renderer)
      const studio = new RoomEnvironment()
      reflections = pmrem.fromScene(studio, 0.04)
      studio.dispose()
      pmrem.dispose()
      scene.environment = reflections.texture
      scene.environmentIntensity = SOFT_DAYLIGHT.reflections
    }
    const camera = new THREE.PerspectiveCamera(55, 1.5, 0.05, 60)
    const hemi = new THREE.HemisphereLight(SOFT_DAYLIGHT.sky, '#c0ac96', SOFT_DAYLIGHT.skyIntensity)
    const sun = new THREE.DirectionalLight(SOFT_DAYLIGHT.sun, SOFT_DAYLIGHT.sunIntensity)
    sun.position.set(-3, 6, 1)
    sun.target.position.set(0, 0, -3)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.radius = 5
    sun.shadow.bias = -0.0004
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 0.5, far: 25 })
    scene.add(hemi, sun, sun.target)

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.22 }))
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    ground.userData.noPick = true
    scene.add(ground)

    const coarseGrid = gridTexture(50)
    const fineGrid = gridTexture(GRID_CM)
    const grid = new THREE.Mesh(gridGeometry(), new THREE.MeshBasicMaterial({
      map: coarseGrid, transparent: true, depthWrite: false, toneMapped: false,
    }))
    grid.visible = false
    scene.add(grid)

    const items = new THREE.Group()
    scene.add(items)
    const roomGroup = new THREE.Group()
    scene.add(roomGroup)
    const measureGroup = new THREE.Group()
    scene.add(measureGroup)
    const house = new THREE.Group()
    house.visible = false
    scene.add(house)
    const orbit = new THREE.PerspectiveCamera(43, 1.5, 0.05, 80)
    orbit.position.set(0, 3.4, 2.4)

    const st = t.current
    Object.assign(st, {
      renderer, scene, camera, orbit, hemi, sun, grid, items, ground, roomGroup, measureGroup, house, measure: [], view: 'photo',
      models: new Map(), raycaster: new THREE.Raycaster(), floor: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      drag: null, outline: null, frameReq: 0,
    })

    st.updateGrid = () => {
      const { measureMode, snapToGrid } = propsRef.current
      grid.material.map = snapToGrid && !st.fitMode ? fineGrid : coarseGrid
      grid.visible = st.split == null && !measureMode && Boolean(st.fitMode || snapToGrid || st.drag)
    }
    // Room view goes through ambient occlusion: contact shadows in corners, under sills and
    // around frames. The street behind the glass and the glass itself stay out of it.
    let composer = null, gtao = null
    const MODEL_BG = new THREE.Color('#E9E6E0')
    const makeComposer = () => {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2())
      const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, stencilBuffer: true, samples: 4 })
      composer = new EffectComposer(renderer, target)
      composer.addPass(new RenderPass(scene, orbit))
      gtao = new GTAOPass(scene, orbit, size.x, size.y)
      gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.4, thickness: 1, scale: 1, samples: 16 })
      gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 })
      gtao.blendIntensity = 0.85
      const hide = gtao._overrideVisibility.bind(gtao)
      gtao._overrideVisibility = () => {
        hide()
        scene.traverse((o) => {
          if (o.visible && (o.userData.noAO || (o.isMesh && o.material && o.material.transparent) || o.material?.isShadowMaterial)) {
            o.visible = false
            gtao._visibilityCache.push(o)
          }
        })
      }
      composer.addPass(gtao)
      composer.addPass(new OutputPass())
    }
    st.draw = () => {
      if (software || st.split > 0 || st.view !== 'model') {
        scene.background = null
        renderer.render(scene, st.active())
        return
      }
      scene.background = MODEL_BG
      if (!composer) makeComposer()
      const size = renderer.getDrawingBufferSize(new THREE.Vector2())
      if (composer._w !== size.x || composer._h !== size.y) {
        composer.setPixelRatio(1)
        composer.setSize(size.x, size.y)
        composer._w = size.x; composer._h = size.y
      }
      gtao.enabled = !st.moving // full quality once the view comes to rest
      composer.render()
    }
    st.disposeComposer = () => { if (composer) { composer.dispose(); gtao.dispose() } }

    st.active = () => (st.view === 'model' ? orbit : camera)
    if (import.meta.env.DEV) window.__stage = st // dev only: camera control for render checks
    st.invalidate = () => {
      if (st.frameReq) return
      st.frameReq = requestAnimationFrame(() => {
        st.frameReq = 0
        if (st.view === 'model') cutaway()
        st.draw()
        if (st.split > 0) {
          // Draw the left side through the exact same camera, retaining the
          // original scan when the user has cleared the existing furniture.
          const original = st.original && st.view === 'model'
          const size = renderer.getSize(new THREE.Vector2())
          renderer.setScissor(0, 0, size.x * st.split / 100, size.y)
          renderer.setScissorTest(true)
          items.visible = false
          if (original) { st.houseModel.visible = false; st.original.visible = true }
          renderer.render(scene, st.active())
          if (original) { st.houseModel.visible = true; st.original.visible = false }
          items.visible = true
          renderer.setScissorTest(false)
        }
        positionTags()
      })
    }

    // Dollhouse view: hide any wall whose outside faces the viewer, so you always see in.
    const tmp = new THREE.Vector3()
    const cutaway = () => {
      for (const model of [st.houseModel, st.original]) for (const w of model?.userData.walls || []) {
        tmp.copy(orbit.position).sub(w.userData.center)
        w.visible = tmp.dot(w.userData.outward) <= 0
      }
    }

    const positionTags = () => {
      const layer = tagLayerRef.current
      if (!layer) return
      const w = canvas.clientWidth, h = canvas.clientHeight
      const v = new THREE.Vector3()
      const cam = st.active()
      const ml = measureLabelRef.current
      if (ml) {
        if (st.measure.length === 2) {
          v.copy(st.measure[0]).add(st.measure[1]).multiplyScalar(0.5).project(cam)
          ml.style.display = v.z > 1 ? 'none' : ''
          ml.textContent = `${st.measure[0].distanceTo(st.measure[1]).toFixed(2)} m`
          ml.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -130%)`
        } else ml.style.display = 'none'
      }
      for (const el of layer.children) {
        const m = st.models.get(el.dataset.uid)
        if (!m) { el.style.display = 'none'; continue }
        const fp = m.group.userData.footprint
        v.set(0, Math.min(fp.h, 2.0) + 0.12, 0)
        if (fp.h < 0.05) v.set(0, 0.02, fp.d / 2)
        m.group.localToWorld(v)
        v.project(cam)
        if (v.z > 1 || v.z < -1) { el.style.display = 'none'; continue }
        el.style.display = ''
        el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`
      }
    }
    st.positionTags = positionTags

    // ---- picking and dragging ----
    const ndc = (e) => {
      const r = canvas.getBoundingClientRect()
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    }
    const floorAt = (p, cam = st.active()) => {
      st.raycaster.setFromCamera(p, cam)
      const hit = new THREE.Vector3()
      return st.raycaster.ray.intersectPlane(st.floor, hit) ? hit : null
    }
    const isShown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true }
    const pick = (p) => {
      if (st.split != null) return null
      st.raycaster.setFromCamera(p, st.active())
      const hits = st.raycaster.intersectObjects(items.children, true)
      // Prefer upright pieces over rugs so a rug never steals a click from the sofa on it.
      let rugHit = null
      for (const h of hits) {
        if (!h.object.isMesh || h.object.userData.noPick) continue
        let o = h.object
        while (o && !o.userData.uid) o = o.parent
        if (!o) continue
        if (o.userData.kind === 'rug') { rugHit = rugHit || o; continue }
        return o
      }
      return rugHit
    }
    st.floorAt = floorAt

    const onDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return
      const p = ndc(e)
      if (propsRef.current.measureMode) {
        e.stopImmediatePropagation()
        let pt = null
        st.raycaster.setFromCamera(p, st.active())
        if (st.view === 'model' && st.houseModel) {
          const hit = st.raycaster.intersectObject(st.houseModel, true).find((h) => h.object.visible && h.object.parent && isShown(h.object))
          if (hit) pt = hit.point.clone()
        } else if (st.modelMesh) {
          const hit = st.raycaster.intersectObject(st.modelMesh, false)[0]
          if (hit) pt = hit.point.clone()
        }
        if (!pt) pt = floorAt(p)
        if (!pt) return
        st.measure = st.measure.length >= 2 ? [pt] : [...st.measure, pt]
        st.drawMeasure()
        const om = propsRef.current.onMeasure
        if (om) om(st.measure.length === 2 ? st.measure[0].distanceTo(st.measure[1]) : null)
        return
      }
      const obj = pick(p)
      if (!obj) {
        propsRef.current.onSelect(null)
        return
      }
      e.stopImmediatePropagation() // a piece under the pointer wins over orbiting
      const uid = obj.userData.uid
      propsRef.current.onSelect(uid)
      const hit = floorAt(p)
      if (!hit) return
      const product = propsRef.current.lines.find(line => line.uid === uid)?.product
      if (!product) return
      st.drag = { uid, obj, product, off: new THREE.Vector3(hit.x - obj.position.x, 0, hit.z - obj.position.z), moved: false, sx: e.clientX, sy: e.clientY }
      canvas.setPointerCapture(e.pointerId)
      canvas.style.cursor = 'grabbing'
      st.updateGrid()
      st.invalidate()
    }
    let hoverReq = 0
    const onMove = (e) => {
      const d = st.drag
      if (d) {
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 3) return
        d.moved = true
        const hit = floorAt(ndc(e))
        if (!hit) return
        const { bounds, snapToGrid } = propsRef.current
        const p = clampToRoom({ x: hit.x - d.off.x, z: hit.z - d.off.z, rot: d.obj.rotation.y },
          d.product, bounds || { minX: -7, maxX: 7, minZ: -14, maxZ: -0.4, box: true }, snapToGrid)
        d.obj.position.set(p.x, 0, p.z)
        st.invalidate()
        return
      }
      if (hoverReq) return
      hoverReq = requestAnimationFrame(() => {
        hoverReq = 0
        canvas.style.cursor = propsRef.current.measureMode ? 'crosshair' : pick(ndc(e)) ? 'grab' : 'default'
      })
    }
    const commitPlacement = (uid, obj) => {
      const submitted = { x: obj.position.x, z: obj.position.z, rot: obj.rotation.y }
      // Revert the transient Three transform. The accepted state comes back
      // through React, so a rejected collision cannot leave stale geometry.
      const previous = propsRef.current.lines.find(l => l.uid === uid)?.placed
      if (!previous) return
      obj.position.set(previous.x, 0, previous.z)
      obj.rotation.y = previous.rot || 0
      propsRef.current.onPlace(uid, submitted)
      st.invalidate()
    }
    const endDrag = (e) => {
      const d = st.drag
      if (!d) return
      st.drag = null
      try { canvas.releasePointerCapture(e.pointerId) } catch {}
      canvas.style.cursor = 'grab'
      st.updateGrid()
      if (d.moved) commitPlacement(d.uid, d.obj)
      st.invalidate()
    }
    let wheelTimer = 0
    const onWheel = (e) => {
      const sel = propsRef.current.selected
      if (!sel) return
      const obj = pick(ndc(e))
      if (!obj || obj.userData.uid !== sel) return
      e.preventDefault()
      e.stopImmediatePropagation()
      obj.rotation.y += (e.deltaY > 0 ? 1 : -1) * (Math.PI / 36)
      st.invalidate()
      clearTimeout(wheelTimer)
      wheelTimer = setTimeout(() => { if (st.models.get(sel)?.group === obj) commitPlacement(sel, obj) }, 160)
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', endDrag)
    canvas.addEventListener('pointercancel', endDrag)
    canvas.addEventListener('wheel', onWheel, { passive: false })

    const chalk = new THREE.MeshBasicMaterial({ color: CHALK, depthTest: false, transparent: true })
    st.drawMeasure = () => {
      for (const c of [...measureGroup.children]) { measureGroup.remove(c); c.geometry?.dispose(); if (c.isLine) c.material.dispose() }
      for (const pt of st.measure) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), chalk)
        dot.position.copy(pt)
        dot.renderOrder = 20
        measureGroup.add(dot)
      }
      if (st.measure.length === 2) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(st.measure), new THREE.LineBasicMaterial({ color: CHALK, depthTest: false, transparent: true }))
        line.renderOrder = 20
        measureGroup.add(line)
      }
      st.invalidate()
    }

    // Orbit controls for the 3D model view. Registered after our own listeners so a click on a
    // piece, or a measure click, can stop the orbit from starting.
    const controls = new OrbitControls(orbit, canvas)
    controls.enabled = false
    controls.screenSpacePanning = true
    controls.rotateSpeed = 0.6
    let settle = 0
    controls.addEventListener('start', () => { st.moving = true; clearTimeout(settle) })
    controls.addEventListener('end', () => { settle = setTimeout(() => { st.moving = false; st.invalidate() }, 120) })
    controls.maxPolarAngle = Math.PI * 0.495
    controls.minDistance = 0.5
    controls.maxDistance = 20
    controls.addEventListener('change', () => st.invalidate())
    st.controls = controls

    return () => {
      canvas.removeEventListener('webglcontextlost',fallback)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', endDrag)
      canvas.removeEventListener('pointercancel', endDrag)
      canvas.removeEventListener('wheel', onWheel)
      controls.dispose()
      if (st.roomGeo) { st.roomGeo.dispose(); st.occGeo.dispose() }
      for (const c of measureGroup.children) { c.geometry?.dispose(); if (c.isLine) c.material.dispose() }
      if (st.houseModel) disposeRoom(st.houseModel)
      if (st.original) disposeRoom(st.original)
      clearTimeout(wheelTimer)
      cancelAnimationFrame(hoverReq)
      st.closed = true
      st.invalidate = () => {}
      sun.shadow.dispose()
      chalk.dispose()
      st.modelMat?.dispose()
      st.occMat?.dispose()
      st.outline?.material.dispose()
      st.chalk?.geometry.dispose()
      st.chalk?.material.dispose()
      cancelAnimationFrame(st.anim)
      if (st.photoTex) st.photoTex.dispose()
      cancelAnimationFrame(st.frameReq)
      st.models.forEach(disposePiece)
      st.models.clear()
      grid.geometry.dispose()
      grid.material.dispose()
      coarseGrid.dispose()
      fineGrid.dispose()
      ground.material.dispose()
      ground.geometry.dispose()
      reflections?.dispose()
      st.disposeComposer && st.disposeComposer()
      renderer.dispose()
      t.current = {}
    }
  }, [])

  // ---- size ----
  useEffect(() => {
    const st = t.current
    if (!st.renderer || !frame.w || !frame.h) return
    st.renderer.setSize(frame.w, frame.h, false)
    st.camera.aspect = frame.w / frame.h
    st.camera.updateProjectionMatrix()
    st.orbit.aspect = frame.w / frame.h
    st.orbit.updateProjectionMatrix()
    if (st.view === 'model') st.home?.()
    st.invalidate()
  }, [frame])

  // ---- the photo as a texture for the 3D model ----
  useEffect(() => {
    const st = t.current
    if (!st.renderer || !photo) return
    if (st.photoTex) st.photoTex.dispose()
    const tex = new THREE.TextureLoader().load(photo.src, () => st.invalidate())
    tex.colorSpace = THREE.SRGBColorSpace
    st.photoTex = tex
    if (st.modelMat) { st.modelMat.map = tex; st.modelMat.needsUpdate = true }
    st.measure = []
    st.drawMeasure && st.drawMeasure()
  }, [photo?.src])

  // ---- the reconstructed room ----
  useEffect(() => {
    const st = t.current
    if (!st.roomGroup) return
    st.roomGroup.clear()
    if (st.roomGeo) { st.roomGeo.dispose(); st.occGeo.dispose(); st.roomGeo = st.occGeo = null }
    st.modelMesh = st.occMesh = null
    if (recon && recon.ok) {
      const pos = new THREE.BufferAttribute(recon.positions, 3)
      const uv = new THREE.BufferAttribute(recon.uvs, 2)
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', pos)
      geo.setAttribute('uv', uv)
      geo.setIndex(recon.index)
      geo.computeBoundingSphere()
      const occ = new THREE.BufferGeometry()
      occ.setAttribute('position', pos)
      occ.setIndex(recon.solidIndex)
      occ.computeBoundingSphere()
      if (!st.modelMat) {
        st.modelMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false })
        st.occMat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 })
      }
      st.modelMat.map = st.photoTex || null
      st.modelMat.needsUpdate = true
      const model = new THREE.Mesh(geo, st.modelMat)
      model.userData.noPick = true
      const occMesh = new THREE.Mesh(occ, st.occMat)
      occMesh.renderOrder = -10
      occMesh.userData.noPick = true
      st.roomGroup.add(model, occMesh)
      st.roomGeo = geo
      st.occGeo = occ
      st.modelMesh = model
      st.occMesh = occMesh
    }
    st.roomGroup.rotation.y = THREE.MathUtils.degToRad(calib.yaw || 0)
    st.roomGroup.position.set(calib.x || 0, 0, calib.z || 0)
    applyView()
  }, [recon])

  // ---- the scanned room as a low-poly model ----
  useEffect(() => {
    const st = t.current
    if (!st.house) return
    if (st.houseModel) { st.house.remove(st.houseModel); disposeRoom(st.houseModel); st.houseModel = null }
    if (st.chalk) { st.house.remove(st.chalk); st.chalk.geometry.dispose(); st.chalk.material.dispose(); st.chalk = null }
    cancelAnimationFrame(st.anim)
    if (!room) { applyView(); return }
    st.grid.geometry.dispose()
    st.grid.geometry = gridGeometry(room)
    const model = displayRoom(room, surfaces, study, software)
    st.house.add(model)
    st.houseModel = model
    st.roomCenter = { x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2 }
    // First appearance: the generic box stretches to the measured room, then the model rises into it.
    if (!room.manual && !software && !st.shownRoom && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      st.shownRoom = true
      const from = { x0: -2, x1: 2, z0: -2, z1: 2, height: 2.6 }
      const chalk = genericBox(from)
      chalk.material.color.set(CHALK)
      st.house.add(chalk)
      st.chalk = chalk
      const t0 = performance.now()
      const ease = (k) => 1 - Math.pow(1 - k, 3)
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / 1300)
        const a = ease(Math.min(1, k / 0.6))
        const lerp = (p, q) => p + (q - p) * a
        const b = { x0: lerp(from.x0, room.x0), x1: lerp(from.x1, room.x1), z0: lerp(from.z0, room.z0), z1: lerp(from.z1, room.z1), h: lerp(from.height, room.height) }
        chalk.scale.set((b.x1 - b.x0) / 4, b.h / 2.6, (b.z1 - b.z0) / 4)
        chalk.position.set((b.x0 + b.x1) / 2, b.h / 2, (b.z0 + b.z1) / 2)
        const rise = ease(Math.max(0, (k - 0.45) / 0.55))
        model.scale.y = Math.max(0.001, rise)
        chalk.material.opacity = 0.8 * (1 - rise)
        st.invalidate()
        if (k < 1) st.anim = requestAnimationFrame(step)
      }
      model.scale.y = 0.001
      st.anim = requestAnimationFrame(step)
    }
    applyView()
  }, [room, surfaces, study])

  useEffect(() => {
    const st = t.current
    if (!st.house) return
    st.split = comparing ? split : null
    st.invalidate()
  }, [comparing, split])

  useEffect(() => {
    const st = t.current
    if (!st.house || !comparing || view !== 'model' || !room?.cleared) return
    const original = displayRoom(room.cleared, surfaces, study, software)
    original.visible = false
    st.house.add(original)
    st.original = original
    st.invalidate()
    return () => {
      if (st.original === original && !st.closed) {
        st.house.remove(original)
        disposeRoom(original)
        st.original = null
        st.invalidate()
      }
    }
  }, [comparing, room, view, surfaces, study])

  const applyView = () => {
    const st = t.current
    if (!st.renderer) return
    const isModel = st.view === 'model'
    if (st.modelMesh) st.modelMesh.visible = false
    if (st.occMesh) st.occMesh.visible = !isModel && st.occlusion
    // Use the largest likely exterior opening as a daylight cue in model mode.
    const opening = isModel && room?.wallItems
      .filter(i => i.kind === 'window' || (i.kind === 'glazing' && !i.door))
      .sort((a, b) => (b.u1-b.u0)*(b.v1-b.v0) - (a.u1-a.u0)*(a.v1-a.v0))[0]
    const wall = opening && st.houseModel?.userData.walls.find(w => w.userData.wall === opening.wall)
    if (wall) {
      const { x, z } = st.roomCenter
      st.sun.target.position.set(x, 0, z)
      st.sun.position.set(x+1.1, 5.8, z+.8).addScaledVector(wall.userData.outward, 5)
    } else {
      st.sun.position.set(-3, 6, 1)
      st.sun.target.position.set(0, 0, -3)
    }
    const ext = st.houseModel && st.houseModel.getObjectByName('exterior')
    if (ext && ext.userData.sky) ext.userData.sky.uniforms.sun.value.copy(st.sun.position).sub(st.sun.target.position).normalize()
    st.house.visible = isModel
    st.ground.visible = !isModel
    st.controls.enabled = isModel
    st.invalidate()
  }

  useEffect(() => {
    const st = t.current
    if (!st.renderer) return
    const entering = view === 'model' && st.view !== 'model'
    st.view = view
    st.occlusion = occlusion
    st.home = (overhead = false) => { if (room) frameRoom(st, room, overhead === true) }
    const extent = room && [room.x0, room.x1, room.z0, room.z1, room.height].join(',')
    if (entering || (view === 'model' && extent !== st.extent)) st.home()
    st.extent = extent
    applyView()
  }, [view, occlusion, room])

  useEffect(() => {
    const st = t.current
    if (!st.renderer) return
    if (!measureMode && st.measure.length) { st.measure = []; st.drawMeasure() }
    canvasRef.current.style.cursor = measureMode ? 'crosshair' : 'default'
  }, [measureMode])

  // ---- calibration ----
  useEffect(() => {
    const st = t.current
    if (!st.camera) return
    // Each photo was taken from its own spot in the room.
    st.camera.position.set(calib.x || 0, calib.h, calib.z || 0)
    st.camera.rotation.order = 'YXZ'
    st.camera.rotation.set(THREE.MathUtils.degToRad(calib.tilt), THREE.MathUtils.degToRad(calib.yaw || 0), THREE.MathUtils.degToRad(calib.roll || 0))
    st.roomGroup.rotation.y = THREE.MathUtils.degToRad(calib.yaw || 0)
    st.roomGroup.position.set(calib.x || 0, 0, calib.z || 0)
    st.camera.fov = calib.fov
    st.camera.updateProjectionMatrix()
    st.invalidate()
  }, [calib])

  useEffect(() => {
    const st = t.current
    if (!st.grid) return
    st.fitMode = fitMode
    st.updateGrid()
    st.invalidate()
  }, [fitMode, snapToGrid, comparing, measureMode])

  // ---- sync placed lines to models ----
  useEffect(() => {
    const st = t.current
    if (!st.items) return
    const live = new Set()
    for (const line of lines) {
      if (!line.placed) continue
      live.add(line.uid)
      let m = st.models.get(line.uid)
      const productKey = JSON.stringify([line.product.id, line.product.modelUrl, line.product.dims, line.product.color, line.product.variant])
      if (m && m.productKey !== productKey) {
        st.items.remove(m.group)
        disposePiece(m)
        st.models.delete(line.uid)
        m = null
      }
      if (!m) {
        const generated = buildModel({ wood: '#AC8E68', color: '#B7AB96', ...line.product })
        const fallback = fitModel(generated, generated.userData.footprint)
        const group = new THREE.Group()
        group.add(fallback)
        group.userData.footprint = generated.userData.footprint
        group.userData.uid = line.uid
        group.userData.kind = line.product.kind
        const lamp = lampProfile(line.product)
        if (lamp) group.userData.releaseLamp = attachLamp(group, lamp)
        const fp = group.userData.footprint
        m = { group, productKey }
        if (line.product.kind !== 'rug') {
          const blob = new THREE.Mesh(
            new THREE.PlaneGeometry(fp.w * 1.35 + 0.1, fp.d * 1.35 + 0.1),
            new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: line.product.kind === 'mirror' ? 0.3 : 0.75 })
          )
          blob.rotation.x = -Math.PI / 2
          blob.position.y = 0.003
          blob.userData.noPick = true
          blob.renderOrder = 1
          group.add(blob)
          m.shadow = blob
        }
        if (line.product.kind === 'rug') group.renderOrder = -1
        st.items.add(group)
        st.models.set(line.uid, m)
        const url = retailModelRoute(line.product)
        if (url && !software && !absentModels.has(url)) {
          const controller = new AbortController()
          m.abort = controller
          const timeout = setTimeout(() => controller.abort(), 12000)
          loadRetailModel(url, controller.signal).then(scene => {
            if (controller.signal.aborted) { freeRetailModel(scene); return }
            try { m.retail = fitModel(scene, fp) }
            catch { freeRetailModel(scene); return }
            group.remove(fallback)
            disposeModel(fallback)
            group.add(m.retail)
            st.invalidate()
            refreshModel(n => n + 1)
          }).catch((e) => {
            // Keep the labeled approximation, and stop asking for a file IKEA does not have.
            if (e?.status === 404) absentModels.add(url)
          }).finally(() => clearTimeout(timeout))
        }
      }
      if (!st.drag || st.drag.uid !== line.uid) {
        m.group.position.set(line.placed.x, 0, line.placed.z)
        m.group.rotation.y = line.placed.rot || 0
      }
    }
    for (const [uid, m] of st.models) {
      if (!live.has(uid)) {
        st.items.remove(m.group)
        disposePiece(m)
        st.models.delete(uid)
      }
    }
    st.invalidate()
  }, [lines])

  // ---- selection outline ----
  useEffect(() => {
    const st = t.current
    if (!st.items) return
    if (st.outline) {
      st.outline.parent && st.outline.parent.remove(st.outline)
      st.outline.geometry.dispose()
      st.outline.material.dispose()
      st.outline = null
    }
    const m = selected && st.models.get(selected)
    if (m && !comparing && !measureMode) {
      st.outline = selectionOutline(m.group.userData.footprint)
      m.group.add(st.outline)
    }
    st.invalidate()
  }, [selected, lines, comparing, measureMode])

  // tags re-position after React renders the tag elements
  useEffect(() => { t.current.invalidate && t.current.invalidate() })

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || document.activeElement?.isContentEditable ||
          document.querySelector('[aria-modal="true"], dialog[open]')) return
      const { selected, lines, onPlace, onUnplace, onSelect } = propsRef.current
      if (t.current.split != null) {
        if (e.key === 'Escape') setCompare(false)
        return
      }
      if (!selected || propsRef.current.measureMode) return
      const tag = (document.activeElement && document.activeElement.tagName) || ''
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
      const line = lines.find((l) => l.uid === selected)
      if (!line || !line.placed) return
      const baseStep = propsRef.current.snapToGrid ? GRID_CM / 100 : 0.05
      const step = baseStep * (e.shiftKey ? 5 : 1)
      const p = { ...line.placed }
      const b = propsRef.current.bounds
      let handled = true
      switch (e.key) {
        case 'ArrowLeft': p.x -= step; break
        case 'ArrowRight': p.x += step; break
        case 'ArrowUp': p.z = Math.max(b ? b.minZ : -14, p.z - step); break
        case 'ArrowDown': p.z = Math.min(b ? b.maxZ : -0.4, p.z + step); break
        case 'r': case 'R': p.rot = (p.rot || 0) + (e.shiftKey ? -ROT_STEP : ROT_STEP); break
        case 'Delete': case 'Backspace': onUnplace(selected); return e.preventDefault()
        case 'Escape': onSelect(null); return
        default: handled = false
      }
      if (handled) {
        e.preventDefault()
        onPlace(selected, p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ---- API for the app ----
  useImperativeHandle(ref, () => ({
    renderState: () => t.current,
    furnitureRoots: () => Array.from(t.current.models?.values() || [], ({group}) => {
      group.updateWorldMatrix(true, true)
      return group
    }),
    direction: () => {
      const st = t.current
      const v = st.orbit.position.clone().sub(st.controls.target).normalize()
      return [v.x, -v.z, v.y]
    },
    // The floor point under a screen position (a drop), clamped to the room; null off the floor.
    floorPointAt(clientX, clientY) {
      const st = t.current
      const c = canvasRef.current
      if (!st.floorAt || !c) return null
      const r = c.getBoundingClientRect()
      const hit = st.floorAt(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1))
      if (!hit) return null
      const p = { x: hit.x, z: hit.z }
      if (room) { p.x = Math.min(room.x1 - 0.2, Math.max(room.x0 + 0.2, p.x)); p.z = Math.min(room.z1 - 0.2, Math.max(room.z0 + 0.2, p.z)) }
      return p
    },
    floorCenter() {
      const st = t.current
      if (room) return { x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2 }
      const hit = st.floorAt && st.floorAt(new THREE.Vector2(0, -0.3), st.camera)
      if (!hit || hit.z > -1.2 || hit.z < -9) return { x: 0, z: -3 }
      return { x: hit.x, z: hit.z }
    },
    async exportImage() {
      const st = t.current
      if (!st.renderer) return null
      const hadOutline = st.outline
      if (hadOutline) hadOutline.visible = false
      const gridWas = st.grid.visible
      st.grid.visible = false
      st.renderer.render(st.scene, st.active())
      const img = wrapRef.current.querySelector('.stage-photo')
      const W = st.renderer.domElement.width, H = st.renderer.domElement.height
      const out = document.createElement('canvas')
      out.width = W
      out.height = H
      const ctx = out.getContext('2d')
      if (st.view === 'model' || !img || !img.complete || !img.naturalWidth) { ctx.fillStyle = '#ECE8DE'; ctx.fillRect(0, 0, W, H) }
      else ctx.drawImage(img, 0, 0, W, H)
      ctx.drawImage(st.renderer.domElement, 0, 0, W, H)
      if (hadOutline) hadOutline.visible = true
      st.grid.visible = gridWas
      st.invalidate()
      return out.toDataURL('image/jpeg', 0.92)
    },
  }), [photo, room])

  const selLine = lines.find((l) => l.uid === selected && l.placed)
  const piece = selLine?.product
  const link = piece && !piece.sample && retailerUrl(piece, 'url')
  const photoSrc = piece && retailerUrl(piece, 'image')
  const rotate = (dir) => {
    if (!selLine) return
    onPlace(selLine.uid, { ...selLine.placed, rot: (selLine.placed.rot || 0) + dir * ROT_STEP })
  }

  return (
    <div className="stage-wrap studio-viewport" ref={wrapRef}>
      {!glError && !measureMode && !fitMode && (view === 'model' || canCompare) && (
        <div className="studio-controls" role="group" aria-label="Display options">
          {view === 'model' && <button type="button" aria-label="Reset camera" title="Reset camera" onClick={() => t.current.home?.()}>
            <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 8a7 7 0 1 1 1 6M3 3v5h5"/>
            </svg>
          </button>}
          {view === 'model' && <button type="button" title="View room from above" aria-label="View room from above" onClick={() => t.current.home?.(true)}>Plan view</button>}
          {!comparing && <button type="button" aria-label={`Snap to grid (${GRID_CM} cm)`}
            title={`Snap furniture to a ${GRID_CM} cm grid`} aria-pressed={snapToGrid}
            onClick={() => setSnapToGrid(!snapToGrid)}>
            <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
              <rect x="1.5" y="1.5" width="13" height="13" rx="2"/><path d="M6 2v12m4-12v12M2 6h12M2 10h12"/>
            </svg>
            {snapToGrid ? `Snap · ${GRID_CM} cm` : 'Snap'}
          </button>}
          {canCompare && !comparing && <button type="button" aria-pressed={showTags} onClick={() => setShowTags(!showTags)}>
            <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
              <path d="M2.5 2.5h7l8 8-7 7-8-8z"/><circle cx="6.5" cy="6.5" r="1"/>
            </svg>
            Tags
          </button>}
          {canCompare && <button type="button" aria-pressed={comparing} onClick={() => { setCompare(!compare); onSelect(null) }}>
            <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 4H2v12h4m8-12h4v12h-4M10 1v18"/>
            </svg>
            {comparing ? 'Done' : 'Compare'}
          </button>}
          {!comparing && canClear && <button type="button" aria-label="Empty room" onClick={() => { onClear(); onSelect(null) }}>
            <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10M8.5 9v4m3-4v4"/>
            </svg>
            Empty room
          </button>}
        </div>
      )}
      <div className={'stage-frame' + (view === 'model' ? ' is-model' : '')} style={{ width: frame.w || undefined, height: frame.h || undefined }}>
        {photo && <img className="stage-photo" src={photo.src} alt="Your room" draggable={false} style={{ visibility: view === 'model' ? 'hidden' : 'visible' }} />}
        <canvas ref={canvasRef} className="stage-canvas" aria-label="Room view. Drag furniture to move it." />
        <div className="measure-label num" ref={measureLabelRef} style={{ display: 'none' }} aria-live="polite" />
        {comparing && (
          <div className="studio-compare" style={{ '--divide': split + '%' }}>
            {split >= 17 && <span>Before</span>}
            {split <= 83 && <span className="after">After</span>}
            <div className="studio-divider"><span aria-hidden="true">‹ ›</span></div>
            <input aria-label="Before and after" aria-valuetext={split + '% before'} type="range" min="0" max="100" value={split} onChange={e => setSplit(Number(e.target.value))} />
          </div>
        )}
        <div className="tag-layer" ref={tagLayerRef} hidden={comparing || measureMode || !showTags}>
          {showTags && !comparing && lines.filter((l) => l.placed).map((l) => (
            <button
              key={l.uid}
              data-uid={l.uid}
              title={l.product.name}
              className={'room-tag' + (l.uid === selected ? ' is-selected' : '')}
              onClick={() => onSelect(l.uid)}
            >
              {tags[l.uid]}
            </button>
          ))}
        </div>

        {glError && (
          <div className="stage-notice">
            This device can’t draw 3D right now. You can still browse furniture and prepare carts.
          </div>
        )}

        {fitMode && (
          <div className="fit-panel" role="group" aria-label="Floor fit">
            <p className="fit-title">Line the grid up with your floor</p>
            <p className="fit-help">Each square is 50 cm. Match the grid's lines to floorboards, tiles or the base of the wall.</p>
            <Slider label="Camera height" value={calib.h} min={0.6} max={2.2} step={0.01} fmt={(v) => `${Math.round(v * 100)} cm`} onChange={(v) => onCalib({ ...calib, h: v })} />
            <Slider label="Tilt" value={calib.tilt} min={-45} max={5} step={0.5} fmt={(v) => `${v.toFixed(1)}°`} onChange={(v) => onCalib({ ...calib, tilt: v })} />
            <Slider label="Lens" value={calib.fov} min={30} max={115} step={0.5} fmt={(v) => `${Math.round(v)}°`} onChange={(v) => onCalib({ ...calib, fov: v })} />
            <button className="btn btn-primary btn-block" onClick={() => setFitMode(false)}>Done</button>
          </div>
        )}

      </div>
      {piece && !fitMode && !measureMode && !comparing && (
        <div className="studio-product" role="group" aria-label="Selected piece">
          <div className="studio-chip" style={{ backgroundColor: piece.color }}>
            {photoSrc && <img key={photoSrc} alt="" src={photoSrc} referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true }} />}
          </div>
          <div className="studio-details">
            <div>
              {link
                ? <a href={link} target="_blank" rel="noopener noreferrer" title={piece.name}>{piece.name}</a>
                : <strong title={piece.name}>{piece.name}</strong>}
              <b className="num">{money(piece.price, piece.price % 1 !== 0)}</b>
            </div>
            <div className="num">{storeById[piece.store]?.name} · {dimsText(piece.dims)}</div>
            <small>{t.current.models?.get(selected)?.retail ? 'Retailer model, scaled to fit' : 'Approximate 3D model'}</small>
          </div>
          <button className="studio-dismiss" aria-label="Close product details" onClick={() => onSelect(null)}>×</button>
          <div className="sel-actions">
            <button className="icon-btn" onClick={() => rotate(-1)} title="Rotate left (Shift+R)" aria-label="Rotate left">
              <svg viewBox="0 0 20 20" width="18" height="18"><path d="M4 9a6 6 0 1 1 2 5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M3 4v5h5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
            <button className="icon-btn" onClick={() => rotate(1)} title="Rotate right (R)" aria-label="Rotate right">
              <svg viewBox="0 0 20 20" width="18" height="18"><path d="M16 9a6 6 0 1 0-2 5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M17 4v5h-5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
            <button className="btn btn-quiet" onClick={() => onSwap(selLine.uid)}>Swap</button>
            <button className="btn btn-quiet" onClick={() => onUnplace(selLine.uid)}>Take out</button>
          </div>
        </div>
      )}
    </div>
  )
})

function Slider({ label, value, min, max, step, fmt, onChange }) {
  return (
    <label className="slider">
      <span className="slider-row">
        <span>{label}</span>
        <span className="num">{fmt(value)}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export default Stage
export { KINDS }
