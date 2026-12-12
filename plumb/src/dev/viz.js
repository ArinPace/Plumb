// Dev-only helpers for iterating on the scan solver with real photos. Not imported by the app.
import { segment, estimateDepth } from '../lib/depth.js'
const PAL = { wall: '#dddddd', floor: '#a0522d', rug: '#d2b48c', ceiling: '#ffffff', shelf: '#1f4cc9', bookcase: '#3366ff', book: '#0000ff', desk: '#00aa00', table: '#ffff00', 'coffee table': '#aaaa00', chair: '#ff00ff', sofa: '#ff8800', armchair: '#ffaa00', windowpane: '#00ffff', door: '#008888', 'crt screen': '#ff0000', monitor: '#990000', 'television receiver': '#ff0000', screen: '#ff4444', cabinet: '#00ff88', 'chest of drawers': '#00cc66', person: '#888888', pillow: '#ff99cc', cushion: '#ff66aa', blanket: '#cccccc', curtain: '#9966ff', blind: '#6600cc', lamp: '#ffee88', plant: '#00ff00', 'glass': '#88ffff' }
export async function seg(model, n = 4) {
  const out = []
  for (let i = 1; i <= n; i++) out.push(await segment(`/dev-scan/${i}.jpg`, () => {}, model))
  return out
}
export async function depth(n = 4) {
  const out = []
  for (let i = 1; i <= n; i++) out.push(await estimateDepth(`/dev-scan/${i}.jpg`, () => {}))
  return out
}
export function hist(s) {
  const counts = {}
  for (const l of s.data) counts[s.labels[l]] = (counts[s.labels[l]] || 0) + 1
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).filter((e) => e[1] / s.data.length > 0.003).map(([k, v]) => `${k} ${((v / s.data.length) * 100).toFixed(1)}`).join(', ')
}
export function show(segs, cols = 2) {
  let host = document.getElementById('devseg'); if (host) host.remove()
  host = document.createElement('div'); host.id = 'devseg'
  host.style.cssText = `position:fixed;inset:0;z-index:99999;background:#222;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px;padding:4px;overflow:auto`
  host.onclick = () => host.remove()
  document.body.appendChild(host)
  segs.forEach((s, i) => {
    const c = document.createElement('canvas'); c.width = s.w; c.height = s.h
    c.style.cssText = `width:100%;image-rendering:pixelated;background:url(/dev-scan/${(i % 4) + 1}.jpg);background-size:100% 100%`
    const ctx = c.getContext('2d'); const im = ctx.createImageData(s.w, s.h)
    for (let k = 0; k < s.data.length; k++) {
      const col = PAL[s.labels[s.data[k]]] || '#000000'
      im.data.set([parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16), 140], k * 4)
    }
    ctx.putImageData(im, 0, 0); host.appendChild(c)
  })
}

import { analyzeScan, fuseRoom, photoPixels, wallOrtho, measureWall } from '../lib/scan.js'
import { lineSegments } from '../lib/vp.js'
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('plumb-dev', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
async function kv(key, val) {
  const db = await idb()
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', val === undefined ? 'readonly' : 'readwrite')
    const st = tx.objectStore('kv')
    const r = val === undefined ? st.get(key) : st.put(val, key)
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
export async function raws(n = 4, key = 'raws-b4') {
  const hit = await kv(key)
  if (hit) {
    for (let i = 0; i < hit.length; i++) {
      hit[i].big = await photoPixels(`/dev-scan/${i + 1}.jpg`, 1024)
      if (!hit[i].lines) hit[i].lines = lineSegments(await photoPixels(`/dev-scan/${i + 1}.jpg`, 640))
    }
    return hit
  }
  const out = await rawsFresh(n)
  await kv(key, out)
  return out
}
async function rawsFresh(n) {
  const out = []
  for (let i = 1; i <= n; i++) {
    const src = `/dev-scan/${i}.jpg`
    const [d, s, px, big] = await Promise.all([estimateDepth(src, () => {}), segment(src, () => {}), photoPixels(src), photoPixels(src, 640)])
    out.push({ depth: d, seg: s, px, lines: lineSegments(big), big: await photoPixels(src, 1024) })
  }
  return out
}
export function shots(fov = 60, n = 4) {
  return Array.from({ length: n }, (_, i) => ({ src: `/dev-scan/${i + 1}.jpg`, w: 2000, h: 1500, yaw: -90 * i, calib: { h: 1.35, tilt: -8, fov }, tiltFromSensor: false }))
}
export function solve(R, fov, camHeight = 1.35) {
  const S = shots(fov, R.length)
  const A = analyzeScan(S, R, camHeight)
  return { shots: S, analyses: A, room: fuseRoom(S, A) }
}

import * as THREE from 'three'
import { buildRoom } from '../lib/roommodel.js'
// Render the solved room from every photo's camera, beside the photo, plus a plan view.
export async function compare(res, camHeight = 1.35) {
  const { room, analyses } = res
  let host = document.getElementById('devseg'); if (host) host.remove()
  host = document.createElement('canvas'); host.id = 'devseg'; host.width = 1400; host.height = 1050
  host.style.cssText = 'position:fixed;left:0;top:0;width:1400px;height:1050px;z-index:99999;background:#222'
  host.onclick = () => host.remove()
  document.body.appendChild(host)
  const ctx = host.getContext('2d'); ctx.fillStyle = '#222'; ctx.fillRect(0, 0, 1400, 1050)
  const scene = new THREE.Scene()
  scene.add(buildRoom(room))
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a8a8a', 2.2))
  const dl = new THREE.DirectionalLight('#ffffff', 1.2); dl.position.set(2, 5, 3); scene.add(dl)
  const W = 348, H = 261
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  r.setSize(W, H); r.setClearColor('#333')
  for (let i = 0; i < room.cameras.length && i < 4; i++) {
    const a = analyses[i], c = room.cameras[i]
    const ox = (i % 2) * 700, oy = Math.floor(i / 2) * 263
    const img = new Image(); img.src = `/dev-scan/${i + 1}.jpg`; await img.decode()
    ctx.drawImage(img, ox, oy, W, H)
    const cam = new THREE.PerspectiveCamera(a.fov || 60, 4 / 3, 0.05, 50)
    cam.rotation.order = 'YXZ'
    cam.position.set(c.x, a.camHeight || camHeight, c.z)
    cam.rotation.set(((a.tilt || 0) * Math.PI) / 180, (c.yaw * Math.PI) / 180, ((a.roll || 0) * Math.PI) / 180)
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
  // cameras on the plan
  const sx = (x) => 702 + 348 + ((x - cx) / (span * 0.6 * 696 / 520)) * 348, sz = (z) => 528 + 260 + ((z - cz) / (span * 0.6)) * 260
  room.cameras.forEach((c, i) => { ctx.fillStyle = '#f00'; ctx.beginPath(); ctx.arc(sx(c.x), sz(c.z), 5, 0, 7); ctx.fill(); const y = (c.yaw * Math.PI) / 180; ctx.strokeStyle = '#f00'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx(c.x), sz(c.z)); ctx.lineTo(sx(c.x - Math.sin(y) * 0.6), sz(c.z - Math.cos(y) * 0.6)); ctx.stroke(); ctx.fillText(String(i + 1), sx(c.x) + 7, sz(c.z)) })
  r.dispose()
  return 'drawn'
}
export function summary(res) {
  const { room } = res
  const f = (v) => +v.toFixed(2)
  return JSON.stringify({
    dims: [f(room.width), f(room.depth), f(room.height)], assumed: room.assumed,
    cams: room.cameras.map((c) => [f(c.x), f(c.z), f(c.yaw)]),
    wall: room.wallItems.map((i) => `${i.kind}:${i.wall} u${f(i.u0)}..${f(i.u1)} v${f(i.v0)}..${f(i.v1)}`),
    items: room.items.map((o) => `${o.kind} (${f(o.x)},${f(o.z)}) ${f(o.w)}x${f(o.d)}x${f(o.h)} r${f(o.rot)}`),
    shots: res.analyses.map((a) => a && a.ok ? `fov${a.fov} t${a.tilt} y${a.yawOffset} F${a.front && f(a.front)} L${a.left && f(a.left)} R${a.right && f(a.right)} C${a.ceiling && f(a.ceiling)}` : 'x'),
  }, null, 1)
}

export function orthos(res, R, camHeight = 1.35, mode = 'rgb') {
  let host = document.getElementById('devseg'); if (host) host.remove()
  host = document.createElement('div'); host.id = 'devseg'
  host.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#222;display:grid;grid-template-columns:1fr;gap:3px;padding:3px;overflow:auto'
  host.onclick = () => host.remove()
  document.body.appendChild(host)
  const out = []
  res.shots.forEach((sh, i) => {
    const o = wallOrtho(sh, R[i], res.analyses[i], camHeight)
    out.push(o)
    if (!o) return
    const w = o.maxC - o.minC + 1
    const c = document.createElement('canvas'); c.width = w; c.height = o.rows; c.style.cssText = 'width:100%;image-rendering:pixelated'
    const ctx = c.getContext('2d'); const im = ctx.createImageData(w, o.rows)
    for (let y = 0; y < o.rows; y++) for (let x = 0; x < w; x++) {
      const k = y * o.cols + x + o.minC, q = (y * w + x) * 4
      if (mode === 'lab') { const col = PAL[o.lab[k]] || '#000000'; im.data.set([parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16), 255], q) }
      else im.data.set([o.rgb[k * 3], o.rgb[k * 3 + 1], o.rgb[k * 3 + 2], 255], q)
    }
    ctx.putImageData(im, 0, 0)
    const m = measureWall(o); o.m = m
    if (m) {
      const px = (x) => (x - o.X0) / o.res - o.minC, py = (h) => o.rows - h / o.res
      ctx.lineWidth = 1.5
      ctx.fillStyle = 'rgba(255,140,0,0.55)'; for (const b of m.books) ctx.fillRect(px(b.x0), py(b.y + b.h), px(b.x1) - px(b.x0), b.h / o.res)
      ctx.strokeStyle = '#00f'; for (const sh of m.shelves) { ctx.beginPath(); ctx.moveTo(px(sh.x0), py(sh.y)); ctx.lineTo(px(sh.x1), py(sh.y)); ctx.stroke() }
      ctx.strokeStyle = '#f00'; for (const r of m.rails) { ctx.beginPath(); ctx.moveTo(px(r.x), py(r.y0)); ctx.lineTo(px(r.x), py(r.y1)); ctx.stroke() }
      ctx.strokeStyle = '#0c0'; ctx.lineWidth = 3; for (const d of m.desks) { ctx.beginPath(); ctx.moveTo(px(d.x0), py(d.y)); ctx.lineTo(px(d.x1), py(d.y)); ctx.stroke() }
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#0f8'; for (const d of m.drawers) ctx.strokeRect(px(d.x0), py(d.y1), px(d.x1) - px(d.x0), (d.y1 - d.y0) / o.res)
      if (m.tv) { ctx.strokeStyle = '#f0f'; ctx.strokeRect(px(m.tv.x0), py(m.tv.y1), px(m.tv.x1) - px(m.tv.x0), (m.tv.y1 - m.tv.y0) / o.res) }
      if (m.glazing) { const g = m.glazing; ctx.strokeStyle = '#ff0'; ctx.strokeRect(px(g.x0), py(g.y1), px(g.x1) - px(g.x0), (g.y1 - g.y0) / o.res); ctx.strokeStyle = '#f0f'; for (const x of g.mullions) { ctx.beginPath(); ctx.moveTo(px(x), py(g.y0)); ctx.lineTo(px(x), py(g.y1)); ctx.stroke() } for (const y of g.transoms) { ctx.beginPath(); ctx.moveTo(px(g.x0), py(y)); ctx.lineTo(px(g.x1), py(y)); ctx.stroke() } if (g.door) { ctx.strokeStyle = '#0ff'; ctx.strokeRect(px(g.door.x0), py(2.1), px(g.door.x1) - px(g.door.x0), 2.1 / o.res) } }
    }
    host.appendChild(c)
  })
  return out
}

import { renderSampleScan } from '../lib/offscreen.js'
import { CATALOG } from '../lib/catalog.js'
export async function sample() {
  const shots = await renderSampleScan(CATALOG)
  const R = []
  for (const s of shots) {
    const [d, g, px, big, small] = await Promise.all([estimateDepth(s.src, () => {}), segment(s.src, () => {}), photoPixels(s.src), photoPixels(s.src, 1024), photoPixels(s.src, 640)])
    R.push({ depth: d, seg: g, px, big, lines: lineSegments(small) })
  }
  return { shots, R }
}
