// Reads a room photo locally: dominant colors (k-means), wall and floor color, light level and warmth.
import { rgbToHex, nameColor, hexToRgb, luminance } from './color.js'

function kmeans(pixels, k, iters = 10) {
  // Seed with evenly spaced samples sorted by brightness so results are stable between runs.
  const sorted = [...pixels].sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]))
  let centers = Array.from({ length: k }, (_, i) => sorted[Math.floor(((i + 0.5) / k) * sorted.length)].slice())
  let assign = new Array(pixels.length).fill(0)
  for (let it = 0; it < iters; it++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    for (let p = 0; p < pixels.length; p++) {
      const px = pixels[p]
      let best = 0, bd = Infinity
      for (let c = 0; c < k; c++) {
        const cc = centers[c]
        const d = (px[0] - cc[0]) ** 2 + (px[1] - cc[1]) ** 2 + (px[2] - cc[2]) ** 2
        if (d < bd) { bd = d; best = c }
      }
      assign[p] = best
      const s = sums[best]
      s[0] += px[0]; s[1] += px[1]; s[2] += px[2]; s[3]++
    }
    centers = centers.map((c, i) => (sums[i][3] ? [sums[i][0] / sums[i][3], sums[i][1] / sums[i][3], sums[i][2] / sums[i][3]] : c))
  }
  const counts = centers.map(() => 0)
  assign.forEach((a) => counts[a]++)
  return centers.map((c, i) => ({ rgb: c, share: counts[i] / pixels.length }))
}

function dominant(pixels) {
  if (!pixels.length) return '#CCCCCC'
  const clusters = kmeans(pixels, 3, 8).sort((a, b) => b.share - a.share)
  return rgbToHex(clusters[0].rgb)
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('That file could not be read as an image.'))
    img.src = src
  })
}

export function analyzePhoto(img) {
  const W = 96
  const H = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * W))
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, W, H)
  const data = ctx.getImageData(0, 0, W, H).data

  const all = [], upper = [], lower = []
  let sumL = 0, sumR = 0, sumB = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const px = [data[i], data[i + 1], data[i + 2]]
      all.push(px)
      sumL += 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]
      sumR += px[0]
      sumB += px[2]
      const fy = y / H, fx = x / W
      // Walls: upper middle band, away from the edges where windows and ceilings usually sit.
      if (fy > 0.12 && fy < 0.5 && fx > 0.15 && fx < 0.85) upper.push(px)
      // Floor: bottom band.
      if (fy > 0.78) lower.push(px)
    }
  }
  const n = all.length
  const palette = kmeans(all, 5, 10)
    .sort((a, b) => b.share - a.share)
    .map((c) => ({ hex: rgbToHex(c.rgb), share: c.share }))

  const wall = dominant(upper)
  const floor = dominant(lower)
  const meanL = sumL / n / 255
  const warmBias = (sumR - sumB) / n
  const light = meanL > 0.62 ? 'bright' : meanL > 0.4 ? 'soft' : 'dim'
  const warmth = warmBias > 14 ? 'warm' : warmBias < -6 ? 'cool' : 'neutral'

  // A light color for the 3D scene: white nudged toward the photo's cast.
  const [ar, ag, ab] = [sumR / n, all.reduce((s, p) => s + p[1], 0) / n, sumB / n]
  const maxC = Math.max(ar, ag, ab) || 1
  const lightTint = rgbToHex([255 * (0.75 + 0.25 * (ar / maxC)), 255 * (0.75 + 0.25 * (ag / maxC)), 255 * (0.75 + 0.25 * (ab / maxC))])

  return {
    palette,
    wall,
    wallName: nameColor(wall),
    floor,
    floorName: nameColor(floor),
    light,
    warmth,
    lightLevel: meanL,
    lightTint,
    floorIsWood: isWoodish(floor),
  }
}

function isWoodish(hex) {
  const [r, g, b] = hexToRgb(hex)
  const l = luminance(hex)
  return r > g && g > b && r - b > 25 && l > 0.04 && l < 0.6
}

// Downscale a photo for storage and analysis, returning a JPEG data URL.
export function downscale(img, maxSide = 1600, quality = 0.86) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.round(img.naturalWidth * scale)
  const h = Math.round(img.naturalHeight * scale)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d').drawImage(img, 0, 0, w, h)
  return { src: c.toDataURL('image/jpeg', quality), w, h }
}
