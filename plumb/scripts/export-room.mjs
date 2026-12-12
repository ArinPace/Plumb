// Export a randomly furnished room, built with Plumb's own room model, as a .glb file.
//   node scripts/export-room.mjs [out.glb] [seed]
import { writeFileSync } from 'node:fs'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { buildRoom } from '../src/lib/roommodel.js'

// Just enough browser for the room builder and the exporter.
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) }) }
globalThis.FileReader = class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend && this.onloadend() }) }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); this.onloadend && this.onloadend() }) }
}

const out = process.argv[2] || 'room.glb'
let seed = Number(process.argv[3] || Date.now() % 100000)
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const pick = (a) => a[Math.floor(rnd() * a.length)]
const between = (a, b) => a + rnd() * (b - a)
const r2 = (x) => Math.round(x * 100) / 100

const W = r2(between(3.6, 5.2)), D = r2(between(3.8, 5.6)), H = r2(between(2.55, 2.95))
const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2
const sofaColor = pick(['#B98A4E', '#7D8B74', '#9AA5B1', '#A8604A', '#C9B79C'])
const wood = pick(['#9B6B43', '#B88A5A', '#7A5236'])
const room = {
  x0, x1, z0, z1, height: H, assumed: {},
  wallColor: pick(['#EDEBE6', '#E6E9E8', '#EFE9E0']),
  floorColor: pick(['#B08A62', '#8A6A4C', '#C7AE8A']),
  floorWood: true,
  wallItems: [
    { kind: 'window', wall: 'front', u0: r2(-W * 0.32), u1: r2(W * 0.32), v0: 0.45, v1: r2(H - 0.2), color: '#2B2D2C' },
    { kind: 'door', wall: 'left', u0: r2(z1 - 1.3), u1: r2(z1 - 0.4), v0: 0, v1: 2.05, color: '#E9E6E0' },
    { kind: 'art', wall: 'left', u0: r2(z0 + 0.9), u1: r2(z0 + 1.7), v0: 1.3, v1: 1.9, color: pick(['#C9A66B', '#5D7A8C', '#B5543C']) },
  ],
  items: [
    { kind: 'rug', x: 0, z: r2(z0 + D * 0.45), w: r2(W * 0.6), d: r2(D * 0.45), h: 0.01, rot: 0, color: pick(['#E3DCC8', '#C9CFC6', '#D8C3A5']) },
    { kind: 'sofa', x: 0, z: r2(z0 + 0.6), w: r2(Math.min(2.3, W * 0.55)), d: 0.92, h: 0.82, rot: 0, color: sofaColor },
    { kind: 'coffee', x: 0, z: r2(z0 + 1.75), w: 1.1, d: 0.6, h: 0.4, rot: 0, color: wood },
    { kind: 'armchair', x: r2(-W * 0.16), z: r2(z0 + 2.75), w: 0.8, d: 0.8, h: 0.85, rot: Math.PI, color: pick(['#C99A68', '#8E9B8A', '#D6CDBE']) },
    { kind: 'armchair', x: r2(W * 0.16), z: r2(z0 + 2.75), w: 0.8, d: 0.8, h: 0.85, rot: Math.PI, color: pick(['#C99A68', '#8E9B8A', '#D6CDBE']) },
    { kind: 'storage', x: 0, z: r2(z1 - 0.26), w: 1.8, d: 0.45, h: 0.55, rot: Math.PI, color: '#F1EFEA' },
    { kind: 'shelf', x: r2(x0 + 0.2), z: r2(z0 + D * 0.62), w: 1.2, d: 0.35, h: 2.0, rot: Math.PI / 2, color: '#EDEAE4' },
    { kind: 'desk', x: r2(x1 - 0.35), z: r2(z1 - 1.0), w: 1.3, d: 0.65, h: 0.74, rot: -Math.PI / 2, color: '#E8E4DC' },
    { kind: 'chair', x: r2(x1 - 0.95), z: r2(z1 - 1.0), w: 0.5, d: 0.5, h: 0.8, rot: Math.PI / 2, color: '#D8C3A0' },
    { kind: 'plant', x: r2(x1 - 0.35), z: r2(z0 + 0.35), w: 0.5, d: 0.5, h: 1.4, rot: 0, color: '#6F8F5A' },
    { kind: 'lamp', x: r2(x0 + 0.35), z: r2(z0 + 0.35), w: 0.35, d: 0.35, h: 1.6, rot: 0, color: '#2B2D2C' },
  ],
}
room.width = W
room.depth = D

const scene = new THREE.Scene()
const model = buildRoom(room)
model.traverse((o) => {
  if (o.isMesh && o.material && o.material.map) {
    o.material = new THREE.MeshStandardMaterial({ color: room.floorColor, roughness: 0.85 })
  }
})
// Dollhouse cut: 3D viewers open looking from the front-right, so drop those two walls to a low
// curb and the furniture is visible straight away.
for (const name of ['right', 'back']) {
  const w = model.userData.walls[['front', 'right', 'back', 'left'].indexOf(name)]
  model.remove(w)
}
const curb = (w, d, x, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), new THREE.MeshStandardMaterial({ color: room.wallColor, roughness: 0.9 }))
  m.position.set(x, 0.06, z)
  model.add(m)
}
curb(0.08, D + 0.08, x1 + 0.04, 0)
curb(W + 0.16, 0.08, 0, z1 + 0.04)
scene.add(model)

new GLTFExporter().parse(
  scene,
  (glb) => {
    writeFileSync(out, Buffer.from(glb))
    console.log(`${out}: ${W} × ${D} m, ${H} m high, seed ${process.argv[3] || 'random'}, ${(glb.byteLength / 1024).toFixed(0)} KB`)
  },
  (e) => { console.error(e); process.exit(1) },
  { binary: true, onlyVisible: true }
)
