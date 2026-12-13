// Find a square on a measured surface, not a rectangle in the source image.
// Only the selected patch is read at high resolution. No photos leave the browser.
import { camera } from './reconstruct.js'

function projector(a, aspect, floor, u, v) {
  const cam = camera({ fov: a.fov, tilt: a.tilt, h: a.camHeight }, aspect)
  const { tanX, tanY, cos, sin, h } = cam
  const dy = (1 - 2 * v) * tanY
  const yaw = (a.yawOffset || 0) * Math.PI / 180
  const C = Math.cos(yaw), S = Math.sin(yaw)
  const rx = (2 * u - 1) * tanX, ry = dy * cos + sin, rz = dy * sin - cos
  const depth = floor ? -h / ry : -a.front / (rz * C - rx * S)
  if (!(depth > 0 && depth < 12)) return null
  return (dx, dy) => {
    const dz = floor ? dy : 0
    const X = rx * depth + dx * C - dz * S
    const Y = ry * depth + (floor ? 0 : -dy)
    const Z = rz * depth + dx * S + dz * C
    const d = -Z * cos + Y * sin
    return [0.5 + X / (2 * d * tanX), 0.5 - (Y * cos - Z * sin) / (2 * d * tanY)]
  }
}

export function findPatch(raws, analyses, kind) {
  let best = null
  raws.forEach(({ seg, big }, index) => {
    const a = analyses[index]
    if (!a?.ok || !seg || !big) return
    const label = seg.labels.indexOf(kind)
    if (label < 0) return
    const inside = (u, v) => u > .012 && v > .012 && u < .988 && v < .988 &&
      seg.data[Math.floor(v * seg.h) * seg.w + Math.floor(u * seg.w)] === label
    for (let y = 2; y < 32; y++) for (let x = 2; x < 40; x++) {
      const u = x / 41, v = y / 33
      if (!inside(u, v)) continue
      const project = projector(a, big.w / big.h, kind === 'floor', u, v)
      if (!project) continue
      // Prefer exposed perimeter to the centre, where a rug may be labelled floor.
      const wallY = v
      const cam = camera({ fov:a.fov, tilt:a.tilt, h:a.camHeight }, big.w/big.h)
      const slope = (1-2*wallY)*cam.tanY
      const distance = -cam.h*(cam.cos-slope*cam.sin)/(slope*cam.cos+cam.sin)
      const inset = kind === 'floor' && a.front ? Math.max(0, a.front-distance) : 0
      sizes: for (const size of [1.2, .85, .6, .42, .29, .2]) {
        const [x0,y0] = project(-size/2,-size/2), [x1,y1] = project(size/2,size/2)
        const pixels = Math.min(Math.abs(x1-x0)*big.w, Math.abs(y1-y0)*big.h)
        const score = pixels * Math.sqrt(size) * (1 - .45 * Math.abs(u-.5))
        if (pixels < 16 || score <= (best?.score || 0)) break
        let lo = 255, hi = 0
        for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
          const [s,t] = project(i*size*.112, j*size*.112)
          if (!inside(s,t)) continue sizes
          const k = 4*(Math.floor(t*big.h)*big.w + Math.floor(s*big.w))
          const l = (big.data[k]+2*big.data[k+1]+big.data[k+2])/4
          lo = Math.min(lo,l); hi = Math.max(hi,l)
          if (lo < 10 || hi > 251 || hi-lo > (kind==='wall' ? 56 : 100)) continue sizes
        }
        // The segmenter treats outlets and brackets as wall. Penalize hard
        // edges on the full-resolution patch before choosing a paint sample.
        let quality = score
        {
          let edge = 0
          for (let j=-20; j<=20; j++) for (let i=-20; i<=20; i++) {
            const [s,t] = project(i*size/40, j*size/40)
            const k = 4*(Math.floor(t*big.h)*big.w+Math.floor(s*big.w))+1
            edge = Math.max(edge, Math.abs(big.data[k]-big.data[k+8]),
              Math.abs(big.data[k]-big.data[k+8*big.w]))
          }
          if (kind === 'wall') quality /= 1 + (edge/8)**2 + ((hi-lo)/24)**2
          else {
            if (edge > 38 || hi-lo > 60) continue sizes
            quality /= (1 + (edge/18)**2 + ((hi-lo)/38)**2) * (1 + (inset/.95)**2)
          }
        }
        if (quality <= (best?.score || 0)) continue
        best = { index, size, score: quality, project }
        break
      }
    }
  })
  return best
}

export function samplePatch({ index, size, project }, image, kind) {
  const n = 768, canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d', { willReadFrequently:true })
  const patch = ctx.createImageData(n,n)
  const average = [0,0,0]
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const [s,t] = project(((x+.5)/n-.5)*size, ((y+.5)/n-.5)*size)
    const u = s*image.w, v = t*image.h, fx = u%1, fy = v%1
    const k = 4*(Math.floor(v)*image.w+Math.floor(u)), stride = 4*image.w
    const o = 4*(y*n+x)
    for (let c=0; c<3; c++) {
      const row = i => image.data[i+c]*(1-fx)+image.data[i+c+4]*fx
      const value = row(k)*(1-fy)+row(k+stride)*fy
      average[c] += value/(n*n)
      patch.data[o+c] = value
    }
    patch.data[o+3] = 255
  }
  ctx.putImageData(patch,0,0)
  ctx.filter = 'blur(42px)'
  // Pad the blur so transparent canvas edges do not brighten tile seams.
  const padded = document.createElement('canvas')
  padded.width = padded.height = n+256
  const pad = padded.getContext('2d')
  pad.fillStyle = 'rgb(' + average.join(',') + ')'
  pad.fillRect(0,0,n+256,n+256)
  pad.drawImage(canvas,128,128)
  ctx.drawImage(padded,-128,-128)
  const blurred = ctx.getImageData(0,0,n,n).data
  const color = patch.data, rough = new Uint8ClampedArray(color.length)
  const floor = kind === 'floor'
  for (let i=0; i<color.length; i+=4) {
    let delta = 0
    for (let c=0; c<3; c++) {
      // Recenter low-frequency illumination and limit baked-in shadows.
      const limit = floor ? 15 : 4
      const d = Math.max(-limit, Math.min(limit, color[i+c]-blurred[i+c]))
      delta += d/3
      color[i+c] = average[c] + d*(floor ? 1.25 : .65)
    }
    rough[i]=rough[i+1]=rough[i+2]=(floor ? 138 : 217)-delta
    rough[i+3]=255
  }
  return { color, rough, n, size, index }
}
