import { attachLamp, lampProfile, SOFT_DAYLIGHT } from '../lib/lighting.js'
import { loadProductMesh, disposeProductMesh } from '../lib/productMesh.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { buildModel, disposeModel } from '../lib/models.js'
import { KINDS, dimsText } from '../lib/catalog.js'
import { buildRoom, disposeRoom, genericBox } from '../lib/roommodel.js'

const CHALK = '#1F4CC9'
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

function makeGrid() {
  const pts = [], major = []
  for (let x = -6; x <= 6; x += 0.5) (Math.abs(x % 1) < 0.01 ? major : pts).push(x, 0.002, 0.2, x, 0.002, -12)
  for (let z = 0; z >= -12; z -= 0.5) (Math.abs(z % 1) < 0.01 ? major : pts).push(-6, 0.002, z, 6, 0.002, z)
  const g = new THREE.Group()
  const mk = (arr, opacity) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3))
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: CHALK, transparent: true, opacity, depthWrite: false }))
  }
  g.add(mk(pts, 0.28), mk(major, 0.7))
  return g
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

const Stage = forwardRef(function Stage(
  { photo, calib, onCalib, fitMode, setFitMode, lines, tags, selected, onSelect, onPlace, onUnplace, onSwap, read, recon, view = 'photo', occlusion = true, measureMode = false, room = null, surfaces = null, study = null, bounds = null, onMeasure = null },
  ref
) {
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const tagLayerRef = useRef(null)
  const measureLabelRef = useRef(null)
  const [frame, setFrame] = useState({ w: 0, h: 0 })
  const [glError, setGlError] = useState(false)
  const t = useRef({}) // three.js state lives here
  const propsRef = useRef({})
  propsRef.current = { lines, selected, onSelect, onPlace, onUnplace, tags, measureMode, bounds, onMeasure }

  // ---- fit the frame to the photo's aspect ratio ----
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el || (view !== 'model' && !photo)) return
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
  }, [photo, view])

  // ---- set up three.js once ----
  useEffect(() => {
    const canvas = canvasRef.current
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true })
    } catch {
      setGlError(true)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.0
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.setClearColor(0x000000, 0)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const studio = new RoomEnvironment()
    const reflections = pmrem.fromScene(studio, 0.04)
    studio.dispose()
    pmrem.dispose()
    scene.environment = reflections.texture
    scene.environmentIntensity = SOFT_DAYLIGHT.reflections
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

    const grid = makeGrid()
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
    const orbit = new THREE.PerspectiveCamera(55, 1.5, 0.05, 80)
    orbit.position.set(0, 3.4, 2.4)

    const st = t.current
    Object.assign(st, {
      renderer, scene, camera, orbit, hemi, sun, grid, items, ground, roomGroup, measureGroup, house, measure: [], view: 'photo',
      models: new Map(), raycaster: new THREE.Raycaster(), floor: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      drag: null, outline: null, frameReq: 0,
    })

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
      if (st.view !== 'model') {
        scene.background = null
        renderer.render(scene, camera)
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
        positionTags()
      })
    }

    // Dollhouse view: hide any wall whose outside faces the viewer, so you always see in.
    const tmp = new THREE.Vector3()
    const cutaway = () => {
      const walls = st.houseModel && st.houseModel.userData.walls
      if (!walls) return
      for (const w of walls) {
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
      st.drag = { uid, obj, off: new THREE.Vector3(hit.x - obj.position.x, 0, hit.z - obj.position.z), moved: false, sx: e.clientX, sy: e.clientY }
      canvas.setPointerCapture(e.pointerId)
      canvas.style.cursor = 'grabbing'
      grid.visible = true
      grid.children.forEach((l) => (l.material.opacity = l.material.opacity > 0.5 ? 0.35 : 0.12))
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
        const b = propsRef.current.bounds
        const x = THREE.MathUtils.clamp(hit.x - d.off.x, b ? b.minX : -7, b ? b.maxX : 7)
        const z = THREE.MathUtils.clamp(hit.z - d.off.z, b ? b.minZ : -14, b ? b.maxZ : -0.4)
        d.obj.position.set(x, 0, z)
        st.invalidate()
        return
      }
      if (hoverReq) return
      hoverReq = requestAnimationFrame(() => {
        hoverReq = 0
        canvas.style.cursor = propsRef.current.measureMode ? 'crosshair' : pick(ndc(e)) ? 'grab' : 'default'
      })
    }
    const endDrag = (e) => {
      const d = st.drag
      if (!d) return
      st.drag = null
      try { canvas.releasePointerCapture(e.pointerId) } catch {}
      canvas.style.cursor = 'grab'
      grid.visible = !!st.fitMode
      grid.children.forEach((l, i) => (l.material.opacity = i === 0 ? 0.28 : 0.7))
      if (d.moved) {
        propsRef.current.onPlace(d.uid, { x: d.obj.position.x, z: d.obj.position.z, rot: d.obj.rotation.y })
      }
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
      wheelTimer = setTimeout(() => propsRef.current.onPlace(sel, { x: obj.position.x, z: obj.position.z, rot: obj.rotation.y }), 160)
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', endDrag)
    canvas.addEventListener('pointercancel', endDrag)
    canvas.addEventListener('wheel', onWheel, { passive: false })

    const chalk = new THREE.MeshBasicMaterial({ color: CHALK, depthTest: false, transparent: true })
    st.drawMeasure = () => {
      for (const c of [...measureGroup.children]) { measureGroup.remove(c); c.geometry && c.geometry.dispose() }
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
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', endDrag)
      canvas.removeEventListener('pointercancel', endDrag)
      canvas.removeEventListener('wheel', onWheel)
      controls.dispose()
      if (st.roomGeo) { st.roomGeo.dispose(); st.occGeo.dispose() }
      if (st.houseModel) disposeRoom(st.houseModel)
      cancelAnimationFrame(st.anim)
      if (st.photoTex) st.photoTex.dispose()
      cancelAnimationFrame(st.frameReq)
      st.models.forEach((m) => disposeModel(m.group))
      st.models.clear()
      grid.children.forEach((l) => l.geometry.dispose())
      ground.geometry.dispose()
      reflections.dispose()
      st.disposeComposer && st.disposeComposer()
      renderer.dispose()
      t.current = {}
    }
  }, [])

  // ---- size ----
  useEffect(() => {
    const st = t.current
    if (!st.renderer || !frame.w) return
    st.renderer.setSize(frame.w, frame.h, false)
    st.camera.aspect = frame.w / frame.h
    st.camera.updateProjectionMatrix()
    st.orbit.aspect = frame.w / frame.h
    st.orbit.updateProjectionMatrix()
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
  }, [photo])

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
    if (st.chalk) { st.house.remove(st.chalk); st.chalk.geometry.dispose(); st.chalk = null }
    cancelAnimationFrame(st.anim)
    if (!room) { applyView(); return }
    const model = buildRoom(room, surfaces, study)
    st.house.add(model)
    st.houseModel = model
    st.roomCenter = { x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2 }
    // First appearance: the generic box stretches to the measured room, then the model rises into it.
    if (!st.shownRoom) {
      st.shownRoom = true
      const from = { x0: -2, x1: 2, z0: -2, z1: 2, height: 2.6 }
      const chalk = genericBox(from)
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
        chalk.material.opacity = 0.8 * (1 - rise * 0.85)
        st.invalidate()
        if (k < 1) st.anim = requestAnimationFrame(step)
      }
      model.scale.y = 0.001
      st.anim = requestAnimationFrame(step)
    }
    applyView()
  }, [room, surfaces, study])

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
    if (entering) {
      const c = st.roomCenter || { x: 0, z: -3 }
      // A dollhouse view from above the back right corner, looking into the room.
      const span = room ? Math.max(room.x1 - room.x0, room.z1 - room.z0) : 4
      st.controls.target.set(c.x, 0.4, c.z)
      st.orbit.position.set(c.x + span * 0.55, (room ? room.height : 2.6) + span * 0.8, c.z + span * 0.95)
      st.orbit.lookAt(st.controls.target)
      st.controls.update()
    }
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
    st.grid.visible = fitMode
    st.invalidate()
  }, [fitMode])

  // ---- sync placed lines to models ----
  useEffect(() => {
    const st = t.current
    if (!st.items) return
    const live = new Set()
    for (const line of lines) {
      if (!line.placed) continue
      live.add(line.uid)
      let m = st.models.get(line.uid)
      if (m && m.productId !== line.product.id) {
        st.items.remove(m.group)
        disposeModel(m.group)
        st.models.delete(line.uid)
        m = null
      }
      if (!m) {
        const group = buildModel(line.product)
        group.userData.uid = line.uid
        group.userData.kind = line.product.kind
        const proxy = [...group.children]
        const lamp = lampProfile(line.product)
        if (lamp) group.userData.releaseLamp = attachLamp(group, lamp)
        const fp = group.userData.footprint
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
        }
        if (line.product.kind === 'rug') group.renderOrder = -1
        st.items.add(group)
        m = { group, productId: line.product.id }
        st.models.set(line.uid, m)
        if (line.product.modelUrl) {
          loadProductMesh(line.product).then(mesh => {
            if (t.current.models?.get(line.uid)?.group !== group) { disposeProductMesh(mesh); return }
            proxy.forEach(o => { o.removeFromParent(); disposeModel(o) })
            group.userData.releaseProductMesh = () => {
              mesh.removeFromParent()
              disposeProductMesh(mesh)
            }
            group.add(mesh)
            st.invalidate()
          }).catch(() => {}) // Keep the dimensioned preview if the store asset is unavailable.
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
        disposeModel(m.group)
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
      st.outline = null
    }
    const m = selected && st.models.get(selected)
    if (m) {
      st.outline = selectionOutline(m.group.userData.footprint)
      m.group.add(st.outline)
    }
    st.invalidate()
  }, [selected, lines])

  // tags re-position after React renders the tag elements
  useEffect(() => { t.current.invalidate && t.current.invalidate() })

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e) => {
      const { selected, lines, onPlace, onUnplace, onSelect } = propsRef.current
      if (!selected) return
      const tag = (document.activeElement && document.activeElement.tagName) || ''
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
      const line = lines.find((l) => l.uid === selected)
      if (!line || !line.placed) return
      const step = e.shiftKey ? 0.25 : 0.05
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
      if (!st.renderer || !photo) return null
      const hadOutline = st.outline
      if (hadOutline) hadOutline.visible = false
      const gridWas = st.grid.visible
      st.grid.visible = false
      st.renderer.render(st.scene, st.active())
      const img = new Image()
      img.src = photo.src
      await img.decode().catch(() => {})
      const W = st.renderer.domElement.width, H = st.renderer.domElement.height
      const out = document.createElement('canvas')
      out.width = W
      out.height = H
      const ctx = out.getContext('2d')
      if (st.view === 'model') { ctx.fillStyle = '#E7E7E2'; ctx.fillRect(0, 0, W, H) }
      else ctx.drawImage(img, 0, 0, W, H)
      ctx.drawImage(st.renderer.domElement, 0, 0, W, H)
      if (hadOutline) hadOutline.visible = true
      st.grid.visible = gridWas
      st.invalidate()
      return out.toDataURL('image/jpeg', 0.92)
    },
  }), [photo, room])

  const selLine = lines.find((l) => l.uid === selected && l.placed)
  const rotate = (dir) => {
    if (!selLine) return
    onPlace(selLine.uid, { ...selLine.placed, rot: (selLine.placed.rot || 0) + dir * ROT_STEP })
  }

  return (
    <div className="stage-wrap" ref={wrapRef}>
      <div className={'stage-frame' + (view === 'model' ? ' is-model' : '')} style={{ width: frame.w || undefined, height: frame.h || undefined }}>
        {photo && <img className="stage-photo" src={photo.src} alt="Your room" draggable={false} style={{ visibility: view === 'model' ? 'hidden' : 'visible' }} />}
        <canvas ref={canvasRef} className="stage-canvas" aria-label="Room view. Drag furniture to move it." />
        <div className="measure-label num" ref={measureLabelRef} style={{ display: 'none' }} aria-live="polite" />
        <div className="tag-layer" ref={tagLayerRef} aria-hidden="true">
          {lines.filter((l) => l.placed).map((l) => (
            <button
              key={l.uid}
              data-uid={l.uid}
              tabIndex={-1}
              className={'room-tag' + (l.uid === selected ? ' is-selected' : '')}
              onPointerDown={(e) => { e.stopPropagation(); onSelect(l.uid) }}
            >
              {tags[l.uid]}
            </button>
          ))}
        </div>

        {glError && (
          <div className="stage-notice">
            This browser can't draw 3D right now, so pieces won't appear in the photo. You can still search, build a schedule and check out.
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

        {selLine && !fitMode && (
          <div className="sel-bar" role="toolbar" aria-label="Selected piece">
            <div className="sel-info">
              <span className="sel-tag">{tags[selLine.uid]}</span>
              <span className="sel-name">{selLine.product.name}</span>
              <span className="sel-dims">{dimsText(selLine.product.dims)}</span>
            </div>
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
