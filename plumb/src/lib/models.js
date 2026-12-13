// Procedural, true-to-size furniture models. Units are meters; each model's origin is the
// center of its footprint on the floor, and its front faces +Z.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// ---------- materials ----------
const matCache = new Map()

function seeded(str) {
  let h = 1779033703 ^ str.length
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvasTexture(w, h, draw, repeat = 1) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat, repeat)
  tex.anisotropy = 4
  return tex
}

function shade(hex, amt) {
  const c = new THREE.Color(hex)
  const hsl = {}
  c.getHSL(hsl)
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amt)))
  return '#' + c.getHexString()
}

function cached(key, make) {
  if (!matCache.has(key)) matCache.set(key, make())
  return matCache.get(key)
}

export function fabric(hex) {
  return cached('fabric' + hex, () => {
    const map = canvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = hex
      ctx.fillRect(0, 0, w, h)
      const rnd = seeded(hex)
      for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)'
        ctx.fillRect(rnd() * w, rnd() * h, 1, 1)
      }
    }, 3)
    return new THREE.MeshStandardMaterial({ color: '#ffffff', map, roughness: 0.95, metalness: 0 })
  })
}

export function wood(hex) {
  return cached('wood' + hex, () => {
    const map = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = hex
      ctx.fillRect(0, 0, w, h)
      const rnd = seeded('w' + hex)
      for (let i = 0; i < 46; i++) {
        const y = rnd() * h
        ctx.strokeStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)'
        ctx.lineWidth = 0.6 + rnd() * 1.8
        ctx.beginPath()
        ctx.moveTo(0, y)
        for (let x = 0; x <= w; x += 16) ctx.lineTo(x, y + Math.sin(x / 40 + i) * 2.4)
        ctx.stroke()
      }
    })
    return new THREE.MeshStandardMaterial({ color: '#ffffff', map, roughness: 0.62, metalness: 0 })
  })
}

export function metal(hex) {
  return cached('metal' + hex, () => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.38, metalness: 0.75 }))
}
export function solid(hex, rough = 0.8) {
  return cached('solid' + hex + rough, () => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0 }))
}
function glow(hex) {
  return cached('glow' + hex, () =>
    new THREE.MeshStandardMaterial({ color: hex, emissive: '#FFE3B5', emissiveIntensity: 0.55, roughness: 0.9, side: THREE.DoubleSide })
  )
}
const mirrorGlass = () => cached('mirror', () => new THREE.MeshStandardMaterial({ color: '#CBD3D6', roughness: 0.12, metalness: 0.25 }))

function isMetalish(hex) {
  const l = new THREE.Color(hex).getHSL({}).l
  return hex === '#262626' || hex === '#8E9193' || hex === '#B08D57' || l < 0.17
}
const legMat = (hex) => (isMetalish(hex) ? metal(hex) : wood(hex))

// ---------- geometry helpers ----------
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  return m
}
function rbox(w, h, d, r, mat, x, y, z) {
  const rr = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001))
  return mesh(new RoundedBoxGeometry(w, h, d, 3, rr), mat, x, y, z)
}
function box(w, h, d, mat, x, y, z) {
  return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z)
}
function cyl(rt, rb, h, mat, x, y, z, seg = 24) {
  return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z)
}
function legs4(g, w, d, h, mat, inset = 0.05, rTop = 0.018, rBot = 0.012) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(cyl(rTop, rBot, h, mat, sx * (w / 2 - inset), h / 2, sz * (d / 2 - inset), 12))
}

// ---------- builders ----------
function seating(p, W, D, H, single) {
  const g = new THREE.Group()
  const f = fabric(p.color)
  const roll = p.variant === 'roll'
  const legH = 0.1
  const baseH = 0.2
  const armW = roll ? 0.2 : 0.15
  const armH = Math.min(H - 0.12, 0.62)
  const seatTop = legH + baseH + 0.13
  g.add(rbox(W, baseH, D, 0.03, f, 0, legH + baseH / 2, 0))
  for (const s of [-1, 1]) g.add(rbox(armW, armH - legH, D, roll ? 0.09 : 0.03, f, s * (W / 2 - armW / 2), legH + (armH - legH) / 2, 0))
  const backH = H - legH - baseH
  g.add(rbox(W - 0.02, backH, 0.18, 0.04, f, 0, legH + baseH + backH / 2, -D / 2 + 0.09))
  const iw = W - 2 * armW
  const n = single ? 1 : iw > 1.3 ? 3 : 2
  const cw = iw / n
  const seatD = D - 0.2
  const cushion = fabric(shade(p.color, 0.02))
  for (let i = 0; i < n; i++) {
    const x = -iw / 2 + cw * (i + 0.5)
    g.add(rbox(cw - 0.012, 0.14, seatD, 0.05, cushion, x, legH + baseH + 0.065, D / 2 - seatD / 2 - 0.01))
    const bh = Math.max(0.2, H - seatTop - 0.04)
    const back = rbox(cw - 0.012, bh, 0.15, 0.06, cushion, x, seatTop + bh / 2 - 0.02, -D / 2 + 0.26)
    back.rotation.x = -0.12
    g.add(back)
  }
  legs4(g, W, D, legH, legMat(p.wood), 0.07, 0.02, 0.014)
  return g
}

function coffeeTable(p, W, D, H) {
  const g = new THREE.Group()
  const top = isMetalish(p.color) && p.color !== '#262626' ? metal(p.color) : p.kind === 'coffee' && p.colorName === 'Travertine' ? solid(p.color, 0.7) : wood(p.color)
  if (p.variant === 'drum') {
    g.add(cyl(W / 2, W / 2, H, top, 0, H / 2, 0, 48))
  } else if (p.variant === 'round') {
    g.add(cyl(W / 2, W / 2, 0.03, top, 0, H - 0.015, 0, 48))
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2
      const leg = cyl(0.016, 0.011, H - 0.03, legMat(p.wood), Math.cos(a) * W * 0.32, (H - 0.03) / 2, Math.sin(a) * W * 0.32, 12)
      g.add(leg)
    }
  } else {
    g.add(rbox(W, 0.035, D, 0.008, top, 0, H - 0.0175, 0))
    if (p.colorName === 'Steel' || p.wood === '#262626') {
      for (const s of [-1, 1]) {
        g.add(box(0.025, H - 0.035, D - 0.06, metal(p.wood), s * (W / 2 - 0.05), (H - 0.035) / 2, 0))
      }
    } else {
      legs4(g, W, D, H - 0.035, legMat(p.wood), 0.06, 0.022, 0.014)
      g.add(box(W - 0.16, 0.02, D - 0.12, wood(p.wood), 0, 0.12, 0))
    }
  }
  return g
}

function rugTexture(p, W, D) {
  const key = 'rug' + p.color + p.variant + W + D
  return cached(key, () => {
    const pxW = 512
    const pxH = Math.max(64, Math.round((D / W) * 512))
    const map = canvasTexture(pxW, pxH, (ctx, w, h) => {
      const base = p.color
      ctx.fillStyle = base
      ctx.fillRect(0, 0, w, h)
      const dark = shade(base, -0.12), light = shade(base, 0.12)
      if (p.variant === 'border') {
        ctx.strokeStyle = light
        ctx.lineWidth = w * 0.03
        ctx.strokeRect(w * 0.06, h * 0.06 * (w / h), w * 0.88, h - 2 * h * 0.06 * (w / h))
        ctx.strokeStyle = dark
        ctx.lineWidth = w * 0.008
        ctx.strokeRect(w * 0.11, h * 0.11 * (w / h), w * 0.78, h - 2 * h * 0.11 * (w / h))
      } else if (p.variant === 'stripe') {
        for (let x = 0; x < w; x += w / 14) {
          ctx.fillStyle = dark
          ctx.fillRect(x, 0, w / 60, h)
        }
      } else if (p.variant === 'grid') {
        ctx.strokeStyle = dark
        ctx.lineWidth = 2
        const step = w / 8
        for (let x = step; x < w; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke() }
        for (let y = step; y < h; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke() }
      }
      const rnd = seeded(key)
      for (let i = 0; i < 9000; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)'
        ctx.fillRect(rnd() * w, rnd() * h, 1.5, 1.5)
      }
    })
    map.repeat.set(1, 1)
    return new THREE.MeshStandardMaterial({ color: '#ffffff', map, roughness: 1 })
  })
}

function rug(p, W, D) {
  const g = new THREE.Group()
  const m = mesh(new THREE.BoxGeometry(W, 0.012, D), rugTexture(p, W, D), 0, 0.006, 0)
  m.castShadow = false
  g.add(m)
  return g
}

function floorLamp(p, W, D, H) {
  const g = new THREE.Group()
  const m = legMat(p.wood)
  g.add(cyl(0.15, 0.16, 0.025, m, 0, 0.0125, 0, 32))
  const shadeH = p.variant === 'globe' ? 0.34 : p.variant === 'cone' ? 0.24 : 0.3
  const poleH = H - shadeH + 0.04
  g.add(cyl(0.011, 0.011, poleH, m, 0, poleH / 2, 0, 12))
  const s = glow(p.color)
  if (p.variant === 'globe') {
    g.add(mesh(new THREE.SphereGeometry(0.17, 32, 20), s, 0, H - 0.17, 0))
  } else if (p.variant === 'cone') {
    g.add(cyl(0.07, 0.17, shadeH, s, 0, H - shadeH / 2, 0, 32))
  } else {
    g.add(cyl(0.19, 0.19, shadeH, s, 0, H - shadeH / 2, 0, 40))
  }
  g.children.at(-1).castShadow = false
  return g
}

function bookcase(p, W, D, H) {
  const g = new THREE.Group()
  const rnd = seeded(p.id)
  const t = 0.022
  const shelfMat = isMetalish(p.color) ? solid(p.color, 0.6) : wood(p.color)
  const levels = 5
  if (p.variant === 'frame') {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.02, H, 0.02, metal(p.wood), sx * (W / 2 - 0.01), H / 2, sz * (D / 2 - 0.01)))
  } else {
    for (const s of [-1, 1]) g.add(box(t, H, D, shelfMat, s * (W / 2 - t / 2), H / 2, 0))
    g.add(box(W, H, 0.01, shelfMat, 0, H / 2, -D / 2 + 0.005))
  }
  for (let i = 0; i <= levels; i++) {
    const y = 0.04 + (i / levels) * (H - 0.06)
    g.add(box(W - (p.variant === 'frame' ? 0 : 2 * t), t, D, shelfMat, 0, y, 0))
  }
  const bookColors = ['#7C3B2A', '#2F4A3A', '#C9A043', '#2D3A55', '#D9CDB8', '#8B8579', '#A4532F', '#3E4042', '#E8E1D2']
  for (let i = 0; i < levels; i++) {
    const y0 = 0.04 + (i / levels) * (H - 0.06) + t / 2
    const gap = (H - 0.06) / levels - t
    let x = -W / 2 + 0.03 + rnd() * 0.06
    const end = W / 2 - 0.04 - (rnd() > 0.5 ? W * 0.35 : 0)
    while (x < end) {
      const bw = 0.018 + rnd() * 0.025
      const bh = Math.min(gap - 0.02, 0.17 + rnd() * 0.09)
      if (x + bw > end) break
      g.add(box(bw, bh, D * 0.7, solid(bookColors[Math.floor(rnd() * bookColors.length)], 0.85), x + bw / 2, y0 + bh / 2, 0.01))
      x += bw + 0.002
    }
  }
  return g
}

function planter(p, W, D, H) {
  const g = new THREE.Group()
  const rnd = seeded(p.id)
  const potH = Math.min(0.36, H * 0.3)
  const potR = W / 2
  g.add(cyl(potR, potR * 0.78, potH, solid(p.color, 0.85), 0, potH / 2, 0, 32))
  g.add(cyl(potR * 0.94, potR * 0.94, 0.01, solid('#3B2E25', 1), 0, potH - 0.02, 0, 24))
  const leaf = solid('#4F6A43', 0.8)
  const leafLight = solid('#6E8A57', 0.8)
  if (p.variant === 'snake') {
    for (let i = 0; i < 11; i++) {
      const h = (H - potH) * (0.6 + rnd() * 0.4)
      const blade = mesh(new THREE.BoxGeometry(0.05, h, 0.008), rnd() > 0.5 ? leaf : leafLight, (rnd() - 0.5) * potR, potH + h / 2, (rnd() - 0.5) * potR)
      blade.rotation.set((rnd() - 0.5) * 0.25, rnd() * Math.PI, (rnd() - 0.5) * 0.25)
      g.add(blade)
    }
    return g
  }
  const trunk = solid('#5B4636', 0.9)
  g.add(cyl(0.012, 0.018, H - potH - 0.1, trunk, 0, potH + (H - potH - 0.1) / 2, 0, 8))
  const isOlive = p.variant === 'olive'
  const count = isOlive ? 70 : 22
  for (let i = 0; i < count; i++) {
    const y = potH + (H - potH) * (isOlive ? 0.45 + rnd() * 0.55 : 0.25 + rnd() * 0.75)
    const spread = isOlive ? W * 0.55 : W * 0.6 * (1 - (y - potH) / (H - potH) * 0.3)
    const a = rnd() * Math.PI * 2
    const r = rnd() * spread
    const size = isOlive ? 0.03 + rnd() * 0.03 : 0.07 + rnd() * 0.05
    const geo = new THREE.SphereGeometry(size, 10, 8)
    const l = mesh(geo, rnd() > 0.4 ? leaf : leafLight, Math.cos(a) * r, Math.min(H - size, y), Math.sin(a) * r)
    l.scale.set(isOlive ? 1.6 : 1.2, isOlive ? 0.5 : 1.4, isOlive ? 0.8 : 0.35)
    l.rotation.set(rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI)
    g.add(l)
  }
  return g
}

function cabinet(p, W, D, H, opts = {}) {
  const g = new THREE.Group()
  const legH = 0.1
  const bodyH = H - legH
  const bodyMat = isMetalish(p.color) && p.color !== '#EDEBE6' ? solid(p.color, 0.45) : p.color === '#EDEBE6' ? solid(p.color, 0.5) : wood(p.color)
  g.add(rbox(W, bodyH, D, 0.01, bodyMat, 0, legH + bodyH / 2, 0))
  const seam = solid(shade(p.color, -0.2), 0.9)
  const knob = metal(p.color === '#262626' ? '#B08D57' : '#8E9193')
  const front = D / 2 + 0.002
  if (opts.drawers) {
    const { cols, rows } = opts.drawers
    for (let c = 1; c < cols; c++) g.add(box(0.004, bodyH - 0.04, 0.004, seam, -W / 2 + (W / cols) * c, legH + bodyH / 2, front))
    for (let r = 1; r < rows; r++) g.add(box(W - 0.04, 0.004, 0.004, seam, 0, legH + (bodyH / rows) * r, front))
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < rows; r++)
        g.add(cyl(0.012, 0.012, 0.02, knob, -W / 2 + (W / cols) * (c + 0.5), legH + (bodyH / rows) * (r + 0.5), front + 0.01, 12).rotateX(Math.PI / 2))
  } else if (p.variant === 'slats') {
    const n = Math.round(W / 0.035)
    for (let i = 0; i < n; i++) g.add(box(0.018, bodyH - 0.06, 0.012, bodyMat, -W / 2 + 0.02 + (i + 0.5) * ((W - 0.04) / n), legH + bodyH / 2, front + 0.004))
  } else {
    const doors = W > 1.4 ? 3 : 2
    for (let c = 1; c < doors; c++) g.add(box(0.004, bodyH - 0.04, 0.004, seam, -W / 2 + (W / doors) * c, legH + bodyH / 2, front))
    for (let c = 0; c < doors; c++) g.add(box(0.008, 0.08, 0.012, knob, -W / 2 + (W / doors) * (c + 0.5) + 0.06, legH + bodyH * 0.6, front + 0.006))
  }
  legs4(g, W, D, legH, legMat(p.wood), 0.05, 0.016, 0.011)
  return g
}

function bed(p, W, D, H) {
  const g = new THREE.Group()
  const upholstered = p.variant === 'upholstered'
  const frameMat = upholstered ? fabric(p.color) : isMetalish(p.color) ? metal(p.color) : wood(p.color)
  const baseH = Math.min(0.3, H * 0.52)
  g.add(rbox(W, baseH - 0.06, D, upholstered ? 0.04 : 0.01, frameMat, 0, 0.06 + (baseH - 0.06) / 2, 0))
  legs4(g, W, D, 0.06, legMat(p.wood), 0.08, 0.02, 0.02)
  const mattressH = Math.min(0.22, H * 0.25)
  g.add(rbox(W - 0.06, mattressH, D - 0.1, 0.05, solid('#F1EFEA', 0.95), 0, baseH + mattressH / 2, 0.03))
  const duvetColor = upholstered ? '#ECE7DC' : '#D9D3C7'
  g.add(rbox(W + 0.02, 0.07, D * 0.66, 0.035, fabric(duvetColor), 0, baseH + mattressH + 0.01, D / 2 - (D * 0.66) / 2 + 0.02))
  const throwMat = fabric(shade(p.wood || '#A38769', .12))
  g.add(rbox(W - .025, .025, D * .18, .012, throwMat, 0, baseH + mattressH + .06, D * .32))
  for (const s of W < 1.21 ? [0] : [-1, 1]) {
    const pillow = rbox(W * (s ? .4 : .65), 0.13, 0.36, 0.06, fabric('#F4F1EA'), s * W * 0.23, baseH + mattressH + 0.07, -D / 2 + 0.3)
    pillow.rotation.x = -0.25
    g.add(pillow)
  }
  const hbH = H
  if (upholstered) {
    const n = 7
    for (let i = 0; i < n; i++) g.add(rbox(W / n - 0.004, hbH - 0.05, 0.1, 0.04, frameMat, -W / 2 + (W / n) * (i + 0.5), 0.05 + (hbH - 0.05) / 2, -D / 2 - 0.02))
  } else {
    g.add(rbox(W, hbH - 0.06, 0.04, 0.01, frameMat, 0, 0.06 + (hbH - 0.06) / 2, -D / 2 - 0.02))
  }
  return g
}

function mirror(p, W, D, H) {
  const g = new THREE.Group()
  const inner = new THREE.Group()
  const frameMat = isMetalish(p.color) ? metal(p.color) : wood(p.color)
  const fw = 0.035
  const shape = (w, h, arch) => {
    const s = new THREE.Shape()
    if (arch) {
      const r = w / 2
      s.moveTo(-r, 0)
      s.lineTo(r, 0)
      s.lineTo(r, h - r)
      s.absarc(0, h - r, r, 0, Math.PI, false)
      s.lineTo(-r, 0)
    } else {
      s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.lineTo(-w / 2, 0)
    }
    return s
  }
  const arch = p.variant === 'arch'
  const outer = shape(W, H, arch)
  const hole = shape(W - 2 * fw, H - 2 * fw, arch)
  const holePath = new THREE.Path(hole.getPoints(48).map((pt) => new THREE.Vector2(pt.x, pt.y + fw)))
  outer.holes.push(holePath)
  const frame = mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.03, bevelEnabled: false, curveSegments: 32 }), frameMat)
  inner.add(frame)
  const glass = mesh(new THREE.ShapeGeometry(shape(W - 2 * fw, H - 2 * fw, arch), 32), mirrorGlass(), 0, fw, 0.022)
  inner.add(glass)
  inner.position.z = -0.015
  inner.rotation.x = -0.1 // leans back against the wall
  g.add(inner)
  return g
}

function desk(p, W, D, H) {
  const g = new THREE.Group()
  const top = p.color === '#EDEBE6' ? solid(p.color, 0.5) : isMetalish(p.color) ? solid(p.color, 0.5) : wood(p.color)
  g.add(rbox(W, 0.03, D, 0.006, top, 0, H - 0.015, 0))
  if (p.wood === '#262626' && p.store === 'cb2') {
    for (const s of [-1, 1]) {
      g.add(box(0.03, H - 0.03, 0.03, metal(p.wood), s * (W / 2 - 0.08), (H - 0.03) / 2, 0))
      g.add(box(0.03, 0.03, D - 0.08, metal(p.wood), s * (W / 2 - 0.08), 0.015, 0))
      g.add(box(0.03, 0.03, D - 0.08, metal(p.wood), s * (W / 2 - 0.08), H - 0.045, 0))
    }
  } else {
    legs4(g, W, D, H - 0.03, legMat(p.wood), 0.05, 0.02, 0.014)
  }
  if (p.variant === 'drawer' || /drawer|vanity/i.test(p.name)) {
    const pairs = /vanity|4.drawers|four drawers/i.test(p.name) ? [-1,1] : [1]
    for (const side of pairs) {
      const width = W * (pairs.length === 2 ? .21 : .32)
      const x = side * (W / 2 - width / 2 - .03)
      const rows = pairs.length === 2 ? 2 : 1
      for (let i=0; i<rows; i++) {
        const y=H-.085-i*.096
        g.add(rbox(width,.091,D-.065,.006,top,x,y,0))
        g.add(box(.055,.009,.012,metal('#AC8C59'),x,y,D/2-.028))
      }
    }
  }
  return g
}

function chair(p, W, D, H) {
  const g = new THREE.Group()
  const seatY = 0.45
  const legM = legMat(p.wood)
  if (p.variant === 'upholstered' || /upholster|suede|boucl|velvet|fabric/i.test(p.name)) {
    g.add(rbox(W, 0.08, D - 0.04, 0.03, fabric(p.color), 0, seatY, 0.02))
    const back = rbox(W - 0.02, H - seatY - 0.04, 0.07, 0.03, fabric(p.color), 0, seatY + (H - seatY) / 2, -D / 2 + 0.05)
    back.rotation.x = -0.1
    g.add(back)
  } else {
    const m = isMetalish(p.color) && p.color !== '#EDEBE6' ? metal(p.color) : p.color === '#EDEBE6' ? solid(p.color, 0.5) : wood(p.color)
    g.add(rbox(W, 0.035, D - 0.04, 0.01, m, 0, seatY, 0.02))
    for (const s of [-1, 1]) g.add(box(0.025, H - seatY, 0.025, m, s * (W / 2 - 0.03), seatY + (H - seatY) / 2, -D / 2 + 0.04))
    g.add(rbox(W - 0.02, 0.09, 0.02, 0.006, m, 0, H - 0.08, -D / 2 + 0.04))
  }
  legs4(g, W, D, seatY - 0.03, legM, 0.04, 0.015, 0.011)
  return g
}

function diningTable(p, W, D, H) {
  const g = new THREE.Group()
  const top = isMetalish(p.color) ? solid(p.color, 0.5) : wood(p.color)
  if (p.variant === 'pedestal') {
    g.add(cyl(W / 2, W / 2, 0.035, top, 0, H - 0.0175, 0, 56))
    g.add(cyl(0.1, 0.16, H - 0.06, top, 0, (H - 0.06) / 2 + 0.025, 0, 32))
    g.add(cyl(0.32, 0.34, 0.025, top, 0, 0.0125, 0, 40))
  } else {
    g.add(rbox(W, 0.04, D, 0.008, top, 0, H - 0.02, 0))
    legs4(g, W, D, H - 0.04, legMat(p.wood), 0.08, 0.03, 0.022)
  }
  return g
}

function pouf(p, W, D, H) {
  const g = new THREE.Group()
  const m = mesh(new THREE.SphereGeometry(0.5, 32, 20), fabric(p.color), 0, H / 2, 0)
  m.scale.set(W, H * 1.05, D)
  g.add(m)
  return g
}

function sideTable(p, W, D, H) {
  const g = new THREE.Group()
  const m = p.colorName === 'Sage' ? solid(p.color, 0.6) : isMetalish(p.color) ? metal(p.color) : wood(p.color)
  if (p.variant === 'drum') {
    g.add(cyl(W / 2, W / 2 * 0.9, H, m, 0, H / 2, 0, 40))
  } else {
    g.add(cyl(W / 2, W / 2, 0.025, m, 0, H - 0.0125, 0, 40))
    g.add(cyl(0.02, 0.02, H - 0.025, legMat(p.wood), 0, (H - 0.025) / 2, 0, 12))
    g.add(cyl(W * 0.32, W * 0.34, 0.02, legMat(p.wood), 0, 0.01, 0, 32))
  }
  return g
}

function utilityFrame(p, W, D, H) {
  const g = new THREE.Group()
  const rails = metal(p.color), timber = wood(p.wood)
  if (p.kind === 'coat') {
    g.add(cyl(W*.43, W*.48, .045, timber, 0, .022, 0))
    g.add(cyl(.022, .032, H-.035, timber, 0, H/2, 0))
    for (let i=0; i<5; i++) {
      const angle=i*2*Math.PI/5, length=Math.min(W,D)*.38
      const hook = cyl(.012,.016,length,rails,Math.cos(angle)*length*.35,H*(.68+i*.052),Math.sin(angle)*length*.35)
      hook.rotation.z=Math.PI*.32
      hook.rotation.order='YXZ'
      hook.rotation.y=-angle
      g.add(hook)
    }
  } else if (p.kind === 'rack') {
    for (const side of [-1,1]) {
      g.add(box(.028,H,.028,rails,side*(W/2-.022),H/2,0))
      g.add(box(.06,.045,D,rails,side*(W/2-.03),.024,0))
    }
    g.add(box(W,.028,.028,rails,0,H-.02,0))
    g.add(box(W-.04,.032,D*.85,timber,0,.12,0))
  } else {
    const cart = p.kind === 'cart'
    const lift = cart ? .08 : .015
    legs4(g, W,D,H-lift,rails,.025,.013,.013)
    for (let i=0; i<(cart?3:2); i++) {
      const y = lift + (H-lift-.035) * i / (cart?2:1)
      if (cart) {
        g.add(rbox(W,.03,D,.012,timber,0,y,0))
        for (const side of [-1,1]) g.add(box(W,.045,.014,rails,0,y+.025,side*(D/2-.009)))
      } else for (let j=0;j<5;j++) g.add(box(W,.022,D*.12,timber,0,y,(j-2)*D*.19))
    }
    if (cart) for(const x of [-1,1]) for(const z of [-1,1]) {
      const wheel=cyl(.035,.035,.02,metal('#48483F'),x*(W/2-.03),.037,z*(D/2-.03))
      wheel.rotation.z=Math.PI/2
      g.add(wheel)
    }
  }
  return g
}
function pedestalSeat(p,W,D,H) {
  const g=new THREE.Group(), seat=fabric(p.color), base=metal(p.wood)
  const office=p.kind==='officechair', seatY=office ? H*.42 : H*.86
  g.add(rbox(W*.92,.075,D*(office?.84:.94),.035,seat,0,seatY,0))
  if (office) {
    const back=rbox(W*.76,H*.48,.07,.032,seat,0,H*.76,-D*.36)
    back.rotation.x=-.09
    g.add(back)
    for(const side of [-1,1]) {
      g.add(box(.025,H*.13,.028,base,side*W*.44,seatY+H*.065,0))
      g.add(rbox(.045,.035,D*.38,.015,seat,side*W*.44,seatY+H*.13,0))
    }
    g.add(cyl(.026,.043,seatY,base,0,seatY/2,0))
    for(let i=0;i<5;i++){
      const a=i*2*Math.PI/5, len=Math.min(W,D)*.46
      const spoke=box(.032,.035,len,base,Math.sin(a)*len/2,.07,Math.cos(a)*len/2)
      spoke.rotation.y=a
      g.add(spoke,cyl(.033,.033,.045,base,Math.sin(a)*len,.025,Math.cos(a)*len))
    }
  } else {
    legs4(g,W,D,seatY,base,.055,.024,.017)
    for(const x of [-1,1]) g.add(box(.022,.025,D-.09,base,x*(W/2-.055),seatY*.38,0))
  }
  return g
}
function screen(p,W,D,H) {
  const g=new THREE.Group(), frame=wood(p.wood), panel=fabric(p.color)
  for(let i=0;i<3;i++){
    const leaf=new THREE.Group(), w=W/3
    leaf.add(box(w-.025,H-.07,.025,panel,0,H/2,0))
    for(const x of [-1,1]) leaf.add(box(.018,H,.038,frame,x*(w/2-.008),H/2,0))
    leaf.position.x=(i-1)*w*.95
    leaf.rotation.y=(i%2 ? -1:1)*Math.atan2(D*.65,w)
    g.add(leaf)
  }
  return g
}
function basket(p,W,D,H) {
  const g=new THREE.Group(), bag=fabric(p.color), rim=wood(p.wood)
  g.add(rbox(W,H*.93,D,.035,bag,0,H*.47,0))
  g.add(rbox(W*.94,.025,D*.94,.01,rim,0,H*.95,0))
  g.add(rbox(W*.83,.015,D*.82,.008,solid('#61574A'),0,H*.967,0))
  return g
}

export function buildModel(p) {
  const W = p.dims.w / 100, D = p.dims.d / 100, H = p.dims.h / 100
  let g
  switch (p.kind) {
    case 'sleeper': case 'loveseat': case 'sofa': g = seating(p, W, D, H, false); break
    case 'recliner': case 'chaise': case 'armchair': g = seating(p, W, D, H, true); break
    case 'coffee': g = coffeeTable(p, W, D, H); break
    case 'side': g = sideTable(p, W, D, H); break
    case 'rug': g = rug(p, W, D); break
    case 'floorlamp': g = floorLamp(p, W, D, H); break
    case 'display': case 'shelf': g = bookcase(p, W, D, H); break
    case 'plant': g = planter(p, W, D, H); break
    case 'wardrobe': case 'shoe': case 'cabinet': case 'buffet': case 'media': g = cabinet(p, W, D, H); break
    case 'drawers': case 'nightstand': g = cabinet(p, W, D, H, { drawers: { cols: 1, rows: 2 } }); break
    case 'dresser': g = cabinet(p, W, D, H, { drawers: { cols: 2, rows: 3 } }); break
    case 'bed': g = bed(p, W, D, H); break
    case 'mirror': g = mirror(p, W, D, H); break
    case 'standing': case 'gaming': case 'vanity': case 'desk': g = desk(p, W, D, H); break
    case 'folding': case 'chair': g = chair(p, W, D, H); break
    case 'bench': case 'stool': case 'bartable': case 'dtable': g = diningTable(p, W, D, H); break
    case 'pouf': g = pouf(p, W, D, H); break
    case 'officechair': case 'barstool': g = pedestalSeat(p,W,D,H); break
    case 'rack': case 'coat': case 'shoerack': case 'cart': g = utilityFrame(p,W,D,H); break
    case 'divider': g = screen(p,W,D,H); break
    case 'hamper': g = basket(p,W,D,H); break
    case 'daybed':
      g = bed(p,D,W,H)
      g.rotation.y = Math.PI / 2
      break
    case 'island':
      g = cabinet(p,W*.94,D*.88,H*.96)
      g.add(rbox(W,H*.045,D,.012,wood(p.wood),0,H*.978,0))
      break
    default: g = new THREE.Group(); g.add(box(W, H, D, solid(p.color), 0, H / 2, 0))
  }
  g.userData.footprint = { w: W, d: D, h: H }
  return g
}

// Geometries are per model; materials are shared and cached, so only geometry is disposed.
export function disposeModel(obj) {
  obj.userData.releaseProductMesh?.()
  obj.userData.releaseLamp?.()
  obj.traverse((o) => { if (o.geometry) o.geometry.dispose() })
}
