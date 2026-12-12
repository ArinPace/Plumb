// Dev-only benchmark: real rooms from CC0 360° panoramas (Poly Haven), cut into the 4-photo scan.
// Every view comes from one spot, so the lens, the tilt and the camera positions are known exactly.
// Not imported by the app.
import * as THREE from 'three'
import { segment, estimateDepth } from '../lib/depth.js'
import { analyzeScan, fuseRoom, photoPixels } from '../lib/scan.js'
import { lineSegments, calibrateLines } from '../lib/vp.js'
import { buildRoom } from '../lib/roommodel.js'

export const ROOMS = [
  'hotel_room', 'lythwood_room', 'lythwood_lounge', 'kiara_interior', 'lebombo', 'small_empty_room_1',
  'small_empty_room_3', 'relax_inn_seaview_suite', 'old_room', 'hospital_room', 'en_suite', 'reading_room',
  'small_empty_house', 'st_fagans_interior', 'cabin', 'empty_play_room', 'combination_room', 'pine_attic',
  'wooden_lounge', 'yoga_room', 'white_home_studio', 'church_meeting_room',
]

const W = 1200, H = 900
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
// Per-room scan settings: a phone lens between 60° and 88°, a downward tilt and a hand-held yaw error.
export function settings(name) {
  let s = hash(name) || 1
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  return {
    fov: [60, 66, 72, 78, 84, 88][Math.floor(rnd() * 6)],
    pitch: -(7 + Math.round(rnd() * 8)),
    jitter: [0, 1, 2, 3].map(() => Math.round((rnd() - 0.5) * 12)),
  }
}

const panoCache = new Map()
async function pano(name) {
  if (panoCache.has(name)) return panoCache.get(name)
  const img = new Image(); img.src = `/dev-scan/pano/${name}.jpg`; await img.decode()
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0)
  const p = { data: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }
  panoCache.clear(); panoCache.set(name, p)
  return p
}

// A pinhole view of the panorama, posed like a three.js camera (YXZ: yaw, then pitch).
export async function view(name, { yaw = 0, pitch = 0, fov = 70, w = W, h = H } = {}) {
  const P = await pano(name)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const ctx = c.getContext('2d'); const out = ctx.createImageData(w, h)
  const e = new THREE.Euler(THREE.MathUtils.degToRad(pitch), THREE.MathUtils.degToRad(yaw), 0, 'YXZ')
  const m = new THREE.Matrix4().makeRotationFromEuler(e).elements
  const ty = Math.tan(THREE.MathUtils.degToRad(fov) / 2), tx = ty * (w / h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const cx = ((2 * (x + 0.5)) / w - 1) * tx, cy = (1 - (2 * (y + 0.5)) / h) * ty, cz = -1
    const dx = m[0] * cx + m[4] * cy + m[8] * cz, dy = m[1] * cx + m[5] * cy + m[9] * cz, dz = m[2] * cx + m[6] * cy + m[10] * cz
    const n = Math.hypot(dx, dy, dz)
    const lon = Math.atan2(dx, -dz), lat = Math.asin(dy / n)
    const u = (0.5 + lon / (2 * Math.PI)) * P.w - 0.5, v = (0.5 - lat / Math.PI) * P.h - 0.5
    const x0 = Math.floor(u), y0 = Math.max(0, Math.min(P.h - 2, Math.floor(v))), fx = u - x0, fy = v - y0
    const xa = ((x0 % P.w) + P.w) % P.w, xb = (xa + 1) % P.w
    const o = (y * w + x) * 4
    for (let k = 0; k < 3; k++) {
      const a = P.data[(y0 * P.w + xa) * 4 + k], b = P.data[(y0 * P.w + xb) * 4 + k]
      const cc = P.data[((y0 + 1) * P.w + xa) * 4 + k], d = P.data[((y0 + 1) * P.w + xb) * 4 + k]
      out.data[o + k] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy
    }
    out.data[o + 3] = 255
  }
  ctx.putImageData(out, 0, 0)
  return c.toDataURL('image/jpeg', 0.9)
}

// Which way the walls run: the panorama's heading that faces a wall square-on.
// A view at heading v reports yaw p; the square heading is v - p (checked on the test rooms).
async function wallHeading(name) {
  const lines = async (v) => lineSegments(await photoPixels(await view(name, { yaw: v, pitch: 0, fov: 90, w: 640, h: 480 }), 640))
  const yawAt = async (v) => { const c = calibrateLines([await lines(v)], { knownFov: 90 }); return c && c.poses[0] ? c.poses[0].yaw : null }
  // All four directions together: the consensus offset from square.
  const views = [0, -90, -180, -270]
  const cal = calibrateLines(await Promise.all(views.map(lines)), { knownFov: 90 })
  const ys = cal ? cal.poses.filter(Boolean).map((p) => p.yaw) : [0]
  const wrap = (d) => ((((d + 45) % 90) + 90) % 90) - 45
  const cons = ys.map((y) => ({ y, n: ys.filter((z) => Math.abs(wrap(z - y)) <= 8).length })).sort((a, b) => b.n - a.n)[0].y
  let h = -cons
  // Refine until a view at h is square on (|yaw| small).
  for (let k = 0; k < 4; k++) {
    const p = await yawAt(h)
    if (p == null) break
    if (Math.abs(p) <= 2) break
    h -= p
  }
  return Math.round(((h % 90) + 135) % 90 - 45)
}

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('plumb-dev', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
  })
}
async function kv(key, val) {
  const db = await idb()
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', val === undefined ? 'readonly' : 'readwrite')
    const r = val === undefined ? tx.objectStore('kv').get(key) : tx.objectStore('kv').put(val, key)
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
  })
}

// The four photos and the model outputs for one room (cached).
export async function load(name) {
  const S = settings(name)
  const hk = `heading2:${name}`
  let heading = await kv(hk)
  if (heading == null) { heading = await wallHeading(name); await kv(hk, heading) }
  const key = `pano5:${name}:${heading}:${S.fov}:${S.pitch}:${S.jitter.join(',')}`
  let hit = await kv(key)
  const shots = []
  for (let i = 0; i < 4; i++) {
    const yaw = heading - 90 * i + S.jitter[i]
    const src = await view(name, { yaw, pitch: S.pitch, fov: S.fov })
    // The app only knows "turned right a quarter each time".
    shots.push({ src, w: W, h: H, yaw: -90 * i, calib: { h: 1.5, tilt: -8, fov: 60 }, tiltFromSensor: false, truth: { yaw: S.jitter[i], heading } })
  }
  let R
  if (hit) R = hit.R
  else {
    R = []
    for (const s of shots) {
      const [d, g, px] = await Promise.all([estimateDepth(s.src, () => {}), segment(s.src, () => {}), photoPixels(s.src)])
      R.push({ depth: d, seg: g, px })
    }
    await kv(key, { heading, R })
  }
  for (let i = 0; i < 4; i++) {
    R[i].big = await photoPixels(shots[i].src, 1024)
    R[i].lines = lineSegments(await photoPixels(shots[i].src, 640))
  }
  return { name, S, shots, R }
}

export function solve(set, camHeight = 1.5) {
  const A = analyzeScan(set.shots, set.R, camHeight)
  const ok = A.some((a) => a && a.ok)
  return { ...set, analyses: A, room: ok ? fuseRoom(set.shots, A) : null }
}

// What we can check without a tape measure.
export function score(res) {
  const { S, analyses: A, room } = res
  const f = (v) => (v == null ? null : +v.toFixed(2))
  const a0 = A.find((a) => a && a.ok) || {}
  const out = { name: res.name, fov: [S.fov, a0.fov], tilt: [S.pitch, f(a0.tilt)] }
  // Yaw offsets are only known up to the heading, so compare each photo against the scan's median.
  const yo = A.map((a) => (a && a.yawOffset != null ? a.yawOffset : null))
  const med = (v) => { const x = v.filter((t) => t != null).sort((p, q) => p - q); return x[Math.floor(x.length / 2)] }
  const jm = med(S.jitter), ym = med(yo)
  const errs = (sg) => yo.map((y, i) => (y == null ? null : f(Math.abs(sg * (y - ym) - (S.jitter[i] - jm)))))
  const e1 = errs(1), e2 = errs(-1)
  out.yawErr = e1.reduce((t, v) => t + (v || 0), 0) <= e2.reduce((t, v) => t + (v || 0), 0) ? e1 : e2
  out.heading = [res.shots[0].truth.heading, f(ym)]
  if (!room) return { ...out, fail: 'no room' }
  out.dims = [f(room.width), f(room.depth), f(room.height)]
  out.h = f(a0.camHeight)
  out.drift = f(Math.max(...room.cameras.map((c) => Math.hypot(c.x, c.z))))
  out.doors = room.wallItems.filter((i) => i.kind === 'door').map((i) => f(i.v1))
  out.walls = room.wallItems.map((i) => i.kind[0]).join('')
  out.items = room.items.map((o) => o.kind).join(',')
  out.assumed = room.assumed
  return out
}

// Photo and model side by side from each camera, plus a plan.
export async function compare(res) {
  const { room, analyses, shots } = res
  let host = document.getElementById('devseg'); if (host) host.remove()
  host = document.createElement('canvas'); host.id = 'devseg'; host.width = 1400; host.height = 1050
  host.style.cssText = 'position:fixed;left:0;top:0;width:1400px;height:1050px;z-index:99999;background:#222'
  host.onclick = () => host.remove()
  document.body.appendChild(host)
  const ctx = host.getContext('2d'); ctx.fillStyle = '#222'; ctx.fillRect(0, 0, 1400, 1050)
  ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'
  if (!room) { ctx.fillText(res.name + ': no room', 20, 30); return 'no room' }
  const scene = new THREE.Scene()
  scene.add(buildRoom(room))
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a8a8a', 2.2))
  const dl = new THREE.DirectionalLight('#ffffff', 1.2); dl.position.set(2, 5, 3); scene.add(dl)
  const w = 348, h = 261
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  r.setSize(w, h); r.setClearColor('#333')
  for (let i = 0; i < 4; i++) {
    const a = analyses[i], c = room.cameras[i]
    const ox = (i % 2) * 700, oy = Math.floor(i / 2) * 263
    const img = new Image(); img.src = shots[i].src; await img.decode()
    ctx.drawImage(img, ox, oy, w, h)
    if (!a || !a.ok || !c) continue
    const cam = new THREE.PerspectiveCamera(a.fov || 60, 4 / 3, 0.05, 50)
    cam.rotation.order = 'YXZ'
    cam.position.set(c.x, a.camHeight || 1.5, c.z)
    cam.rotation.set(THREE.MathUtils.degToRad(a.tilt || 0), THREE.MathUtils.degToRad(c.yaw), THREE.MathUtils.degToRad(a.roll || 0))
    r.render(scene, cam)
    ctx.drawImage(r.domElement, ox + 350, oy)
  }
  r.setSize(696, 520)
  const cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2, span = Math.max(room.width, room.depth)
  const cam = new THREE.PerspectiveCamera(40, 696 / 520, 0.1, 100)
  cam.position.set(cx + span * 0.9, span * 1.5, cz + span * 1.2); cam.lookAt(cx, 0.4, cz)
  r.render(scene, cam); ctx.drawImage(r.domElement, 0, 528)
  const top = new THREE.OrthographicCamera(-span * 0.6 * 696 / 520, span * 0.6 * 696 / 520, span * 0.6, -span * 0.6, 0.1, 50)
  top.position.set(cx, 20, cz); top.up.set(0, 0, -1); top.lookAt(cx, 0, cz)
  r.render(scene, top); ctx.drawImage(r.domElement, 702, 528)
  ctx.fillStyle = '#fff'; ctx.fillText(`${res.name}  ${room.width.toFixed(2)} × ${room.depth.toFixed(2)} × ${room.height.toFixed(2)} m`, 712, 1042)
  r.dispose()
  return 'drawn'
}

// Run every room in the background; results land in window.__bench.
export async function runAll(names = ROOMS) {
  window.__bench = window.__bench || {}
  for (const n of names) {
    if (window.__bench[n] && window.__bench[n].loaded) continue
    try {
      const set = await load(n)
      window.__bench[n] = { loaded: true, set }
    } catch (e) { window.__bench[n] = { error: String(e) } }
  }
  return 'done'
}
export function scoreAll() {
  return Object.entries(window.__bench || {}).filter(([, v]) => v.set).map(([, v]) => score(solve(v.set)))
}
