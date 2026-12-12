import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Logo from './components/Logo.jsx'
import Stage from './components/Stage.jsx'
import Brief from './components/Brief.jsx'
import Finds from './components/Finds.jsx'
import Schedule from './components/Schedule.jsx'
import Checkout from './components/Checkout.jsx'
import Tape from './components/Tape.jsx'
import { KINDS, STORES, CATALOG, roomById, money } from './lib/catalog.js'
import { analyzePhoto, downscale, loadImage } from './lib/analyze.js'
import { renderSampleScan } from './lib/offscreen.js'
import { matchesBrief, rank } from './lib/suggest.js'
import { search, api } from './lib/string.js'
import { freeSpot } from './lib/layout.js'
import { orderSummary } from './lib/orders.js'
import { estimateDepth, segment } from './lib/depth.js'
import { reconstruct, clampToRoom } from './lib/reconstruct.js'
import { analyzeScan, fuseRoom, photoPixels, roomBounds, scaleRoom } from './lib/scan.js'
import { lineSegments } from './lib/vp.js'
import { PIECE_MIME } from './lib/dnd.js'
import FloorPlanSheet from './components/AddressPlan.jsx'
import { Start, Concepts } from './components/Studio.jsx'
import Account from './components/Account.jsx'
import Watch from './components/Watch.jsx'
import { generateDesigns, parseRevision, validatePlacement } from './lib/designs.js'
import { exampleRoom, profile, today, roomBasis, floorPlanLabel, roomFromFloorPlan } from './lib/rooms.js'
import { RoomDiagram, Capture, UploadReview, askMotionPermission, fovFor } from './components/Scan.jsx'

const STORAGE_KEY = 'plumb.studio.v1'
const PHOTO_CALIB = { h: 1.3, tilt: -15, fov: 55 }
const DEFAULT_BRIEF = {
  room: 'living',
  styles: ['minimal'],
  colors: [],
  budget: 3000,
  zip: '',
  stores: ['ikea'],
  kinds: ['sofa', 'coffee', 'rug', 'armchair'],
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

export default function App() {
  const saved = useMemo(load, [])
  const [scan, setScan] = useState(saved.scan || null) // { shots, camHeight, sample }
  const [room, setRoom] = useState(saved.room || null)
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
  const [shotIdx, setShotIdx] = useState(0)
  const [capturing, setCapturing] = useState(false)
  const [pending, setPending] = useState(null) // uploaded photos awaiting a wall check
  const [build, setBuild] = useState({ state: 'idle' }) // running: { step, shots: [status] }
  const [analyses, setAnalyses] = useState(null)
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
  const [toast, setToast] = useState(null)
  const [photoError, setPhotoError] = useState(null)
  const [loadingPhoto, setLoadingPhoto] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [snapshot, setSnapshot] = useState(null)
  const [view, setView] = useState('model')
  const [occlusion, setOcclusion] = useState(true)
  const [measureMode, setMeasureMode] = useState(false)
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
    const data = { version: 1, scan, room, floorPlan, read, brief, lines, results, run, design }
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
    setDesign(data.design || 0)
    setScan(data.scan)
    setView('model')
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
  }, [scan, room, floorPlan, read, brief, lines, results, run, design])

  // ---- the scan: models per photo, then the box fit ----
  const shots = scan ? scan.shots : []
  const camHeight = scan ? scan.camHeight : 1.35
  const shot = shots[Math.min(shotIdx, shots.length - 1)] || null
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

  const runBuild = async (list, h, { quiet = false, auto = true, refit = false } = {}) => {
    const id = ++buildId.current
    const shotStatus = list.map(() => 'waiting')
    const push = (step) => !quiet && setBuild({ state: 'running', step, shots: [...shotStatus] })
    function usePlanEnvelope() {
      if (!planRef.current?.width || (quiet && !refit)) return false
      const palette = photoPalette.current
      const envelope = { ...roomFromFloorPlan(planRef.current, brief.room), photoFitFailed: true }
      if (palette) Object.assign(envelope, { wallColor: palette.wall, floorColor: palette.floor, floorWood: palette.floorIsWood })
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
              'Plumb couldn’t find the floor in these photos. Retake them standing back a little, with the line where the floor meets the wall in view.',
          })
        return
      }
      if (refit) updatePhotoFit(fitted)
      else if (!quiet) applyFit(fitted)
      if (!quiet) {
        setBuild({ state: 'idle' })
        setView('model')
        runSearch(liveAccess.current, brief, fitted, [], '', photoPalette.current)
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

  // A re-fitted room keeps an emptied room empty.

  const setCamHeight = (h, how = 'phone') => {
    if (!scan) return
    // Typing a height (or setting a known length) is a measurement: it overrides the scale read from desks.
    const k = h / camHeight
    const next = { ...scan, camHeight: h, heightAuto: false, scaleFrom: how }
    setScan(next)
    if (scan.shots.every((s) => raw.current.has(s.id))) {
      const { results, room: fitted } = solve(scan.shots, h, false)
      setAnalyses(results)
      if (fitted) applyFit(fitted)
    } else if (room && !planRef.current?.width) {
      // Photos not read yet (just after a reload): everything scales with the phone height.
      setRoom(scaleRoom(room, k))
    }
  }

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

  // Exact scale: you measured something in the model and know how long it really is.
  const [measured, setMeasured] = useState(null)
  const [realLen, setRealLen] = useState('')
  useEffect(() => {
    if (!measureMode) setMeasured(null)
  }, [measureMode])
  const setScaleFromLength = (e) => {
    e.preventDefault()
    const real = Number(realLen) / 100
    if (!measured || !(real > 0.1 && real < 30)) return
    const k = real / measured
    if (k < 0.5 || k > 2) {
      say('That length is very different from what the model measured. Check the two points and try again.')
      return
    }
    setCamHeight(+(camHeight * k).toFixed(4), 'length')
    setMeasured(null)
    setRealLen('')
    setMeasureMode(false)
    say(
      `Scale set: ${(measured * k).toFixed(2)} m now measures ${real.toFixed(2)} m. The whole room was rescaled to match.`,
    )
  }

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
    setShotIdx(0)
    setSelected(null)
    setMeasureMode(false)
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
    runBuild(sc.shots, sc.camHeight)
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
  const bounds = room ? roomBounds(room) : null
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

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setMeasureMode(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
        added.push({
          key: Math.random().toString(36).slice(2, 9),
          src: small.src,
          w: small.w,
          h: small.h,
          name: f.name,
        })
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
      setPhotoError(`Plumb uses up to 8 photos; the first ${files.length} were added.`)
    if (!added.length) return
    setPending((prev) => {
      const base = prev || previous
      const available = [0, 1, 2, 3].filter(wall => !base.some(photo => photo.wall === wall))
      return [...base, ...added.slice(0, 8 - base.length).map((p, i) => ({ ...p, wall: available[i] ?? ((base.length + i) % 4) }))]
    })
  }

  const buildFromPending = () => {
    if (!pending || new Set(pending.map(p => p.wall)).size !== 4) return
    const list = pending.map((p) => ({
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
    startScan(list, { camHeight: 1.5 })
  }

  const useSample = async () => {
    setLoadingPhoto(true)
    await new Promise((r) => setTimeout(r, 30))
    const list = await renderSampleScan(CATALOG).catch(() => null)
    setLoadingPhoto(false)
    if (!list) {
      setPhotoError(
        'This browser can’t draw 3D, so the sample room isn’t available. You can still scan with photos.',
      )
      return
    }
    startScan(list, { sample: true })
  }

  function showStage() {
    if (window.matchMedia('(max-width:860px)').matches)
      requestAnimationFrame(() => document.querySelector('.stage-area')?.scrollIntoView({ block: 'start' }))
  }
  const freshRoom = (next) => {
    buildId.current++
    raw.current.clear()
    setAnalyses(null)
    setRead(null)
    photoPalette.current = null
    setRoom(next)
    setShotIdx(0)
    setScan(null)
    setView('model')
    setSelected(null)
    setMeasureMode(false)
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
    setSelected(null)
    setSwap(null)
    setView('model')
  }
  const runSearch = async (live = false, b = brief, model = room, previous = lines, note = '', designRead = read) => {
    if (live && !user) {
      profile()
      return false
    }
    if (!b.kinds?.length || !b.stores.length || b.budget < 1) {
      setSearchError('Choose pieces, a store and a positive budget.')
      return false
    }
    searchAbort.current?.abort()
    const ctrl = new AbortController()
    searchAbort.current = ctrl
    const space = model || exampleRoom()
    if (!model) freshRoom(space)
    setSearching(true)
    setResults(null)
    setLines([])
    setSearchError(null)
    setSwap(null)
    setTab('finds')
    setRun(Object.fromEntries(b.stores.map((store) => [store, { status: 'running', message: 'Starting' }])))
    try {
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
      setDesign(0)
      if (res.designs.length) choose(0, res)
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
      if (version !== buildId.current || draftVersion !== briefVersion.current) return false
      if (JSON.stringify(next) === JSON.stringify(brief))
        throw Error('Try “Keep the sofa and spend $200 less” or “Use Japandi style”.')
      if (
        !next.kinds.length ||
        !next.stores.length ||
        next.budget < 1 ||
        next.stores.some((s) => !['ikea', 'article', 'nathan', 'wayfair'].includes(s))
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
  const tryExample = (office = false) => {
    rememberPlan(null)
    const space = exampleRoom()
    freshRoom(space)
    const stores = brief.stores.filter((s) => !['article', 'wayfair'].includes(s))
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
  // ---- emptying the room ----
  // The scan's own furniture (floor pieces, shelving, screens and art) comes out; walls, windows,
  // doors, curtains and radiators stay. The original is kept so it can be put back.
  const clearFurniture = () => {
    if (!room || room.cleared) return
    const { cleared, ...original } = room
    setRoom(emptied(original))
    setSelected(null)
    say('Room emptied. Walls, windows and doors kept.')
  }
  const restoreFurniture = () => {
    if (!room || !room.cleared) return
    setRoom(room.cleared)
    say('Furniture put back.')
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
        ? clampToRoom(
            freeSpot(product, [...existing, ...lines], at || center(), 0, bounds.maxZ - 0.3),
            product,
            bounds,
          )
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
    setLines((ls) => ls.map((l) => (l.uid === id ? { ...l, placed } : l)))
  }, [])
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
      clampToRoom(
        freeSpot(
          line.product,
          [...existing, ...lines.filter((l) => l.uid !== id)],
          center(),
          0,
          bounds ? bounds.maxZ - 0.3 : -0.8,
        ),
        line.product,
        bounds,
      ),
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

  const saveImage = async () => {
    if (!stageRef.current) return
    const url = await stageRef.current.exportImage()
    if (!url) return
    setSnapshot(url)
  }

  const startOver = () => {
    setStep(user ? 1 : 0)
    rememberPlan(null)
    setPlanOpen(false)
    setConfirmReset(false)
    searchAbort.current && searchAbort.current.abort()
    buildId.current++
    raw.current.clear()
    setScan(null)
    setRoom(null)
    setAnalyses(null)
    setBuild({ state: 'idle' })
    setShotIdx(0)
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
    setView('model')
    setSearchError(null)
    setDesign(0)
    setMeasureMode(false)
    setCheckoutOpen(false)
    setPhotoError(null)
    setSnapshot(null)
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


  return (
    <div className="app">
      <header className="topbar">
        <Logo />
        <span className="topbar-room">{room || step ? roomById[brief.room].name : 'Room planner'}</span>
        <div className="topbar-right">
          <span className={'string-status ' + (status.live ? 'live' : '')}>
            <span className="status-dot" />
            {status.live ? 'String enabled' : 'Catalog preview'}
          </span>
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
              <div className="stage-tools">
                <span className="seg" role="group" aria-label="View">
                  <button
                    className={'seg-btn' + (view === 'model' ? ' on' : '')}
                    aria-pressed={view === 'model'}
                    onClick={() => setView('model')}
                  >
                    Room
                  </button>
                  {photo && (
                    <button
                      className={'seg-btn' + (view === 'photo' ? ' on' : '')}
                      aria-pressed={view === 'photo'}
                      onClick={() => setView('photo')}
                    >
                      Photos
                    </button>
                  )}
                </span>
                {view === 'photo' && shots.length > 1 && (
                  <span className="shot-strip" role="group" aria-label="Look through photo">
                    {shots.map((s, i) => (
                      <button
                        key={s.id}
                        className={'shot-btn' + (i === shotIdx ? ' on' : '')}
                        onClick={() => setShotIdx(i)}
                        aria-pressed={i === shotIdx}
                        aria-label={`Photo of wall ${i + 1}`}
                      >
                        <img src={s.src} alt="" />
                        <span className="num">{i + 1}</span>
                      </button>
                    ))}
                  </span>
                )}
                <button
                  className={'tool' + (measureMode ? ' on' : '')}
                  aria-pressed={measureMode}
                  onClick={() => setMeasureMode((m) => !m)}
                >
                  Measure
                </button>
                {scan && !floorPlan?.width && !exactScale && !measureMode && (
                  <button
                    className="tool tool-accent"
                    onClick={() => {
                      setMeasureMode(true)
                      say(
                        'Click both ends of something you know the length of: a wall, a door’s width, a bed. Then type its real length.',
                      )
                    }}
                    title="Measure one thing you know to make the whole room exactly 1:1"
                  >
                    Set exact scale
                  </button>
                )}
                {view === 'photo' && recon && recon.ok && (
                  <button
                    className={'tool' + (occlusion ? ' on-quiet' : '')}
                    aria-pressed={occlusion}
                    onClick={() => setOcclusion((o) => !o)}
                    title="Hide furniture behind real objects in the photo"
                  >
                    Occlusion {occlusion ? 'on' : 'off'}
                  </button>
                )}
                {scan && (
                  <label
                    className="tool tool-field"
                    title="How high you held the phone. It sets the room's scale."
                  >
                    <span>Phone height</span>
                    <input
                      type="number"
                      min="80"
                      max="200"
                      step="5"
                      value={Math.round(camHeight * 100)}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        if (v >= 80 && v <= 200) setCamHeight(v / 100)
                      }}
                      className="num"
                      aria-label="Phone height in centimeters"
                    />
                    <span className="muted">cm</span>
                  </label>
                )}
                <button className="tool" onClick={() => fileRef.current && fileRef.current.click()}>
                  Upload photos
                </button>
                {status.auth && <button className="tool" onClick={() => setPlanOpen(true)}>{floorPlan ? 'View floor plan' : 'Add a floor plan'}</button>}
                <button className="tool" onClick={startCamera}>
                  Rescan
                </button>
                <button className="tool" onClick={saveImage}>
                  Save image
                </button>
                {scan &&
                  (room.cleared ? (
                    <button
                      className="tool"
                      onClick={restoreFurniture}
                      title="Put back the furniture the scan found"
                    >
                      Restore furniture
                    </button>
                  ) : (
                    <button
                      className="tool"
                      onClick={clearFurniture}
                      title="Take out the furniture the scan found and keep the walls, windows and doors"
                    >
                      Clear furniture
                    </button>
                  ))}
                {measureMode && measured && (!scan || floorPlan?.width) && <span>{measured.toFixed(2)} m</span>}
                {measureMode && measured && scan && !floorPlan?.width && (
                  <form className="scale-form" onSubmit={setScaleFromLength}>
                    <span className="num">{measured.toFixed(2)} m.</span>
                    <label>
                      <span>Real length</span>
                      <input
                        type="number"
                        min="10"
                        max="3000"
                        step="0.5"
                        className="num"
                        value={realLen}
                        onChange={(e) => setRealLen(e.target.value)}
                        aria-label="Real length in centimeters"
                        autoFocus
                      />
                    </label>
                    <span className="muted">cm</span>
                    <button className="tool on" type="submit" disabled={!realLen}>
                      Set scale
                    </button>
                  </form>
                )}
                <span className="tools-hint">
                  {measureMode
                    ? !scan || floorPlan?.width
                      ? 'Click two points to measure.'
                      : measured
                        ? 'Know how long that really is? Type it to set the room’s exact scale.'
                        : 'Click two points to measure, say the ends of a wall or a door’s width. Esc to stop.'
                    : view === 'model'
                      ? `${room.width.toFixed(room.provenance?.includes('estimate') ? 1 : 2)} × ${room.depth.toFixed(room.provenance?.includes('estimate') ? 1 : 2)} m. ${scan ? scaleNote : roomBasis(room) + (room.assumed?.height ? ' · ceiling height assumed.' : '.')} Drag to orbit.`
                      : lines.some((l) => l.placed)
                        ? 'Drag to move. R rotates, arrows nudge, Delete takes out.'
                        : results
                          ? 'Drag pieces from Finds into the room, or use Place in room.'
                          : 'Write a brief and send String to search.'}
                </span>
              </div>
              <Stage
                ref={stageRef}
                onMeasure={setMeasured}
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
                read={read}
                recon={recon}
                view={view}
                occlusion={occlusion}
                measureMode={measureMode}
                room={room}
                bounds={bounds}
              />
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
              onOffice={() => tryExample(true)}
              onScan={useSample}
              style={brief.styles.at(-1) || 'minimal'}
              step={step}
              go={setStep}
              brief={brief}
              setBrief={editBrief}
              auth={status.auth}
              planAddon={planAddon}
              planOnly={floorPlan ? designFromPlan : null}
              manual={(space) => {
                rememberPlan(null)
                freshRoom(space)
                runSearch(!!(user && status.live), brief, space, [])
              }}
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

      {snapshot && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Room image"
          onClick={() => setSnapshot(null)}
        >
          <div className="sheet snapshot" onClick={(e) => e.stopPropagation()}>
            <img src={snapshot} alt="Your room with the placed furniture" />
            <div className="snapshot-foot">
              <span className="muted small">
                If the download doesn’t start, right-click or long-press the image to save it.
              </span>
              <span className="snapshot-actions">
                <a className="btn btn-primary" href={snapshot} download="plumb-room.jpg">
                  Download
                </a>
                <button className="btn btn-quiet" onClick={() => setSnapshot(null)}>
                  Close
                </button>
              </span>
            </div>
          </div>
        </div>
      )}

      {planOpen && (
        <FloorPlanSheet plan={floorPlan} reference={planSource} roomType={brief.room} user={user}
          onAttach={attachPlan} onClose={() => setPlanOpen(false)} onRemove={() => attachPlan(null, null)}
          onEstimate={!room && !scan && !pending ? designFromPlan : null} />
      )}

      {checkoutOpen && (
        <Checkout
          status={status}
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
  const current = build.shots ? build.shots.findIndex((s) => s !== 'done' && s !== 'waiting') : -1
  const done = build.shots ? build.shots.map((s, i) => (s === 'done' ? i : -1)).filter((i) => i >= 0) : []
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
          <RoomDiagram active={current} done={done} />
          <figcaption className="muted">
            {plan?.width ? 'The floor plan sets the footprint. Your photos locate the visible walls and openings.' : 'Each photo helps place the walls and openings you can see.'}
          </figcaption>
        </figure>
      </div>
    </div>
  )
}
