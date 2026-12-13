import Ultra from './components/Ultra.jsx'
import BrowserUltra from './components/BrowserUltra.jsx'
import { refineFinish, windowViews } from './lib/scanFinishes.js'
import { featuredRoom, furnitureSwatches, loadFeaturedAssets, studyAsset } from './lib/featuredRoom.js'
import { studyPhotos } from './lib/studyPhotos.js'
import { findPatch, samplePatch } from './lib/surfaces.js'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Logo from './components/Logo.jsx'
import Stage from './components/Stage.jsx'
import Brief from './components/Brief.jsx'
import Finds from './components/Finds.jsx'
import Schedule from './components/Schedule.jsx'
import Checkout from './components/Checkout.jsx'
import OrderConfirmation from './components/OrderConfirmation.jsx'
import Tape from './components/Tape.jsx'
import { KINDS, STORES, SHOPPING_STORES, roomById, money } from './lib/catalog.js'
import { analyzePhoto, downscale, loadImage } from './lib/analyze.js'
import { matchesBrief, rank } from './lib/suggest.js'
import { search, api, savedStores } from './lib/string.js'
import { chooseFurniture } from './lib/furnishing.js'
import { freeSpot } from './lib/layout.js'
import { orderSummary } from './lib/orders.js'
import { estimateDepth, segment } from './lib/depth.js'
import { reconstruct, clampToRoom } from './lib/reconstruct.js'
import { analyzeScan, fuseRoom, photoPixels, roomBounds } from './lib/scan.js'
import { lineSegments } from './lib/vp.js'
import { PIECE_MIME } from './lib/dnd.js'
import FloorPlanSheet from './components/AddressPlan.jsx'
import { Start, Concepts } from './components/Studio.jsx'
import Account from './components/Account.jsx'
import Watch from './components/Watch.jsx'
import { generateDesigns, parseRevision, validatePlacement } from './lib/designs.js'
import { exampleRoom, profile, today, roomBasis, floorPlanLabel, roomFromFloorPlan } from './lib/rooms.js'
import { Capture, UploadReview, askMotionPermission, fovFor } from './components/Scan.jsx'

const STORAGE_KEY = 'plumb.studio.v1'
const PHOTO_CALIB = { h: 1.3, tilt: -15, fov: 55 }
const DEFAULT_BRIEF = {
  room: 'living',
  styles: ['minimal'],
  colors: [],
  budget: 3000,
  zip: '',
  stores: ['ikea'],
  kinds: [],
  quantities: {},
  sizes: {},
}
function load() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || {}
  } catch {
    return {}
  }
}

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4)

// What stays when the room is emptied: the openings and what hangs in them.
const KEEP_ON_WALL = new Set(['window', 'glazing', 'door', 'curtain', 'radiator'])

const emptied = (r) => ({
  ...r,
  items: [],
  wallSystems: [],
  wallItems: r.wallItems.filter((i) => KEEP_ON_WALL.has(i.kind)),
  cleared: r,
})

function readConfirmation() {
  try {
    if (location.hash !== '#order-confirmation') return null
    const saved = JSON.parse(sessionStorage.getItem('plumb.confirmation.v1'))
    if (!saved || typeof saved.id !== 'string' || !['Bilt', 'Retailers'].includes(saved.provider) ||
        !Array.isArray(saved.lines) || !saved.lines.length || !Number.isFinite(saved.total) || !Number.isFinite(saved.points)) return null
    return { ...saved, emailStatus: saved.emailStatus === 'sending' ? 'failed' : saved.emailStatus }
  } catch { return null }
}

export default function App() {
  const saved = useMemo(load, [])
  const [scan, setScan] = useState(saved.scan || null) // { shots, camHeight, sample }
  const [room, setRoom] = useState(Object.hasOwn(saved, 'room') ? saved.room : saved.scan ? null : featuredRoom)
  const [read, setRead] = useState(saved.read || null)
  const photoPalette = useRef(saved.read || null)
  const [floorPlan, setFloorPlan] = useState(saved.floorPlan || saved.room?.floorPlan || null)
  const planRef = useRef(floorPlan)
  const [planSource, setPlanSource] = useState(null)
  const [planOpen, setPlanOpen] = useState(false)
  function rememberPlan(plan, source = null) {
    planRef.current = plan
    setFloorPlan(plan)
    setPlanSource(source ? { image: source.image, label: source.label, source: source.source } : null)
  }
  const [capturing, setCapturing] = useState(false)
  const [pending, setPending] = useState(null) // uploaded photos awaiting a wall check
  const [build, setBuild] = useState({ state: 'idle' }) // running: { step, shots: [status] }
  const [analyses, setAnalyses] = useState(null)
  const [study, setStudy] = useState(null)
  const [ultraMaps,setUltraMaps] = useState(null)
  const [surfaces, setSurfaces] = useState({})
  const [useTextures, setUseTextures] = useState(true)
  const [renderReference, setRenderReference] = useState(null)
  const featured = room?.featured === true
  useEffect(() => {
    if (!featured) return
    let active = true
    loadFeaturedAssets().then(({study, surfaces}) => {
      if (!active) return
      setStudy(study)
      setSurfaces(surfaces)
    }).catch(() => { if (active) say('Study textures could not be loaded.') })
    return () => { active = false }
  }, [featured])

  // A large saved project can retain the measured room but omit the photos.
  // Rebuild its relief from measured colors while any full scan is reloading.
  const uploaded = !!room?.cameras && !featured
  useEffect(() => {
    if (!uploaded || surfaces.floor || !room) return
    let active = true
    loadFeaturedAssets().then(library => {
      if (!active) return
      setSurfaces(old => old.floor ? old : {
        floor: refineFinish('floor', room, null, library.surfaces),
        wall: refineFinish('wall', room, null, library.surfaces),
        swatches: furnitureSwatches(library.study),
      })
    }).catch(() => {})
    return () => { active = false }
  }, [uploaded, room, surfaces.floor])

  const [rawTick, setRawTick] = useState(0)
  const raw = useRef(new Map()) // shot id -> { depth, seg, px }
  const [brief, setBrief] = useState({ ...DEFAULT_BRIEF, ...(saved.brief || {}) })
  const [lines, setLines] = useState(saved.lines || [])
  const [results, setResults] = useState(saved.results || null)
  const [run, setRun] = useState(saved.run || {})
  const [step, setStep] = useState(0)
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState({})
  const liveAccess = useRef(false)
  liveAccess.current = Boolean(user && status.live)
  const [design, setDesign] = useState(saved.design || 0)
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    api('status')
      .then(setStatus)
      .catch(() => setStatus({ live: false, static: true }))
  }, [])
  const panel = useRef(null)

  const [tab, setTab] = useState(saved.lines && saved.lines.length ? 'schedule' : 'brief')
  const [selected, setSelected] = useState(null)

  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState(null)
  const [swap, setSwap] = useState(null)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [confirmation, setConfirmation] = useState(readConfirmation)
  useEffect(() => {
    if (confirmation) { try { sessionStorage.setItem('plumb.confirmation.v1', JSON.stringify(confirmation)) } catch {} }
  }, [confirmation])
  useEffect(() => {
    const onHash = () => setConfirmation(readConfirmation())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  const [toast, setToast] = useState(null)
  const [photoError, setPhotoError] = useState(null)
  const [loadingPhoto, setLoadingPhoto] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [snapToGrid, setSnapToGrid] = useState(saved.snapToGrid === true)
  const stageRef = useRef(null)
  const fileRef = useRef(null)
  const buildId = useRef(0)
  const briefVersion = useRef(0)
  const toastTimer = useRef(0)
  const searchAbort = useRef(null)

  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
  }, [tab, searching])
  function editBrief(next) {
    searchAbort.current?.abort()
    briefVersion.current++
    setSearching(false)
    setSearchError(null)
    setResults(null)
    setSwap(null)
    setRun({})
    setCheckoutOpen(false)
    setSelected(null)
    if (lines.length) setLines([])
    if (next.room !== brief.room && !room) rememberPlan(null)
    setBrief(next)
  }
  function project() {
    const data = { version: 1, scan, room, floorPlan, read, brief, lines, results, run, design, snapToGrid }
    if (new Blob([JSON.stringify(data)]).size > 3500000) {
      if (!room) return null
      return { ...data, scan: null }
    }
    return data
  }
  const restore = (data) => {
    if (data?.version !== 1 || !data.room || !roomById[data.brief?.room] || !Array.isArray(data.lines))
      throw Error('This project is incomplete.')
    startOver()
    rememberPlan(data.floorPlan || data.room.floorPlan || null)
    setBrief({ ...DEFAULT_BRIEF, ...data.brief })
    setRun(data.run || {})
    setRoom(data.room)
    setLines(data.lines)
    setRead(data.read)
    photoPalette.current = data.read
    setResults(data.results)
    setSnapToGrid(data.snapToGrid === true)
    setDesign(data.design || 0)
    setScan(data.scan)
    setTab(data.results ? 'finds' : 'brief')
    if (data.scan?.shots?.length)
      runBuild(data.scan.shots, data.scan.camHeight, { quiet: true, auto: data.scan.heightAuto !== false })
  }
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(project()))
    } catch {
      sessionStorage.removeItem(STORAGE_KEY)
    }
  }, [scan, room, floorPlan, read, brief, lines, results, run, design, snapToGrid])

  // ---- the scan: models per photo, then the box fit ----
  const shots = scan ? scan.shots : []
  const camHeight = scan ? scan.camHeight : 1.35
  const shot = shots[0] || null
  const photo = shot ? { src: shot.src, w: shot.w, h: shot.h } : null
  const an = analyses && analyses[shots.indexOf(shot)]
  const camPos = room && room.cameras ? room.cameras[shots.indexOf(shot)] : null
  const calib = shot
    ? {
        h: (an && an.camHeight) || camHeight,
        tilt: an && an.tilt != null ? an.tilt : shot.calib.tilt,
        fov: (an && an.fov) || shot.calib.fov,
        yaw: camPos ? camPos.yaw : shot.yaw,
        roll: (an && an.roll) || 0,
        x: camPos ? camPos.x : 0,
        z: camPos ? camPos.z : 0,
      }
    : PHOTO_CALIB

  const readShot = async (s, onStage) => {
    const [d, g, px, big, small] = await Promise.all([
      estimateDepth(s.src, (m) => onStage && onStage(m.stage)),
      segment(s.src, (m) => onStage && onStage(m.stage)),
      photoPixels(s.src),
      photoPixels(s.src, 1024),
      photoPixels(s.src, 640),
    ])
    // Straight lines calibrate the lens; the sharper copy is resampled into wall orthophotos.
    raw.current.set(s.id, { depth: d, seg: g, px, big, lines: lineSegments(small) })
    return raw.current.get(s.id)
  }

  const solve = (list, h, autoScale = true) => {
    const results = analyzeScan(
      list,
      list.map((s) => raw.current.get(s.id)),
      h,
      { autoScale },
    )
    const solved = results.find((a) => a && a.camHeight)
    return {
      results,
      room: results.some((a) => a && a.ok) ? fuseRoom(list, results, planRef.current) : null,
      height: solved ? solved.camHeight : h,
    }
  }

  // A re-fitted room keeps an emptied room empty (the background re-read after a reload included).
  const applyFit = (fitted) => setRoom((prev) => (prev && prev.cleared && fitted ? emptied(fitted) : fitted))

  function updatePhotoFit(fitted) {
    const next = room?.cleared ? emptied(fitted) : fitted
    setRoom(next)
    if (searching) {
      runSearch(!!(user && status.live), brief, next, lines, '', photoPalette.current)
      return
    }
    if (!results) return
    const designs = generateDesigns({ products: results.ranked.map(r => r.product), brief, room: next, read, lines })
    setResults({ ...results, designs })
    const valid = lines.every(line => !line.placed || validatePlacement(line.product, line.placed, next, lines.filter(l => l.uid !== line.uid)))
    if (!valid) {
      setLines(designs[0]?.lines || [])
      setSelected(null)
    }
    setDesign(0)
  }
  function attachPlan(plan, source) {
    rememberPlan(plan, source)
    setToast(null)
    setPlanOpen(false)
    if (build.state === 'running') return
    if (build.state === 'error' && scan?.shots.length && plan?.width) {
      runBuild(scan.shots, scan.camHeight, { auto: scan.heightAuto !== false })
      return
    }
    if (!room) return
    if (scan?.shots.length) {
      if (analyses?.some(a => a?.ok)) updatePhotoFit(fuseRoom(scan.shots, analyses, plan))
      else runBuild(scan.shots, scan.camHeight, { quiet: true, auto: scan.heightAuto !== false, refit: true })
    } else if (plan?.width || room.floorPlan?.width) {
      updatePhotoFit(roomFromFloorPlan(plan, brief.room))
    } else {
      setRoom({ ...room, floorPlan: plan })
    }
  }

  const runBuild = async (list, h, { quiet = false, auto = true, refit = false, detail = [] } = {}) => {
    const id = ++buildId.current
    const shotStatus = list.map(() => 'waiting')
    const push = (step) => !quiet && setBuild({ state: 'running', step, shots: [...shotStatus] })
    function usePlanEnvelope() {
      if (!planRef.current?.width || (quiet && !refit)) return false
      const palette = photoPalette.current
      const envelope = { ...roomFromFloorPlan(planRef.current, brief.room), photoFitFailed: true }
      if (palette) Object.assign(envelope, { wallColor: palette.wall, floorColor: palette.floor, floorWood: palette.floorIsWood })
      setSurfaces({wall:refineFinish('wall',envelope),floor:refineFinish('floor',envelope)})
      setRoom(envelope)
      setBuild({ state: 'idle' })
      if (!quiet) runSearch(liveAccess.current, brief, envelope, [], '', palette)
      return true
    }

    try {
      for (let i = 0; i < list.length; i++) {
        shotStatus[i] = 'depth'
        push(`Reading wall ${i + 1} of ${list.length}`)
        await readShot(list[i], (stage) => {
          if (buildId.current !== id) return
          shotStatus[i] = /seg/.test(stage) ? 'surfaces' : 'depth'
          push(
            stage.startsWith('loading')
              ? 'Loading the vision models (first time only)'
              : `Reading wall ${i + 1} of ${list.length}`,
          )
        })
        if (buildId.current !== id) return
        shotStatus[i] = 'done'
        push(`Reading wall ${i + 1} of ${list.length}`)
      }
      push(planRef.current?.width ? 'Fitting photos to floor-plan dimensions' : 'Fitting the room')
      const { results, room: fitted, height } = solve(list, h, auto)
      if (buildId.current !== id) return
      // A desk in view sets the scale; show the phone height that implies.
      if (Math.abs(height - h) > 0.005) setScan((sc) => (sc ? { ...sc, camHeight: height } : sc))
      setAnalyses(results)
      setRawTick((t) => t + 1)
      if (!fitted) {
        if (usePlanEnvelope()) return
        if (!quiet)
          setBuild({
            state: 'error',
            message:
              'Inlay couldn’t find the floor in these photos. Retake them standing back a little, with the line where the floor meets the wall in view.',
          })
        return
      }
      push('Sampling floor and wall finishes')
      const finishes = {}
      for (const kind of ['floor', 'wall']) {
        try {
          const patch = findPatch(list.map(s => raw.current.get(s.id)), results, kind)
          if (!patch) continue
          const src = detail[patch.index] || list[patch.index].src
          const pixels = await photoPixels(src, detail[patch.index] ? 2560 : list[patch.index].w)
          if (id !== buildId.current) return
          finishes[kind] = samplePatch(patch, pixels, kind)
          finishes[kind].crosswise = Math.abs(list[patch.index].yaw % 180) === 90
        } catch (e) {
          console.warn('Using the default finish for', kind, e)
        }
      }
      if (id !== buildId.current) return
      const details = list[0]?.calibrated ? await studyPhotos(list,detail) : null
      if (id !== buildId.current) return
      push('Building surface relief and reflections')
      const library = await loadFeaturedAssets().catch(() => null)
      if (id !== buildId.current) return
      for (const kind of ['floor','wall']) {
        finishes[kind] = refineFinish(kind, fitted, finishes[kind], library?.surfaces)
      }
      if (!details) {
        if (library) finishes.swatches = furnitureSwatches(library.study)
        try {
          finishes.views = windowViews(fitted,list,results,list.map(s => raw.current.get(s.id)))
        } catch (error) { console.warn('Window photo unavailable',error) }
      }
      setUltraMaps(null)
      setStudy(details)
      setSurfaces(finishes)
      if (refit) updatePhotoFit(fitted)
      else if (!quiet) applyFit(fitted)
      if (!quiet) {
        setBuild({ state: 'idle' })
        runSearch(liveAccess.current, brief, emptied(fitted), [], '', photoPalette.current, true)
        const failed = results.filter((a) => !a || !a.ok).length
        say(
          failed
            ? `Room fitted from ${list.length - failed} of ${list.length} photos.`
            : `Room fitted: ${fitted.width.toFixed(1)} × ${fitted.depth.toFixed(1)} m.`,
        )
      }
    } catch (e) {
      if (buildId.current !== id || usePlanEnvelope()) return
      if (!quiet) setBuild({ state: 'error', message: e.message })
      if (quiet) setRawTick((t) => t + 1)
    }
  }

  // After a reload the room model comes back from storage at once; re-read the photos quietly so
  // the photo views get occlusion and fitted tilts again.
  useEffect(() => {
    if (scan && scan.shots.length && !raw.current.size)
      runBuild(scan.shots, scan.camHeight, { quiet: !!saved.room, auto: scan.heightAuto !== false })
  }, [])

  // Where the room's scale comes from, in words.
  const scaleInfo =
    analyses && analyses.find((a) => a && a.scale) ? analyses.find((a) => a && a.scale).scale : null
  // Photos carry no absolute size: without a known length the scale is an estimate, and we say how good.
  const exactScale = !!(scan && scan.scaleFrom === 'length')
  const scaleNote = room?.photoFitFailed ? 'Floor plan dimensions. Photos retained for reference.'
    : floorPlan?.width ? roomBasis(room) + ' · photo reconstruction.'
    : floorPlan?.kind === 'unscaled' ? 'Photo-estimated dimensions · unscaled plan attached.'
    : exactScale
    ? 'Scale calibrated with your measurement.'
    : scan && scan.heightAuto === false
      ? 'Scale from the phone height you typed.'
      : scaleInfo && scaleInfo.from === 'desk'
        ? 'Scale estimated from the desk height, verify with a measurement.'
        : scaleInfo && scaleInfo.from === 'door'
          ? 'Scale estimated from a door, verify with a measurement.'
          : 'Scale estimated from a typical phone height, verify before buying.'

  const startScan = (list, opts = {}) => {
    const sc = {
      shots: list.map((s, i) => ({
        id: s.id || Math.random().toString(36).slice(2, 9),
        ...s,
        yaw: s.yaw != null ? s.yaw : -90 * i,
      })),
      camHeight: opts.camHeight || 1.35,
      heightAuto: true,
      sample: !!opts.sample,
    }
    setStudy(null)
    setUltraMaps(null)
    setSurfaces({})
    setUseTextures(true)
    raw.current.clear()
    setAnalyses(null)
    setScan(sc)
    setRoom(null)
    setBrief((b) => ({ ...b, keep: [], replace: [] }))
    setLines([])
    setResults(null)
    setRun({})
    setTab('brief')
    setSwap(null)
    setDesign(0)
    searchAbort.current?.abort()
    setSelected(null)
    setCapturing(false)
    setPhotoError(null)
    photoPalette.current = null
    const version = buildId.current + 1
    loadImage(sc.shots[0].src)
      .then((img) => {
        if (buildId.current !== version) return
        photoPalette.current = analyzePhoto(img)
        setRead(photoPalette.current)
      })
      .catch(() => {})
    runBuild(sc.shots, sc.camHeight, { detail: opts.detail })
  }

  // Occlusion in the photo views comes from the depth of the photo you're looking through.
  const shotDepth = shot && raw.current.get(shot.id)
  const recon = useMemo(
    () =>
      shotDepth && photo
        ? reconstruct(shotDepth.depth, photo, { h: calib.h, tilt: calib.tilt, fov: calib.fov })
        : null,
    [shotDepth, rawTick, photo && photo.src, calib.h, calib.tilt, calib.fov],
  )
  const bounds = useMemo(() => roomBounds(room), [room])
  const existing = useMemo(
    () =>
      room
        ? room.items.map((o) => ({
            product: { kind: o.kind === 'rug' ? 'rug' : 'existing', dims: { w: o.w * 100, d: o.d * 100 } },
            placed: { x: o.x, z: o.z, rot: o.rot },
          }))
        : [],
    [room],
  )

  const say = useCallback((msg) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2800)
  }, [])

  // ---- tags: SO-01, SO-02, LT-01 … in schedule order ----
  const tags = useMemo(() => {
    const n = {},
      out = {}
    for (const l of lines) {
      const pre = (KINDS[l.product.kind] || { tag: 'XX' }).tag
      n[pre] = (n[pre] || 0) + 1
      out[l.uid] = `${pre}-${String(n[pre]).padStart(2, '0')}`
    }
    return out
  }, [lines])

  const openLines = lines.filter((l) => !l.ordered)
  const openSummary = orderSummary(openLines, brief.zip)

  // ---- getting photos ----
  const startCamera = async () => {
    await askMotionPermission()
    setPhotoError(null)
    setCapturing(true)
  }

  // Uploaded photos go to a review step first, where each one gets a wall.
  const readFile = (f) =>
    new Promise((res, rej) => {
      const r = new FileReader()
      r.onload = () => res(r.result)
      r.onerror = () => rej(new Error(`${f.name} could not be read.`))
      r.readAsDataURL(f)
    })

  // iPhone photos are HEIC. Safari opens them natively; everywhere else they're converted to JPEG
  // on this device by libheif, loaded only when a HEIC file actually arrives.
  const looksHeic = (f) => /heic|heif/i.test(f.type) || /\.hei[cf]$/i.test(f.name)
  const sniffHeic = async (f) => {
    const head = new Uint8Array(await f.slice(0, 32).arrayBuffer())
    const brand = String.fromCharCode(...head.slice(4, 12))
    return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(brand)
  }
  const openPhoto = async (f) => {
    const heic = looksHeic(f) || (await sniffHeic(f))
    if (!heic) return loadImage(await readFile(f))
    try {
      return await loadImage(await readFile(f)) // Safari
    } catch {}
    const { heicTo } = await import('heic-to/csp')
    const jpeg = await heicTo({ blob: f, type: 'image/jpeg', quality: 0.92 })
    return loadImage(await readFile(jpeg))
  }

  const onFiles = async (fileList) => {
    const all = [...(fileList || [])].filter(Boolean)
    if (!all.length) return
    const previous = pending || (scan?.shots || []).map(s => ({
      ...s, key: s.id, wall: ((Math.round(-s.yaw / 90) % 4) + 4) % 4,
    }))
    const slots = 8 - previous.length
    if (slots <= 0) {
      setPending(previous)
      setPhotoError('Remove a photo to make room for another.')
      return
    }
    const files = all
      .filter((f) => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp|avif)$/i.test(f.name))
      .slice(0, slots)
    if (!files.length) {
      setPhotoError('Those files aren’t photos. Choose JPEG, PNG or WebP images.')
      return
    }
    setCapturing(false)
    setPhotoError(null)
    setLoadingPhoto(true)
    const added = []
    const failed = []
    for (const f of files) {
      try {
        const img = await openPhoto(f)
        const small = downscale(img, 1280)
        added.push({ detail: downscale(img, 2560, .95).src, key: Math.random().toString(36).slice(2, 9), src: small.src, w: small.w, h: small.h, name: f.name })
      } catch {
        failed.push(f)
      }
    }
    setLoadingPhoto(false)
    if (failed.length) {
      setPhotoError(
        `${failed.map((f) => f.name).join(', ')} couldn’t be opened. ${failed.length > 1 ? 'They may be' : 'It may be'} damaged or not a photo.`,
      )
    }
    if (all.length > files.length && !failed.length)
      setPhotoError(`Inlay uses up to 8 photos; the first ${files.length} were added.`)
    if (!added.length) return
    setPending((prev) => {
      const base = prev || previous
      const available = [0, 1, 2, 3].filter(wall => !base.some(photo => photo.wall === wall))
      return [...base, ...added.slice(0, 8 - base.length).map((p, i) => ({ ...p, wall: available[i] ?? ((base.length + i) % 4) }))]
    })
  }

  const buildFromPending = (calibrated = false) => {
    if (!pending || new Set(pending.map(p => p.wall)).size !== 4) return
    const list = pending.map((p) => ({
      calibrated,
      id: p.id || p.key,
      src: p.src,
      w: p.w,
      h: p.h,
      yaw: -90 * p.wall,
      calib: p.calib || { h: 1.35, tilt: -8, fov: fovFor(p.w, p.h) },
      tiltFromSensor: !!p.tiltFromSensor,
    }))
    setPending(null)
    // Photos from a camera roll are usually taken at eye level, not chest height.
    startScan(list, { camHeight: 1.5, detail: pending.map(p => p.detail) })
  }

  function showStage() {
    if (window.matchMedia('(max-width:860px)').matches)
      requestAnimationFrame(() => document.querySelector('.stage-area')?.scrollIntoView({ block: 'start' }))
  }
  const freshRoom = (next) => {
    if (!next.featured) { setStudy(null); setSurfaces({}); setUltraMaps(null) }
    buildId.current++
    raw.current.clear()
    setAnalyses(null)
    setRead(null)
    photoPalette.current = null
    setRoom(next)
    setScan(null)
    setSelected(null)
    setLines([])
    setResults(null)
    setSwap(null)
    setPhotoError(null)
  }
  const choose = (i, data = results) => {
    const option = data?.designs?.[i]
    if (!option) return
    showStage()
    setDesign(i)
    setLines(option.lines)
    setRoom(current => (current?.featured || current?.cameras) && !current.cleared ? emptied(current) : current)
    setSelected(null)
    setSwap(null)
  }
  const runSearch = async (live = false, b = brief, model = room, previous = lines, note = '', designRead = read, previewOriginal = false) => {
    if (live && !user) {
      profile()
      return false
    }
    if (!b.stores.length || b.budget < 1) {
      setSearchError('Choose a store and a positive budget.')
      return false
    }
    searchAbort.current?.abort()
    const ctrl = new AbortController()
    searchAbort.current = ctrl
    const space = model?.cameras && !model.cleared ? emptied(model) : model || exampleRoom()
    if (!model) freshRoom(space)
    setSearching(true)
    setResults(null)
    setLines([])
    setSearchError(null)
    setSwap(null)
    setTab('finds')
    setRun(Object.fromEntries(b.stores.map((store) => [store, { status: 'running', message: 'Starting' }])))
    try {
      const automatic = b.autoFurniture === true || !b.kinds?.length
      if (automatic) {
        const fallback = chooseFurniture(b, space)
        const chosen = user ? await api('furnish', { brief: b, room: { width: space.width, depth: space.depth } }, ctrl.signal).catch(() => null) : null
        if (ctrl.signal.aborted) return false
        b = chosen?.brief?.kinds?.length ? chosen.brief : fallback
        setBrief(b)
        note = [note, 'Inlay selected furniture for your room and theme.'].filter(Boolean).join(' ')
      }
      const res = await search(
        b,
        designRead,
        (ev) => {
          if (!ctrl.signal.aborted) setRun((r) => ({ ...r, [ev.store]: ev }))
        },
        ctrl.signal,
        live,
      )
      if (ctrl.signal.aborted) return false
      res.designs = generateDesigns({
        products: res.ranked.map((r) => r.product),
        brief: b,
        room: space,
        read: designRead,
        lines: previous,
      })
      res.note = note
      setResults(res)
      setDesign(previewOriginal ? -1 : 0)
      if (!previewOriginal && res.designs.length) choose(0, res)
      return true
    } catch (e) {
      if (!ctrl.signal.aborted) setSearchError(e.message)
      return false
    } finally {
      if (searchAbort.current === ctrl) setSearching(false)
    }
  }
  const revise = async (text) => {
    setEditing(true)
    setSearchError(null)
    const version = buildId.current, draftVersion = briefVersion.current
    try {
      let next,
        engine = 'local'
      if (user && status.ai) {
        const changes = await api('revise', {
          text,
          brief,
          today: today(),
          lines: lines.map(({ product: { price, store, kind } }) => ({ product: { price, store, kind } })),
        })
        next = changes.brief
        engine = changes.engine
      } else next = parseRevision(text, brief, lines)
      if (JSON.stringify(next.kinds) !== JSON.stringify(brief.kinds) ||
          JSON.stringify(next.quantities) !== JSON.stringify(brief.quantities) ||
          JSON.stringify(next.sizes) !== JSON.stringify(brief.sizes)) {
        next = { ...next, autoFurniture: false, furnitureConstraints: undefined }
      }
      if (version !== buildId.current || draftVersion !== briefVersion.current) return false
      if (JSON.stringify(next) === JSON.stringify(brief))
        throw Error('Try “Keep the sofa and spend $200 less” or “Use Japandi style”.')
      if (
        !next.kinds.length ||
        !next.stores.length ||
        next.budget < 1 ||
        next.stores.some((s) => !SHOPPING_STORES.includes(s))
      )
        throw Error('Choose a supported store, at least one piece and a positive budget.')
      const note =
        (engine === 'ai' ? 'AI edit' : 'Local edit') +
        ' · ' +
        money(next.budget, true) +
        ' limit' +
        (next.deliveryBy ? ' · by ' + next.deliveryBy : '')
      setBrief(next)
      const retry =
        JSON.stringify(next.sizes || {}) !== JSON.stringify(brief.sizes || {}) ||
        JSON.stringify(next.quantities || {}) !== JSON.stringify(brief.quantities || {}) ||
        next.zip !== brief.zip || next.deliveryFrom !== brief.deliveryFrom || next.deliveryBy !== brief.deliveryBy ||
        next.strictDelivery !== brief.strictDelivery || next.budget !== brief.budget || next.stores.some((s) => !brief.stores.includes(s)) || next.kinds.some((k) => !brief.kinds.includes(k))
      if (retry) return await runSearch(results.live, next, room, lines, note)
      const designs = generateDesigns({
        products: results.ranked.map((r) => r.product),
        brief: next,
        room,
        read,
        lines,
      })
      const updated = { ...results, ranked: rank(results.ranked.map((option) => option.product), next, read), designs, note }
      setResults(updated)
      setDesign(0)
      if (designs.length) choose(0, updated)
      else setLines([])
      return true
    } catch (e) {
      setSearchError(e.message)
      return false
    } finally {
      setEditing(false)
    }
  }
  const openStudy = () => {
    rememberPlan(null)
    freshRoom(featuredRoom)
    setTab('brief')
  }

  const tryExample = (office = false) => {
    rememberPlan(null)
    const space = exampleRoom()
    freshRoom(space)
    const stores = brief.stores.filter((s) => savedStores.has(s))
    const b = office
      ? {
          ...DEFAULT_BRIEF,
          room: 'office',
          styles: ['midcentury'],
          stores: ['nathan'],
          budget: 900,
          kinds: ['desk', 'chair', 'shelf'],
        }
      : { ...brief, stores: stores.length ? stores : ['ikea'] }
    setBrief(b)
    runSearch(false, b, space, [])
  }
  // ---- placing ----
  const center = () => (stageRef.current ? stageRef.current.floorCenter() : { x: 0, z: -3 })

  // at: a floor point (from a drop) to put it near; otherwise the middle of the room.
  const placeProduct = (product, at = null) => {
    if (!Object.hasOwn(KINDS, product?.kind) || !results?.ranked.some((x) => x.product.id === product.id))
      return
    product = results.ranked.find((x) => x.product.id === product.id).product
    if (!matchesBrief(product, brief) || !brief.kinds.includes(product.kind)) return
    if (orderSummary([...lines, { product }], brief.zip).total > brief.budget) {
      say('Adding this piece would exceed your room budget.')
      return
    }
    const id = uid()
    const line = {
      uid: id,
      product,
      placed: room
        ? freeSpot(product, [...existing, ...lines], at || center(), 0, bounds.maxZ - 0.3, bounds, snapToGrid)
        : null,
    }
    setLines((ls) => [...ls, line])
    showStage()
    setSelected(room ? id : null)
    const tagPre = KINDS[product.kind].tag
    const n = lines.filter((l) => KINDS[l.product.kind].tag === tagPre).length + 1
    say(
      room
        ? `${tagPre}-${String(n).padStart(2, '0')} placed. Drag it where it belongs.`
        : `${product.name} added to the schedule.`,
    )
  }

  const onPlace = useCallback((id, placed) => {
    setLines((ls) => ls.map((l) => l.uid === id
      ? { ...l, placed: clampToRoom(placed, l.product, bounds, snapToGrid) }
      : l))
  }, [bounds, snapToGrid])
  const conflict = useMemo(
    () =>
      room &&
      lines.some(
        (l) =>
          l.placed &&
          !validatePlacement(
            l.product,
            l.placed,
            room,
            lines.filter((o) => o.uid !== l.uid),
          ),
      ),
    [lines, room],
  )

  const onUnplace = useCallback((id) => {
    setLines((ls) => ls.map((l) => (l.uid === id ? { ...l, placed: null } : l)))
    setSelected(null)
  }, [])
  const placeLine = (id) => {
    const line = lines.find((l) => l.uid === id)
    if (!line) return
    onPlace(
      id,
      freeSpot(line.product, [...existing, ...lines.filter((l) => l.uid !== id)], center(),
        0, bounds ? bounds.maxZ - 0.3 : -0.8, bounds, snapToGrid),
    )
    setSelected(id)
  }
  const removeLine = (id) => {
    setLines((ls) => ls.filter((l) => l.uid !== id))
    if (selected === id) setSelected(null)
    if (swap && swap.uid === id) setSwap(null)
  }
  const startSwap = (id) => {
    const line = lines.find((l) => l.uid === id)
    if (!line) return
    if (!results) {
      say('Run a search first to find alternatives.')
      setTab('brief')
      return
    }
    setSwap({ uid: id, kind: line.product.kind, productId: line.product.id })
    setTab('finds')
  }
  const swapIn = (product) => {
    if (!swap || swap.kind !== product.kind || !matchesBrief(product, brief)) return
    const line = lines.find((l) => l.uid === swap.uid)
    if (!line || (line.placed && !validatePlacement(product, line.placed, room, lines.filter((l) => l.uid !== line.uid)))) {
      say('This piece needs more clearance in that spot.')
      return
    }
    if (orderSummary(lines.map((l) => l.uid === line.uid ? { ...l, product } : l), brief.zip).total > brief.budget) {
      say('This swap would exceed the room budget.')
      return
    }
    setLines((ls) => ls.map((l) => (l.uid === swap.uid ? { ...l, product, ordered: undefined } : l)))
    setSelected(swap.uid)
    say(`Swapped in ${product.name}.`)
    setSwap(null)
  }

  const onSelect = useCallback((id) => setSelected(id), [])

  const startOver = () => {
    setStep(user ? 1 : 0)
    rememberPlan(null)
    setPlanOpen(false)
    setConfirmReset(false)
    searchAbort.current && searchAbort.current.abort()
    buildId.current++
    setStudy(null)
    setUltraMaps(null)
    setSurfaces({})
    setUseTextures(true)
    raw.current.clear()
    setScan(null)
    setRoom(null)
    setAnalyses(null)
    setBuild({ state: 'idle' })
    setRead(null)
    photoPalette.current = null
    setBrief(DEFAULT_BRIEF)
    setLines([])
    setResults(null)
    setRun({})
    setSelected(null)
    setSwap(null)
    setTab('brief')
    setSearching(false)
    setPending(null)
    setSearchError(null)
    setDesign(0)
    setSnapToGrid(false)
    setCheckoutOpen(false)
    setPhotoError(null)
    setCapturing(false)
  }

  const planAddon = status.auth && (
    <div className="plan-addon">
      <button className="btn" onClick={() => setPlanOpen(true)}>{floorPlan ? 'View floor plan' : 'Add a floor plan'}</button>
      <small>{floorPlan ? floorPlanLabel(floorPlan) : 'Optional'}</small>
    </div>
  )
  function designFromPlan() {
    const space = roomFromFloorPlan(planRef.current, brief.room)
    setPlanOpen(false)
    freshRoom(space)
    runSearch(!!(user && status.live), brief, space, [])
  }

  const counts = { finds: results ? results.ranked.length : 0, schedule: lines.length }


  const emailReceipt = async receipt => {
    if (!user) return
    setConfirmation(current => current?.id === receipt.id ? { ...current, emailStatus: 'sending' } : current)
    try {
      const result = await api('confirmation', { id: receipt.id, provider: receipt.provider, zip: receipt.zip, lines: receipt.lines })
      const emailStatus = result.sent ? 'sent' : result.reason === 'email_not_configured' ? 'unavailable' : 'failed'
      setConfirmation(current => current?.id === receipt.id ? { ...current, emailStatus } : current)
    } catch {
      setConfirmation(current => current?.id === receipt.id ? { ...current, emailStatus: 'failed' } : current)
    }
  }
  const completeCheckout = ({ provider, points }) => {
    const summary = orderSummary(openLines, brief.zip)
    const receipt = { id: crypto.randomUUID(), provider, points, total: summary.total, zip: brief.zip || '',
      lines: openLines.map(({ product }) => ({ store: product.store, name: product.name, sku: String(product.sku || ''), price: product.price })),
      emailStatus: user ? 'sending' : 'guest' }
    try { sessionStorage.setItem('plumb.confirmation.v1', JSON.stringify(receipt)) } catch {}
    setCheckoutOpen(false)
    setConfirmation(receipt)
    history.pushState(null, '', '#order-confirmation')
    window.scrollTo(0, 0)
    emailReceipt(receipt)
  }
  if (confirmation) return <OrderConfirmation receipt={confirmation} retryEmail={() => emailReceipt(confirmation)} onBack={() => {
    setConfirmation(null)
    history.replaceState(null, '', location.pathname + location.search)
  }} />

  return (
    <div className="app">
      <header className="topbar">
        <Logo />
        <div className="topbar-right">
          {status.auth && (
            <Account
              onUser={(next) => {
                if (user && !next) startOver()
                if (next) setStep((s) => s || 1)
                else if (user) setStep(0)
                setUser(next)
              }}
              getProject={() => (room ? project() : null)}
              loadProject={restore}
            />
          )}
          {(room || scan || lines.length > 0) &&
            (confirmReset ? (
              <span className="confirm-inline" role="group" aria-label="Start a new room">
                <span>Clear this room?</span>
                <button className="btn btn-sm btn-danger" onClick={startOver}>
                  Clear
                </button>
                <button className="btn btn-sm btn-quiet" onClick={() => setConfirmReset(false)} autoFocus>
                  Keep
                </button>
              </span>
            ) : (
              <button className="link-btn" onClick={() => setConfirmReset(true)}>
                New room
              </button>
            ))}
        </div>
      </header>

      <main className={room ? 'workspace' : 'workspace onboarding'}>
        <section
          className={'stage-area' + (dragOver === 'piece' ? ' is-drop-piece' : dragOver ? ' is-drop' : '')}
          onDragOver={(e) => {
            // A piece of furniture dragged from Finds goes into the room; only files are photos.
            const types = Array.from(e.dataTransfer.types || [])
            if (types.includes(PIECE_MIME)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
              setDragOver('piece')
            } else if (types.includes('Files')) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
              setDragOver('photo')
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            const piece = e.dataTransfer.getData(PIECE_MIME)
            if (piece) {
              let product = null
              try {
                product = JSON.parse(piece)
              } catch {
                return
              }
              const at = stageRef.current && stageRef.current.floorPointAt(e.clientX, e.clientY)
              placeProduct(product, at)
              return
            }
            if (e.dataTransfer.files && e.dataTransfer.files.length) onFiles(e.dataTransfer.files)
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              onFiles(e.target.files)
              e.target.value = ''
            }}
          />
          {pending ? (
            <UploadReview
              photos={pending}
              planAddon={planAddon}
              onChange={(next) => setPending(next.length ? next : null)}
              onBuild={buildFromPending}
              onAddMore={() => fileRef.current && fileRef.current.click()}
              onCancel={() => {
                setPending(null)
                setPhotoError(null)
              }}
              error={photoError}
            />
          ) : build.state === 'running' || build.state === 'error' ? (
            <BuildPanel
              build={build}
              planAddon={planAddon}
              plan={floorPlan}
              shots={shots}
              onRetry={() => runBuild(shots, camHeight, { auto: !scan || scan.heightAuto !== false })}
              onRescan={() => {
                setBuild({ state: 'idle' })
                setScan(null)
                setRoom(null)
              }}
            />
          ) : room ? (
            <>
              <p className="room-context">
                {room.width.toFixed(room.provenance?.includes('estimate') ? 1 : 2)} × {room.depth.toFixed(room.provenance?.includes('estimate') ? 1 : 2)} m. {scan ? scaleNote : roomBasis(room) + (room.assumed?.height ? ' · ceiling height assumed.' : '.')}
              </p>
              {(featured || uploaded || scan) && <div className="studio-study-controls">
                {!featured && <BrowserUltra stage={stageRef} />}
                {featured && <button className="btn btn-sm" onClick={() => setRenderReference(studyAsset(room.cleared ? 'empty.png' : 'original.png'))}>
                  {room.cleared ? 'Ultra empty room' : 'Ultra original room'}
                </button>}
                {room.cleared && <button className="btn btn-sm" onClick={() => { setRoom(room.cleared); setLines([]); setDesign(-1); setSelected(null) }}>Original room</button>}
                {renderReference && <div className="ultra-overlay" role="dialog" aria-label="Ultra reference"
                  onKeyDown={e => { if (e.key === 'Escape') setRenderReference(null) }}>
                  <img src={renderReference} alt="Cycles render of the study" />
                  <button className="btn" autoFocus onClick={() => setRenderReference(null)}>Back to 3D</button>
                </div>}
              </div>}
              {!featured || study ? <Stage
                ref={stageRef}
                photo={photo}
                calib={calib}
                onCalib={() => {}}
                fitMode={false}
                setFitMode={() => {}}
                lines={lines}
                tags={tags}
                selected={selected}
                onSelect={onSelect}
                onPlace={onPlace}
                onUnplace={onUnplace}
                onSwap={startSwap}
                canClear={((featured || uploaded || scan) && !room.cleared) || !!room.items?.length || lines.some(line => line.placed)}
                onClear={() => { setDesign(-1); setRoom(current => current?.cleared ? current : emptied(current)); setLines([]); setSelected(null) }}
                read={read}
                recon={recon}
                view="model"
                snapToGrid={snapToGrid}
                setSnapToGrid={setSnapToGrid}
                room={room}
                study={study}
                surfaces={useTextures ? ultraMaps || surfaces : null}
                bounds={bounds}
              /> : <img className="featured-loading" src={studyAsset(room.cleared ? 'empty.png' : 'original.png')} alt="Study reference" />}
              <Ultra key={scan?.shots?.[0]?.id || (featured ? 'featured' : 'room')} room={room}
                study={study} samples={surfaces} lines={lines} stage={stageRef}
                onMaps={maps => { if (!featured) setUltraMaps({...surfaces,...maps}) }} />
              {toast && (
                <div className="toast" role="status">
                  {toast}
                </div>
              )}
            </>
          ) : (
            <Start
              busy={loadingPhoto}
              error={photoError}
              onCamera={startCamera}
              onUpload={() => fileRef.current?.click()}
              onSample={() => tryExample()}
              onStudy={openStudy}
              onOffice={() => tryExample(true)}
              style={brief.styles.at(-1) || 'minimal'}
              step={step}
              go={setStep}
              brief={brief}
              setBrief={editBrief}
              auth={status.auth}
              planAddon={planAddon}
              planOnly={floorPlan ? designFromPlan : null}
              user={user}
              live={status.live}
              roomType={brief.room}
            />
          )}
          {room && photoError && (
            <div className="toast toast-error" role="alert">
              {photoError}
            </div>
          )}
          {capturing && (
            <Capture
              onDone={(list) => startScan(list)}
              onCancel={() => setCapturing(false)}
              onUpload={() => {
                setCapturing(false)
                fileRef.current && fileRef.current.click()
              }}
            />
          )}
        </section>

        {room && (
          <aside className="panel">
            <nav className="tabs" role="tablist" aria-label="Panels">
              {[
                ['brief', 'Brief'],
                ['finds', 'Designs'],
                ['schedule', 'Shopping list'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  className={'tab' + (tab === id ? ' on' : '')}
                  onClick={() => setTab(id)}
                >
                  {label}
                  {counts[id] > 0 && <span className="tab-count num">{counts[id]}</span>}
                </button>
              ))}
            </nav>

            <div ref={panel} className="panel-scroll">
              {tab === 'brief' && (
                <Brief
                  brief={brief}
                  setBrief={editBrief}
                  read={read}
                  room={room}
                  building={build.state === 'running'}
                  onSearch={runSearch}
                  user={user}
                  live={status.live}
                  searching={searching}
                  hasPhoto={!!room}
                />
              )}
              {tab === 'finds' && (
                <>
                  {searchError && (
                    <div className="panel-body">
                      <p className="form-error" role="alert">
                        {searchError}{' '}
                        <button className="link-btn" onClick={() => runSearch(!!status.live)}>
                          Try again
                        </button>
                      </p>
                    </div>
                  )}
                  {!searching && !swap && (
                    <Concepts
                      results={results}
                      index={design}
                      choose={choose}
                      revise={revise}
                      useSaved={() => runSearch(false)}
                      busy={editing}
                      brief={brief}
                    />
                  )}
                  {searching && (
                    <div className="loading-studio">
                      <h2>Finding your pieces…</h2>
                      <p>Checking prices and dimensions at the selected stores.</p>
                      <button
                        className="link-btn"
                        onClick={() => {
                          searchAbort.current?.abort()
                          setSearching(false)
                          setTab('brief')
                        }}
                      >
                        Cancel search
                      </button>
                    </div>
                  )}
                  <Finds
                    key={results?.ms}
                    brief={brief}
                    run={run}
                    results={results}
                    searching={searching}
                    lines={lines}
                    hasPhoto={!!room}
                    swap={swap}
                    tags={tags}
                    onCancelSwap={() => setSwap(null)}
                    onSwapIn={swapIn}
                    onPlace={placeProduct}
                    onEditBrief={() => setTab('brief')}
                  />
                </>
              )}
              {tab === 'schedule' && (
                <>
                  {status.live && <Watch lines={lines} user={user} />}
                  <Schedule
                    lines={lines}
                    tags={tags}
                    selected={selected}
                    onSelect={onSelect}
                    onRemove={removeLine}
                    onPlaceLine={placeLine}
                    onUnplace={onUnplace}
                    hasPhoto={!!room}
                    onFind={() => setTab(results ? 'finds' : 'brief')}
                    zip={brief.zip}
                  />
                </>
              )}
            </div>

            {lines.length > 0 && (
              <footer className="panel-foot">
                {conflict && (
                  <p role="alert" className="form-error">
                    Possible overlap or blocked doorway. Adjust the layout before ordering.
                  </p>
                )}
                <Tape total={openSummary.total} budget={brief.budget || 0} />
                <button className="btn btn-primary btn-block" onClick={() => setCheckoutOpen(true)}>
                  Review carts · {money(openSummary.total, true)} est.
                </button>
              </footer>
            )}
          </aside>
        )}
      </main>

      {planOpen && (
        <FloorPlanSheet plan={floorPlan} reference={planSource} roomType={brief.room} user={user}
          onAttach={attachPlan} onClose={() => setPlanOpen(false)} onRemove={() => attachPlan(null, null)}
          onEstimate={!room && !scan && !pending ? designFromPlan : null} />
      )}

      {checkoutOpen && (
        <Checkout
          status={status}
          onComplete={completeCheckout}
          lines={openLines}
          brief={brief}
          live={status.live}
          user={user}
          onClose={() => setCheckoutOpen(false)}
        />
      )}
    </div>
  )
}

const STEP_TEXT = {
  waiting: 'Waiting',
  depth: 'Measuring depth',
  surfaces: 'Finding walls, windows and furniture',
  done: 'Read',
}

function BuildPanel({ build, shots, onRetry, onRescan, planAddon, plan }) {
  return (
    <div className="intro">
      <div className="intro-inner build-panel">
        <div>
          <h1 className="h-xl">
            {build.state === 'error' ? 'The room couldn’t be built' : 'Building your room'}
          </h1>
          {build.state === 'error' ? (
            <>
              <p className="form-error" role="alert">
                {build.message}
              </p>
              <div className="intro-actions">
                <button className="btn btn-primary" onClick={onRescan}>
                  Scan again
                </button>
                <button className="btn" onClick={onRetry}>
                  Try again
                </button>
              </div>
            </>
          ) : (
            <p className="intro-lede" aria-live="polite">
              {build.step}…
            </p>
          )}
          <ol className="build-list">
            {shots.map((s, i) => (
              <li key={s.id} className={'build-row is-' + ((build.shots && build.shots[i]) || 'waiting')}>
                <img src={s.src} alt="" />
                <span className="num build-n">{i + 1}</span>
                <span>{STEP_TEXT[(build.shots && build.shots[i]) || 'waiting']}</span>
              </li>
            ))}
          </ol>
          {planAddon}
        </div>
        <figure className="scan-figure">
          <img className="plumb-loader" src="/plumb-loading-animation.svg" alt="A sofa and room being arranged while the room loads" style={{ width: '100%', maxHeight: 360, objectFit: 'contain' }} />
          <figcaption className="muted">The sofa, lamp, plant and cushions settle into place.</figcaption>
        </figure>
      </div>
    </div>
  )
}
