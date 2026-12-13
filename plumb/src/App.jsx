import { studyPhotos } from './lib/studyPhotos.js'
import Ultra from './components/Ultra.jsx'
import { findPatch, samplePatch } from './lib/surfaces.js'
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
import { renderSampleScan, webglAvailable } from './lib/offscreen.js'
import { search, STRING_MODE } from './lib/string.js'
import { freeSpot } from './lib/layout.js'
import { designShowroom } from './lib/showroom.js'
import { featuredRoom, loadFeaturedAssets, studyAsset } from './lib/featuredRoom.js'
import { orderSummary } from './lib/orders.js'
import { estimateDepth, segment } from './lib/depth.js'
import { reconstruct, clampToRoom } from './lib/reconstruct.js'
import { analyzeScan, fuseRoom, photoPixels, roomBounds, scaleRoom } from './lib/scan.js'
import { lineSegments } from './lib/vp.js'
import { PIECE_MIME } from './lib/dnd.js'
import { ScanIntro, Capture, UploadReview, askMotionPermission, fovFor } from './components/Scan.jsx'

const STORAGE_KEY = 'plumb.v2'
const OLD_KEY = 'plumb.v1'
const PHOTO_CALIB = { h: 1.3, tilt: -15, fov: 55 }
const DEFAULT_BRIEF = { room: 'living', styles: ['minimal'], colors: [], budget: 3000, zip: '', stores: STORES.map((s) => s.id) }

function load() {
  try {
    const v2 = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (v2) return v2
    // Keep the brief, schedule and orders from before room scans; the single photo can't become a scan.
    const v1 = JSON.parse(localStorage.getItem(OLD_KEY)) || {}
    const { photo, calib, read, ...rest } = v1
    return rest
  } catch {
    return {}
  }
}

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4)

// What stays when the room is emptied: the openings and what hangs in them.
const KEEP_ON_WALL = new Set(['window', 'glazing', 'door', 'curtain', 'radiator'])

const emptied = (r) => ({ ...r, items: [], wallSystems: [], wallItems: r.wallItems.filter((i) => KEEP_ON_WALL.has(i.kind)), cleared: r })

export default function App() {
  const saved = useMemo(load, [])
  const [scan, setScan] = useState(saved.scan || null) // { shots, camHeight, sample }
  const [room, setRoom] = useState(saved.room || (saved.scan ? null : featuredRoom))
  const [read, setRead] = useState(saved.read || null)
  const [shotIdx, setShotIdx] = useState(0)
  const [capturing, setCapturing] = useState(false)
  const [pending, setPending] = useState(null) // uploaded photos awaiting a wall check
  const [build, setBuild] = useState({ state: 'idle' }) // running: { step, shots: [status] }
  const [analyses, setAnalyses] = useState(null)
  const [study, setStudy] = useState(null)
  const [ultraMaps,setUltraMaps] = useState(null)
  const [surfaces, setSurfaces] = useState({})
  const [useTextures, setUseTextures] = useState(true)
  const [rawTick, setRawTick] = useState(0)
  const raw = useRef(new Map()) // shot id -> { depth, seg, px }
  const [brief, setBrief] = useState({ ...DEFAULT_BRIEF, ...(saved.brief || {}) })
  const [lines, setLines] = useState(saved.lines || [])
  const [results, setResults] = useState(saved.results || null)
  const [run, setRun] = useState(saved.run || {})
  const [details, setDetails] = useState(saved.details || null)
  const [orders, setOrders] = useState(saved.orders || [])
  const [tab, setTab] = useState(saved.lines && saved.lines.length ? 'schedule' : 'brief')
  const [selected, setSelected] = useState(null)
  const [fitMode, setFitMode] = useState(false)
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
  const toastTimer = useRef(0)
  const searchAbort = useRef(null)

  const currentDesign = useRef(null)
  currentDesign.current = {room, lines, brief}
  const featured = Boolean(room?.featured)
  useEffect(() => {
    if (!featured) return
    let active = true
    loadFeaturedAssets().then(assets => {
      if (!active) return
      setStudy(assets.study)
      setSurfaces(assets.surfaces)
    }).catch(() => { if (active) say('The study textures could not load.') })
    return () => { active = false }
  }, [featured])

  // ---- persistence ----
  useEffect(() => {
    const state = { scan, room, read, brief, lines, results, run, details, orders }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // Photos are the heavy part; keep the room model and everything else without them.
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, scan: null })) } catch {}
    }
  }, [scan, room, read, brief, lines, results, run, details, orders])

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
    const results = analyzeScan(list, list.map((s) => raw.current.get(s.id)), h, { autoScale })
    const solved = results.find((a) => a && a.camHeight)
    return { results, room: results.some((a) => a && a.ok) ? fuseRoom(list, results) : null, height: solved ? solved.camHeight : h }
  }

  // A re-fitted room keeps an emptied room empty (the background re-read after a reload included).
  const applyFit = (fitted) => setRoom((prev) => (prev && prev.cleared && fitted ? emptied(fitted) : fitted))

  const runBuild = async (list, h, { quiet = false, auto = true, detail = [] } = {}) => {
    const id = ++buildId.current
    const status = list.map(() => 'waiting')
    const push = (step) => !quiet && setBuild({ state: 'running', step, shots: [...status] })
    try {
      for (let i = 0; i < list.length; i++) {
        status[i] = 'depth'
        push(`Reading wall ${i + 1} of ${list.length}`)
        await readShot(list[i], (stage) => {
          if (buildId.current !== id) return
          status[i] = /seg/.test(stage) ? 'surfaces' : 'depth'
          push(stage.startsWith('loading') ? 'Loading the vision models (first time only)' : `Reading wall ${i + 1} of ${list.length}`)
        })
        if (buildId.current !== id) return
        status[i] = 'done'
        push(`Reading wall ${i + 1} of ${list.length}`)
      }
      push('Fitting the box')
      const { results, room: fitted, height } = solve(list, h, auto)
      if (buildId.current !== id) return
      // A desk in view sets the scale; show the phone height that implies.
      if (Math.abs(height - h) > 0.005) setScan((sc) => (sc ? { ...sc, camHeight: height } : sc))
      setAnalyses(results)
      setRawTick((t) => t + 1)
      if (!fitted) {
        if (!quiet) setBuild({ state: 'error', message: 'Plumb couldn’t find the floor in these photos. Retake them standing back a little, with the line where the floor meets the wall in view.' })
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
      setStudy(details)
      setSurfaces(finishes)
      applyFit(fitted)
      if (!quiet) {
        setBuild({ state: 'idle' })
        setView('model')
        const failed = results.filter((a) => !a || !a.ok).length
        say(failed ? `Room fitted from ${list.length - failed} of ${list.length} photos.` : `Room fitted: ${fitted.width.toFixed(1)} × ${fitted.depth.toFixed(1)} m.`)
      }
    } catch (e) {
      if (buildId.current === id && !quiet) setBuild({ state: 'error', message: e.message })
      if (quiet) setRawTick((t) => t + 1)
    }
  }

  // After a reload the room model comes back from storage at once; re-read the photos quietly so
  // the photo views get occlusion and fitted tilts again.
  useEffect(() => {
    if (scan && scan.shots.length && !raw.current.size) runBuild(scan.shots, scan.camHeight, { quiet: true, auto: scan.heightAuto !== false })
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
    } else if (room) {
      // Photos not read yet (just after a reload): everything scales with the phone height.
      setRoom(scaleRoom(room, k))
    }
  }

  // Where the room's scale comes from, in words.
  const scaleInfo = analyses && analyses.find((a) => a && a.scale) ? analyses.find((a) => a && a.scale).scale : null
  // Photos carry no absolute size: without a known length the scale is an estimate, and we say how good.
  const exactScale = !!(scan && scan.scaleFrom === 'length')
  const scaleNote = exactScale ? 'Exact scale, set from your measurement.'
    : scan && scan.heightAuto === false ? 'Scale from the phone height you typed.'
    : scaleInfo && scaleInfo.from === 'desk' ? 'Scale estimated from the desk height, usually within 5%.'
    : scaleInfo && scaleInfo.from === 'door' ? 'Scale estimated from a door, usually within 5–8%.'
    : 'Scale estimated from a typical phone height, within about 10%. Set an exact scale for true 1:1.'

  // Exact scale: you measured something in the model and know how long it really is.
  const [measured, setMeasured] = useState(null)
  const [realLen, setRealLen] = useState('')
  useEffect(() => { if (!measureMode) setMeasured(null) }, [measureMode])
  const setScaleFromLength = (e) => {
    e.preventDefault()
    const real = Number(realLen) / 100
    if (!measured || !(real > 0.1 && real < 30)) return
    const k = real / measured
    if (k < 0.5 || k > 2) { say('That length is very different from what the model measured. Check the two points and try again.'); return }
    setCamHeight(+(camHeight * k).toFixed(4), 'length')
    setMeasured(null)
    setRealLen('')
    setMeasureMode(false)
    say(`Scale set: ${(measured * k).toFixed(2)} m now measures ${(real).toFixed(2)} m. The whole room was rescaled to match.`)
  }

  const startScan = (list, opts = {}) => {
    searchAbort.current?.abort()
    setSearching(false)
    const sc = { shots: list.map((s, i) => ({ id: s.id || Math.random().toString(36).slice(2, 9), ...s, yaw: s.yaw != null ? s.yaw : -90 * i })), camHeight: opts.camHeight || 1.35, heightAuto: true, sample: !!opts.sample }
    setStudy(null)
    setUltraMaps(null)
    setSurfaces({})
    setUseTextures(true)
    raw.current.clear()
    setAnalyses(null)
    setScan(sc)
    setRoom(null)
    setShotIdx(0)
    setSelected(null)
    setMeasureMode(false)
    setCapturing(false)
    setPhotoError(null)
    loadImage(sc.shots[0].src).then((img) => setRead(analyzePhoto(img))).catch(() => {})
    runBuild(sc.shots, sc.camHeight, { detail: opts.detail })
  }

  // Occlusion in the photo views comes from the depth of the photo you're looking through.
  const shotDepth = shot && raw.current.get(shot.id)
  const recon = useMemo(
    () => (shotDepth && photo ? reconstruct(shotDepth.depth, photo, { h: calib.h, tilt: calib.tilt, fov: calib.fov }) : null),
    [shotDepth, rawTick, photo && photo.src, calib.h, calib.tilt, calib.fov]
  )
  const bounds = room ? roomBounds(room) : null
  const existing = useMemo(
    () => (room ? room.items.map((o) => ({ product: { kind: o.kind === 'rug' ? 'rug' : 'existing', dims: { w: o.w * 100, d: o.d * 100 } }, placed: { x: o.x, z: o.z, rot: o.rot } })) : []),
    [room]
  )

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') setMeasureMode(false) }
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
    const n = {}, out = {}
    for (const l of lines) {
      const pre = (KINDS[l.product.kind] || { tag: 'XX' }).tag
      n[pre] = (n[pre] || 0) + 1
      out[l.uid] = `${pre}-${String(n[pre]).padStart(2, '0')}`
    }
    return out
  }, [lines])

  const total = lines.reduce((s, l) => s + l.product.price, 0)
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
    const slots = 8 - (pending ? pending.length : 0)
    const files = all.filter((f) => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp|avif)$/i.test(f.name)).slice(0, slots)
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
      setPhotoError(`${failed.map((f) => f.name).join(', ')} couldn’t be opened. ${failed.length > 1 ? 'They may be' : 'It may be'} damaged or not a photo.`)
    }
    if (all.length > files.length && !failed.length) setPhotoError(`Plumb uses up to 8 photos; the first ${files.length} were added.`)
    if (!added.length) return
    setPending((prev) => {
      const base = prev || []
      return [...base, ...added.map((p, i) => ({ ...p, wall: (base.length + i) % 4 }))]
    })
  }

  const buildFromPending = (calibrated = false) => {
    if (!pending || !pending.length) return
    const list = pending.map((p) => ({
      calibrated, src: p.src, w: p.w, h: p.h,
      yaw: -90 * p.wall,
      calib: { h: 1.35, tilt: -8, fov: fovFor(p.w, p.h) },
      tiltFromSensor: false,
    }))
    setPending(null)
    // Photos from a camera roll are usually taken at eye level, not chest height.
    startScan(list, { camHeight: 1.5, detail: pending.map(p => p.detail) })
  }

  const useSample = async () => {
    setLoadingPhoto(true)
    await new Promise((r) => setTimeout(r, 30))
    const list = await renderSampleScan(CATALOG)
    setLoadingPhoto(false)
    if (!list) {
      setPhotoError('This browser can’t draw 3D, so the sample room isn’t available. You can still scan with photos.')
      return
    }
    startScan(list, { sample: true })
  }

  // ---- search ----
  const applyShowroom = (design, target) => {
    if (!target.cleared) setRoom(emptied(target))
    setLines(previous => [...previous.filter(line => !line.generated || line.ordered),
      ...design.placed.map(line => ({...line, uid:uid(), generated:true}))])
    setSelected(null)
    setView('model')
    say(`${design.placed.length} pieces placed for ${money(design.total)}. Drag any piece to adjust.`)
  }

  const runSearch = async () => {
    searchAbort.current && searchAbort.current.abort()
    const ctrl = new AbortController()
    searchAbort.current = ctrl
    setSearching(true)
    setSearchError(null)
    setSwap(null)
    setTab('finds')
    const init = {}
    brief.stores.forEach((s) => (init[s] = { status: 'running', message: 'Waiting' }))
    setRun(init)
    try {
      const res = await search(brief, read, (ev) => setRun((r) => ({ ...r, [ev.store]: { ...r[ev.store], ...ev } })), ctrl.signal, room)
      if (ctrl.signal.aborted) return
      const latest = currentDesign.current
      if (latest.room && latest.room === room && JSON.stringify(latest.brief) === JSON.stringify(brief)) {
        const fixed = latest.lines.filter(line => !line.generated || line.ordered)
        const design = designShowroom(res.ranked, brief, latest.room, fixed)
        if (design) {
          setResults({...res, set:design})
          applyShowroom(design, latest.room)
        } else {
          setResults({...res, set:{items:[],total:0}, designFailed:true})
          say('No layout fit the room, budget and selected style. Individual finds are still available.')
        }
      } else setResults(res)
    } catch (e) {
      if (e.name !== 'AbortError') setSearchError(e.message || 'String could not finish the search.')
    } finally {
      if (searchAbort.current === ctrl) setSearching(false)
    }
  }

  // ---- emptying the room ----
  // The scan's own furniture (floor pieces, shelving, screens and art) comes out; walls, windows,
  // doors, curtains and radiators stay. The original is kept so it can be put back.
  const clearFurniture = () => {
    if (!room || room.cleared) return
    const { cleared, ...original } = room
    setRoom(emptied(original))
    setLines(previous => previous.map(line => line.placed ? {...line, savedPlacement:line.placed, placed:null} : line))
    setSelected(null)
    say('Room emptied. Walls, windows and doors kept.')
  }
  const emptyCurrentRoom = () => {
    if (!room.cleared) { clearFurniture(); return }
    setLines(previous => previous.map(line => line.placed ? {...line, savedPlacement:line.placed, placed:null} : line))
  }
  const restoreFurniture = () => {
    if (!room || !room.cleared) return
    setRoom(room.cleared)
    setLines(previous => previous.map(line => line.placed ? {...line, savedPlacement:line.placed, placed:null} : line))
    say('Furniture put back.')
  }

  // ---- placing ----
  const center = () => (stageRef.current ? stageRef.current.floorCenter() : { x: 0, z: -3 })

  // at: a floor point (from a drop) to put it near; otherwise the middle of the room.
  const placeProduct = (product, at = null) => {
    const id = uid()
    const line = { uid: id, product, placed: room ? clampToRoom(freeSpot(product, [...existing, ...lines], at || center(), 0, bounds.maxZ - 0.3), product, bounds) : null }
    setLines((ls) => [...ls, line])
    setSelected(room ? id : null)
    const tagPre = KINDS[product.kind].tag
    const n = lines.filter((l) => KINDS[l.product.kind].tag === tagPre).length + 1
    say(room ? `${tagPre}-${String(n).padStart(2, '0')} placed. Drag it where it belongs.` : `${product.name} added to the schedule.`)
  }

  const resumeShowroom = () => {
    if (!room.cleared) setRoom(emptied(room))
    setLines(previous => previous.map(line => line.savedPlacement ? {...line, placed:line.savedPlacement, savedPlacement:null} : line))
    setView('model')
  }

  const placeSet = () => {
    if (!results) return
    if (!room) {
      const picks = results.set.items.flatMap(item => Array.from({length:item.qty}, () => (
        {uid:uid(),product:item.product,placed:null}
      )))
      setLines(previous => [...previous,...picks])
      return
    }
    const design = designShowroom(results.ranked, brief, room, lines.filter(line => !line.generated || line.ordered))
    if (!design) { say('No matching layout fits this room and budget.'); return }
    applyShowroom(design, room)
  }

  const onPlace = useCallback((id, placed) => setLines((ls) => ls.map((l) => (l.uid === id ? { ...l, placed, savedPlacement:null } : l))), [])
  const onUnplace = useCallback((id) => {
    setLines((ls) => ls.map((l) => (l.uid === id ? { ...l, placed: null } : l)))
    setSelected(null)
  }, [])
  const placeLine = (id) => {
    const line = lines.find((l) => l.uid === id)
    if (!line) return
    onPlace(id, clampToRoom(freeSpot(line.product, [...existing, ...lines.filter((l) => l.uid !== id)], center(), 0, bounds ? bounds.maxZ - 0.3 : -0.8), line.product, bounds))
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
    if (!swap) return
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
    setConfirmReset(false)
    searchAbort.current && searchAbort.current.abort()
    buildId.current++
    if (!featured) { setStudy(null); setSurfaces({}) }
    setUltraMaps(null)
    setUseTextures(true)
    raw.current.clear()
    setScan(null); setRoom({...featuredRoom}); setAnalyses(null); setBuild({ state: 'idle' }); setShotIdx(0)
    setRead(null); setBrief(DEFAULT_BRIEF); setLines([]); setResults(null)
    setRun({}); setOrders([]); setSelected(null); setSwap(null); setFitMode(false); setTab('brief'); setSearching(false)
  }

  const onCheckoutComplete = (placed, sum, d) => {
    const poByStore = Object.fromEntries(placed.map((p) => [p.store, p.po]))
    const ids = new Set(sum.orders.flatMap((o) => o.lines.map((l) => l.uid)))
    setLines((ls) => ls.map((l) => (ids.has(l.uid) ? { ...l, ordered: poByStore[l.product.store] || 'ordered' } : l)))
    setOrders((os) => [...os, ...placed.map((p) => ({ ...p, at: Date.now() }))])
    setDetails(d)
  }

  const counts = { finds: results ? results.ranked.length : 0, schedule: lines.length }
  const hasGL = useMemo(() => webglAvailable(), [])

  return (
    <div className="app">
      <header className="topbar">
        <Logo />
        <span className="topbar-room">{roomById[brief.room].name}</span>
        <div className="topbar-right">
          <span className={'string-status ' + STRING_MODE} title={STRING_MODE === 'live' ? 'Connected to a String agent' : 'Running String in demo mode with sample listings'}>
            <span className="status-dot" aria-hidden="true" />
            String {STRING_MODE === 'live' ? 'connected' : 'demo mode'}
          </span>
          {(scan || lines.length > 0) &&
            (confirmReset ? (
              <span className="confirm-inline" role="group" aria-label="Start a new room">
                <span>Clear this room?</span>
                <button className="btn btn-sm btn-danger" onClick={startOver}>Clear</button>
                <button className="btn btn-sm btn-quiet" onClick={() => setConfirmReset(false)} autoFocus>Keep</button>
              </span>
            ) : (
              <button className="link-btn" onClick={() => setConfirmReset(true)}>New room</button>
            ))}
        </div>
      </header>

      <main className="workspace">
        <section
          className={'stage-area' + (dragOver === 'piece' ? ' is-drop-piece' : dragOver ? ' is-drop' : '')}
          onDragOver={(e) => {
            // A piece of furniture dragged from Finds goes into the room; only files are photos.
            const types = Array.from(e.dataTransfer.types || [])
            if (types.includes(PIECE_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDragOver('piece') }
            else if (types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDragOver('photo') }
          }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false) }}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            const piece = e.dataTransfer.getData(PIECE_MIME)
            if (piece) {
              let product = null
              try { product = JSON.parse(piece) } catch { return }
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
            onChange={(e) => { onFiles(e.target.files); e.target.value = '' }}
          />
          {pending ? (
            <UploadReview
              photos={pending}
              onChange={(next) => setPending(next.length ? next : null)}
              onBuild={buildFromPending}
              onAddMore={() => fileRef.current && fileRef.current.click()}
              onCancel={() => { setPending(null); setPhotoError(null) }}
              error={photoError}
            />
          ) : build.state === 'running' || build.state === 'error' ? (
            <BuildPanel build={build} shots={shots} onRetry={() => runBuild(shots, camHeight, { auto: !scan || scan.heightAuto !== false })} onRescan={() => { setBuild({ state: 'idle' }); setScan(null); setRoom(null) }} />
          ) : room && (photo || featured) ? (
            <>
              <div className="stage-tools">
                <span className="seg" role="group" aria-label="View">
                  <button className={'seg-btn' + (view === 'model' ? ' on' : '')} aria-pressed={view === 'model'} onClick={() => setView('model')}>Room</button>
                  {photo && <button className={'seg-btn' + (view === 'photo' ? ' on' : '')} aria-pressed={view === 'photo'} onClick={() => setView('photo')}>Photos</button>}
                </span>
                {view === 'photo' && shots.length > 1 && (
                  <span className="shot-strip" role="group" aria-label="Look through photo">
                    {shots.map((s, i) => (
                      <button key={s.id} className={'shot-btn' + (i === shotIdx ? ' on' : '')} onClick={() => setShotIdx(i)} aria-pressed={i === shotIdx} aria-label={`Photo of wall ${i + 1}`}>
                        <img src={s.src} alt="" />
                        <span className="num">{i + 1}</span>
                      </button>
                    ))}
                  </span>
                )}
                <button className={'tool' + (measureMode ? ' on' : '')} aria-pressed={measureMode} onClick={() => setMeasureMode((m) => !m)}>Measure</button>
                {room && !exactScale && !measureMode && (
                  <button className="tool tool-accent" onClick={() => { setMeasureMode(true); say('Click both ends of something you know the length of: a wall, a door’s width, a bed. Then type its real length.') }} title="Measure one thing you know to make the whole room exactly 1:1">
                    Set exact scale
                  </button>
                )}
                {view === 'photo' && recon && recon.ok && (
                  <button className={'tool' + (occlusion ? ' on-quiet' : '')} aria-pressed={occlusion} onClick={() => setOcclusion((o) => !o)} title="Hide furniture behind real objects in the photo">
                    Occlusion {occlusion ? 'on' : 'off'}
                  </button>
                )}
                <label className="tool tool-field" title="How high you held the phone. It sets the room's scale.">
                  <span>Phone height</span>
                  <input
                    type="number"
                    min="80"
                    max="200"
                    step="5"
                    value={Math.round(camHeight * 100)}
                    onChange={(e) => { const v = Number(e.target.value); if (v >= 80 && v <= 200) setCamHeight(v / 100) }}
                    className="num"
                    aria-label="Phone height in centimeters"
                  />
                  <span className="muted">cm</span>
                </label>
                <button className="tool" onClick={() => fileRef.current && fileRef.current.click()}>Upload photos</button>
                <button className="tool" onClick={startCamera}>Rescan</button>
                <button className="tool" onClick={saveImage}>Save image</button>
                {featured && <button className="tool" onClick={() => setSnapshot(studyAsset(room.cleared ? 'empty.png' : 'original.png'))}>
                  {room.cleared ? 'Ultra empty room' : 'Ultra original room'}
                </button>}
                <span style={{display:view === 'model' ? 'contents' : 'none'}}>
                  <Ultra key={shots[0]?.id || "featured"} room={study ? room : (room.cleared ? room : emptied(room))} study={study}
                    samples={surfaces} stage={stageRef} lines={lines}
                    onMaps={maps => { if (!featured) setUltraMaps(maps); setUseTextures(true) }} />
                </span>
                {view === 'model' && Object.keys(surfaces).length > 0 && (
                  <button className={'tool' + (useTextures ? ' on' : '')} aria-pressed={useTextures}
                    title={Object.entries(surfaces).map(([k,v]) => k + ' from photo ' + (v.index + 1)).join(', ')}
                    onClick={() => setUseTextures(v => !v)}>Photo textures</button>
                )}
                {room && (room.cleared ? (
                  <button className="tool" onClick={restoreFurniture} title="Put back the furniture the scan found">Original room</button>
                ) : (
                  <button className="tool" onClick={clearFurniture} title="Take out the furniture the scan found and keep the walls, windows and doors">Empty room</button>
                ))}
                {room.cleared && lines.some(line => line.placed) && <button className="tool" onClick={emptyCurrentRoom}>Empty room</button>}
                {lines.some(line => line.savedPlacement) && <button className="tool" onClick={resumeShowroom}>Resume layout</button>}
                {measureMode && measured && room && (
                  <form className="scale-form" onSubmit={setScaleFromLength}>
                    <span className="num">{measured.toFixed(2)} m.</span>
                    <label>
                      <span>Real length</span>
                      <input type="number" min="10" max="3000" step="0.5" className="num" value={realLen} onChange={(e) => setRealLen(e.target.value)} aria-label="Real length in centimeters" autoFocus />
                    </label>
                    <span className="muted">cm</span>
                    <button className="tool on" type="submit" disabled={!realLen}>Set scale</button>
                  </form>
                )}
                <span className="tools-hint">
                  {measureMode
                    ? measured ? 'Know how long that really is? Type it to set the room’s exact scale.' : 'Click two points to measure, say the ends of a wall or a door’s width. Esc to stop.'
                    : view === 'model'
                    ? `${room.width.toFixed(2)} × ${room.depth.toFixed(2)} m, ${room.height.toFixed(2)} m high. ${scaleNote} Drag to orbit; pieces still drag.`
                    : lines.some((l) => l.placed) ? 'Drag to move. R rotates, arrows nudge, Delete takes out.' : results ? 'Drag pieces from Finds into the room, or use Place in room.' : 'Write a brief and send String to search.'}
                </span>
              </div>
              {featured && !study ? <img className="featured-loading" src={studyAsset(room.cleared ? 'empty.png' : 'original.png')} alt="Plumb study" /> :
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
                study={study}
                surfaces={useTextures ? ultraMaps || surfaces : null}
                bounds={bounds}
              />}
              {toast && <div className="toast" role="status">{toast}</div>}
            </>
          ) : (
            <ScanIntro
              busy={loadingPhoto}
              error={photoError}
              onCamera={startCamera}
              onUpload={() => fileRef.current && fileRef.current.click()}
              onSample={useSample}
              hasGL={hasGL}
            />
          )}
          {room && photoError && <div className="toast toast-error" role="alert">{photoError}</div>}
          {capturing && (
            <Capture
              onDone={(list) => startScan(list)}
              onCancel={() => setCapturing(false)}
              onUpload={() => { setCapturing(false); fileRef.current && fileRef.current.click() }}
            />
          )}
        </section>

        <aside className="panel">
          <nav className="tabs" role="tablist" aria-label="Panels">
            {[
              ['brief', 'Brief'],
              ['finds', 'Finds'],
              ['schedule', 'Schedule'],
            ].map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={'tab' + (tab === id ? ' on' : '')} onClick={() => setTab(id)}>
                {label}
                {counts[id] > 0 && <span className="tab-count num">{counts[id]}</span>}
              </button>
            ))}
          </nav>

          <div className="panel-scroll">
            {tab === 'brief' && <Brief brief={brief} setBrief={setBrief} read={read} room={room} building={build.state === 'running'} onSearch={runSearch} searching={searching} hasPhoto={!!room} />}
            {tab === 'finds' && (
              <>
                {searchError && (
                  <div className="panel-body">
                    <p className="form-error" role="alert">
                      {searchError} <button className="link-btn" onClick={runSearch}>Try again</button>
                    </p>
                  </div>
                )}
                <Finds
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
                  onPlaceSet={placeSet}
                  onEditBrief={() => setTab('brief')}
                />
              </>
            )}
            {tab === 'schedule' && (
              <>
                {orders.length > 0 && (
                  <div className="panel-body ordered-note">
                    <p>
                      <strong>Ordered:</strong> {orders.map((o) => o.po).join(', ')}
                    </p>
                  </div>
                )}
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

          <footer className="panel-foot">
            <Tape total={total} budget={brief.budget || 0} />
            <button className="btn btn-primary btn-block" disabled={!openLines.length} onClick={() => setCheckoutOpen(true)}>
              {openLines.length
                ? `Place ${openSummary.orders.length} ${openSummary.orders.length === 1 ? 'order' : 'orders'} with String`
                : lines.length
                  ? 'Everything here is ordered'
                  : 'Place orders with String'}
            </button>
          </footer>
        </aside>
      </main>

      {snapshot && (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Room image" onClick={() => setSnapshot(null)}>
          <div className="sheet snapshot" onClick={(e) => e.stopPropagation()}>
            <img src={snapshot} alt="Your room with the placed furniture" />
            <div className="snapshot-foot">
              <span className="muted small">If the download doesn’t start, right-click or long-press the image to save it.</span>
              <span className="snapshot-actions">
                <a className="btn btn-primary" href={snapshot} download="plumb-room.jpg">Download</a>
                <button className="btn btn-quiet" onClick={() => setSnapshot(null)}>Close</button>
              </span>
            </div>
          </div>
        </div>
      )}

      {checkoutOpen && (
        <Checkout
          lines={openLines}
          tags={tags}
          brief={brief}
          savedDetails={details}
          onComplete={onCheckoutComplete}
          onClose={(done) => {
            setCheckoutOpen(false)
            if (done) setTab('schedule')
          }}
        />
      )}
    </div>
  )
}

const STEP_TEXT = { waiting: 'Waiting', depth: 'Measuring depth', surfaces: 'Finding walls, windows and furniture', done: 'Read' }

function BuildPanel({ build, shots, onRetry, onRescan }) {
  
  
  return (
    <div className="intro">
      <div className="intro-inner build-panel">
        <div>
          <h1 className="h-xl">{build.state === 'error' ? 'The room couldn’t be built' : 'Building your room'}</h1>
          {build.state === 'error' ? (
            <>
              <p className="form-error" role="alert">{build.message}</p>
              <div className="intro-actions">
                <button className="btn btn-primary" onClick={onRescan}>Scan again</button>
                <button className="btn" onClick={onRetry}>Try again</button>
              </div>
            </>
          ) : (
            <p className="intro-lede" aria-live="polite">{build.step}…</p>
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
        </div>
        <figure className="scan-figure">
          <img className="plumb-loader" src="/plumb-loading-animation.svg" alt="A sofa and room being arranged while the room loads" style={{ width: '100%', maxHeight: 360, objectFit: 'contain' }} />
          <figcaption className="muted">The sofa, lamp, plant and cushions settle into place.</figcaption>
        </figure>
      </div>
    </div>
  )
}
