import React, { useEffect, useRef, useState } from 'react'

// Typical phone main camera: about 78° across the diagonal. Turned into a vertical FOV per frame.
const DIAG_FOV = 78
export function fovFor(w, h) {
  const t = Math.tan(((DIAG_FOV / 2) * Math.PI) / 180)
  const a = w / h
  return (2 * Math.atan(t / Math.sqrt(1 + a * a)) * 180) / Math.PI
}
export const WALL_NAMES = ['front', 'right', 'back', 'left']
const SHOTS = 4

// ---------- the generic room, drawn isometric ----------
// A 4 × 4 × 2.6 m box, a figure in the middle, and an arrow to each wall. `active` highlights one
// wall and `done` marks walls already photographed.
export function RoomDiagram({ active = -1, done = [], size = 280, labels = true }) {
  const iso = (x, y, z) => [140 + (x - z) * 26, 150 + (x + z) * 13 - y * 30]
  const P = (pts) => pts.map((p) => iso(...p).join(',')).join(' ')
  const L = -2, R = 2, H = 2.6
  // Walls in scan order: front (z = -2), right (x = 2), back (z = 2), left (x = -2).
  const walls = [
    [[L, 0, L], [R, 0, L], [R, H, L], [L, H, L]],
    [[R, 0, L], [R, 0, R], [R, H, R], [R, H, L]],
    [[R, 0, R], [L, 0, R], [L, H, R], [R, H, R]],
    [[L, 0, R], [L, 0, L], [L, H, L], [L, H, R]],
  ]
  const arrows = [[0, -1.35], [1.35, 0], [0, 1.35], [-1.35, 0]]
  const order = [0, 3, 1, 2] // draw far walls first
  return (
    <svg viewBox="0 0 280 230" width={size} height={(size * 230) / 280} className="room-diagram" role="img" aria-label="A box-shaped room with four numbered arrows from the middle to each wall">
      <polygon points={P([[L, 0, L], [R, 0, L], [R, 0, R], [L, 0, R]])} className="rd-floor" />
      {order.map((i) => (
        <polygon key={i} points={P(walls[i])} className={'rd-wall' + (i === active ? ' is-active' : done.includes(i) ? ' is-done' : '') + (i === 1 || i === 2 ? ' is-near' : '')} />
      ))}
      {arrows.map(([x, z], i) => {
        const [x1, y1] = iso(0, 0, 0)
        const [x2, y2] = iso(x, 0, z)
        const [lx, ly] = iso(x * 1.28, 0, z * 1.28)
        const on = i === active
        return (
          <g key={i} className={'rd-arrow' + (on ? ' is-active' : done.includes(i) ? ' is-done' : '')}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} markerEnd="url(#rd-head)" />
            {labels && <text x={lx} y={ly + 4} textAnchor="middle">{i + 1}</text>}
          </g>
        )
      })}
      <circle cx={iso(0, 0, 0)[0]} cy={iso(0, 0, 0)[1]} r="4" className="rd-you" />
      <line x1={iso(0, 0, 0)[0]} y1={iso(0, 0, 0)[1]} x2={iso(0, 1.35, 0)[0]} y2={iso(0, 1.35, 0)[1]} className="rd-you-line" />
      <circle cx={iso(0, 1.35, 0)[0]} cy={iso(0, 1.35, 0)[1]} r="3.5" className="rd-you" />
      <defs>
        <marker id="rd-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
        </marker>
      </defs>
    </svg>
  )
}

// Top-down map used while capturing.
function MiniMap({ active, done }) {
  const sides = [
    ['M8 8 H72', 0], ['M72 8 V72', 1], ['M72 72 H8', 2], ['M8 72 V8', 3],
  ]
  const dir = [[0, -1], [1, 0], [0, 1], [-1, 0]][active] || [0, -1]
  return (
    <svg viewBox="0 0 80 80" width="80" height="80" className="minimap" aria-hidden="true">
      {sides.map(([d, i]) => <path key={i} d={d} className={'mm-wall' + (i === active ? ' is-active' : done.includes(i) ? ' is-done' : '')} />)}
      {active >= 0 && <line x1="40" y1="40" x2={40 + dir[0] * 22} y2={40 + dir[1] * 22} className="mm-dir" markerEnd="url(#mm-head)" />}
      <circle cx="40" cy="40" r="4" className="mm-you" />
      <defs>
        <marker id="mm-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#fff" />
        </marker>
      </defs>
    </svg>
  )
}

// ---------- intro, shown on the stage before there is a room ----------
export function ScanIntro({ onCamera, onUpload, onSample, busy, error, hasGL }) {
  return (
    <div className="intro">
      <div className="intro-inner scan-intro">
        <div className="scan-intro-text">
          <h1 className="h-xl">Your room, from four photos</h1>
          <p className="intro-lede">
            Stand near the middle of the room, phone upright at chest height, and take one photo of each wall, turning right each time.
            Upload them here, or take them with the camera. Plumb fits a box to your room, measures it, and finds the windows, doors and
            furniture already there.
          </p>
          <div className="intro-actions">
            <button className="btn btn-primary btn-lg" onClick={onUpload} disabled={busy}>{busy ? 'Opening photos…' : 'Upload your photos'}</button>
            <button className="btn btn-lg" onClick={onCamera} disabled={busy}>Take photos now</button>
          </div>
          <p className="intro-drop">
            <span className="muted">Pick one to eight photos, or drop them anywhere here. iPhone HEIC, JPEG, PNG or WebP.</span>
            {hasGL && <> <button className="link-btn" onClick={onSample} disabled={busy}>Or try the sample room</button></>}
          </p>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <figure className="scan-figure">
          <RoomDiagram />
          <figcaption className="muted">Start facing any wall. Plumb assumes a box and measures how far each wall is from you.</figcaption>
        </figure>
        <dl className="intro-how">
          <div><dt>Scan</dt><dd>Four photos, one per wall. Depth and surfaces are read on this device.</dd></div>
          <div><dt>Search</dt><dd>String agents search IKEA, Article, Burrow, West Elm, CB2 and Room &amp; Board against your brief.</dd></div>
          <div><dt>Place</dt><dd>True-to-size pieces in your room model and in your photos, with the budget measured as you go.</dd></div>
          <div><dt>Buy</dt><dd>String checks out at every store at once. You confirm once.</dd></div>
        </dl>
        <p className="intro-motto">Measure twice. Buy once.</p>
      </div>
    </div>
  )
}

// ---------- device orientation: camera pitch, compass heading and roll ----------
// The camera looks along the device's -Z axis. W3C rotation matrix, Z-X'-Y'' order.
function orient(e) {
  if (e.alpha == null || e.beta == null || e.gamma == null) return null
  const r = Math.PI / 180
  const x = e.beta * r, y = e.gamma * r, z = e.alpha * r
  const cX = Math.cos(x), cY = Math.cos(y), cZ = Math.cos(z), sX = Math.sin(x), sY = Math.sin(y), sZ = Math.sin(z)
  const m13 = cY * sZ * sX + cZ * sY
  const m23 = sZ * sY - cZ * cY * sX
  const m33 = cX * cY
  const m31 = -cX * sY
  const m32 = sX
  const dir = [-m13, -m23, -m33] // east, north, up
  const pitch = (Math.asin(Math.max(-1, Math.min(1, dir[2]))) * 180) / Math.PI
  const heading = e.webkitCompassHeading != null ? e.webkitCompassHeading : (Math.atan2(dir[0], dir[1]) * 180) / Math.PI
  const roll = (Math.atan2(m31, m32) * 180) / Math.PI
  return { pitch, heading, roll }
}
const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180

// ---------- full-screen capture ----------
export function Capture({ onDone, onCancel, onUpload }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const orientRef = useRef(null)
  const [shots, setShots] = useState([])
  const [error, setError] = useState(null)
  const [ready, setReady] = useState(false)
  const [level, setLevel] = useState(null)
  const [flash, setFlash] = useState(false)
  const [retake, setRetake] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function start() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('This page can’t use the camera here. Cameras need a secure (https) page. Upload photos instead.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        })
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        streamRef.current = stream
        const v = videoRef.current
        v.srcObject = stream
        await v.play().catch(() => {})
        setReady(true)
      } catch (e) {
        const n = e && e.name
        setError(
          n === 'NotAllowedError' || n === 'SecurityError'
            ? 'Camera access was blocked. Allow the camera for this site in your browser settings, or upload photos instead.'
            : n === 'NotFoundError' || n === 'OverconstrainedError'
            ? 'No camera was found on this device. Upload photos instead.'
            : 'The camera couldn’t start. Upload photos instead.'
        )
      }
    }
    start()
    let raf = 0
    const onOrient = (e) => {
      const o = orient(e)
      if (!o) return
      orientRef.current = o
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; setLevel(orientRef.current) })
    }
    window.addEventListener('deviceorientation', onOrient)
    return () => {
      cancelled = true
      window.removeEventListener('deviceorientation', onOrient)
      cancelAnimationFrame(raf)
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop())
    }
  }, [])

  const index = retake != null ? retake : shots.length
  const finished = retake == null && shots.length >= SHOTS

  const capture = () => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight))
    const w = Math.round(v.videoWidth * scale), h = Math.round(v.videoHeight * scale)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d').drawImage(v, 0, 0, w, h)
    const o = orientRef.current
    const shot = {
      id: Math.random().toString(36).slice(2, 9),
      src: c.toDataURL('image/jpeg', 0.86),
      w, h,
      heading: o ? o.heading : null,
      calib: { h: 1.35, tilt: o ? Math.max(-45, Math.min(10, o.pitch)) : -8, fov: fovFor(w, h) },
      tiltFromSensor: !!o,
    }
    setFlash(true)
    setTimeout(() => setFlash(false), 140)
    setShots((ss) => {
      const next = [...ss]
      next[index] = shot
      return next
    })
    setRetake(null)
  }

  const finish = () => {
    // Yaw from the compass when every shot has one, else by order: turning right each time.
    const haveHeading = shots.every((s) => s.heading != null)
    const out = shots.map((s, i) => ({
      ...s,
      yaw: haveHeading ? -wrap(s.heading - shots[0].heading) : -90 * i,
    }))
    onDone(out)
  }

  const isLevel = level && Math.abs(level.roll) < 6 && Math.abs(level.pitch) < 20

  return (
    <div className="capture" role="dialog" aria-modal="true" aria-label="Scan the room">
      <video ref={videoRef} className="capture-video" playsInline muted />
      {flash && <div className="capture-flash" />}
      <div className="capture-top">
        <div>
          <p className="capture-step">{finished ? 'All four walls' : `Wall ${index + 1} of ${SHOTS}`}</p>
          <p className="capture-help">
            {finished
              ? 'Build the room, or tap a photo to retake it.'
              : retake != null
              ? `Face wall ${retake + 1} again and take the photo.`
              : index === 0
              ? 'Face any wall, with the floor where it meets the wall in view.'
              : 'Turn right to face the next wall.'}
          </p>
        </div>
        <MiniMap active={finished ? -1 : index} done={shots.map((s, i) => (s ? i : -1)).filter((i) => i >= 0)} />
      </div>
      {level && !finished && (
        <div className={'capture-level' + (isLevel ? ' is-level' : '')} style={{ transform: `translate(-50%, -50%) rotate(${-level.roll}deg)` }} aria-hidden="true" />
      )}
      {error && (
        <div className="capture-error" role="alert">
          <p>{error}</p>
          <div className="capture-error-actions">
            <button className="btn btn-primary" onClick={onUpload}>Upload photos</button>
            <button className="btn" onClick={onCancel}>Back</button>
          </div>
        </div>
      )}
      <div className="capture-bottom">
        <div className="capture-thumbs">
          {Array.from({ length: SHOTS }, (_, i) => (
            <button
              key={i}
              className={'capture-thumb' + (i === index && !finished ? ' is-next' : '')}
              disabled={!shots[i]}
              onClick={() => setRetake(i)}
              aria-label={shots[i] ? `Retake wall ${i + 1}` : `Wall ${i + 1}, not taken yet`}
            >
              {shots[i] ? <img src={shots[i].src} alt="" /> : <span className="num">{i + 1}</span>}
            </button>
          ))}
        </div>
        <div className="capture-controls">
          <button className="btn btn-ghost-light" onClick={onCancel}>Cancel</button>
          {!finished ? (
            <button className="shutter" onClick={capture} disabled={!ready} aria-label={`Take photo of wall ${index + 1}`} />
          ) : (
            <span className="shutter-spacer" />
          )}
          <button className={'btn ' + (finished ? 'btn-primary' : 'btn-ghost-light')} onClick={finish} disabled={!shots.filter(Boolean).length || retake != null || shots.length !== shots.filter(Boolean).length}>
            {finished ? 'Build room' : 'Finish'}
          </button>
        </div>
      </div>
    </div>
  )
}

// iOS asks for motion permission from a user gesture.
export async function askMotionPermission() {
  try {
    const D = window.DeviceOrientationEvent
    if (D && typeof D.requestPermission === 'function') await D.requestPermission()
  } catch {}
}

// ---------- review uploaded photos: which wall does each one face? ----------
const WALL_LABEL = ['Wall 1, where you started', 'Wall 2, on your right', 'Wall 3, behind you', 'Wall 4, on your left']

export function UploadReview({ photos, onChange, onBuild, onAddMore, onCancel, error }) {
  const [study, setStudy] = useState(false)
  const eligible = photos.length === 4 && photos.every((p,i) => p.wall === i)
  const move = (i, d) => {
    const j = i + d
    if (j < 0 || j >= photos.length) return
    const next = [...photos]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  const setWall = (i, wall) => onChange(photos.map((p, k) => (k === i ? { ...p, wall } : p)))
  const remove = (i) => onChange(photos.filter((_, k) => k !== i))
  const walls = photos.map((p) => p.wall)
  const covered = new Set(walls)
  return (
    <div className="intro">
      <div className="intro-inner upload-review">
        <div>
          <h1 className="h-xl">Which wall is in each photo?</h1>
          <p className="intro-lede">
            Plumb guessed from the order you picked them, turning right from the first. Change any that are wrong. One photo per wall is ideal; a
            second photo of the same wall makes it more accurate.
          </p>
          <ol className="upload-list">
            {photos.map((p, i) => (
              <li key={p.key} className="upload-row">
                <img src={p.src} alt={`Photo ${i + 1}`} />
                <div className="upload-meta">
                  <label className="upload-wall">
                    <span className="sr-only">Wall in photo {i + 1}</span>
                    <select value={p.wall} onChange={(e) => setWall(i, Number(e.target.value))}>
                      {WALL_LABEL.map((l, w) => <option key={w} value={w}>{l}</option>)}
                    </select>
                  </label>
                  <span className="muted num">{p.w} × {p.h}</span>
                </div>
                <div className="upload-actions">
                  <button className="icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move photo ${i + 1} up`} title="Move up">
                    <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 12l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                  </button>
                  <button className="icon-btn" onClick={() => move(i, 1)} disabled={i === photos.length - 1} aria-label={`Move photo ${i + 1} down`} title="Move down">
                    <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                  </button>
                  <button className="icon-btn" onClick={() => remove(i)} aria-label={`Remove photo ${i + 1}`} title="Remove">
                    <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {eligible && <label style={{display:'block',margin:'10px 0'}}>
            <input type="checkbox" checked={study} onChange={e=>setStudy(e.target.checked)} /> Study 01 · calibrated furniture &amp; window
            <small style={{display:'block'}}>Only for IMG_0670–0673 in order. Includes the photographed screen and exterior.</small>
          </label>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="intro-actions">
            <button className="btn btn-primary btn-lg" onClick={()=>onBuild(eligible && study)} disabled={!photos.length}>
              Build room from {photos.length} photo{photos.length === 1 ? '' : 's'}
            </button>
            <button className="btn btn-lg" onClick={onAddMore} disabled={photos.length >= 8}>Add photos</button>
            <button className="btn btn-quiet btn-lg" onClick={onCancel}>Cancel</button>
          </div>
          {covered.size < 4 && photos.length > 0 && (
            <p className="intro-drop muted">
              {4 - covered.size} wall{4 - covered.size > 1 ? 's' : ''} without a photo will be placed 1.2 m from where you stood and drawn faint.
            </p>
          )}
        </div>
        <figure className="scan-figure">
          <RoomDiagram done={[...covered]} />
          <figcaption className="muted">Blue walls have a photo. Stand in one spot for all of them, near the middle of the room.</figcaption>
        </figure>
      </div>
    </div>
  )
}
