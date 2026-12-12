// Small color toolkit: hex/rgb/lab conversions, perceptual distance and plain-English names.

export function hexToRgb(hex) {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()
}

function srgbToLinear(c) {
  c /= 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function rgbToLab([r, g, b]) {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b)
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047
  let y = R * 0.2126 + G * 0.7152 + B * 0.0722
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  x = f(x); y = f(y); z = f(z)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

export function deltaE(hexA, hexB) {
  const a = rgbToLab(hexToRgb(hexA))
  const b = rgbToLab(hexToRgb(hexB))
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(srgbToLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function mix(hexA, hexB, t) {
  const a = hexToRgb(hexA), b = hexToRgb(hexB)
  return rgbToHex(a.map((v, i) => v + (b[i] - v) * t))
}

// Named colors people use when talking about rooms and furniture.
export const NAMED = [
  ['warm white', '#EEE8DC'], ['bright white', '#F4F4F2'], ['cool grey', '#B9BDC0'], ['greige', '#C9C0B2'],
  ['oat', '#D9CDB8'], ['sand', '#CDB998'], ['camel', '#B98A57'], ['cognac', '#8B4F2B'],
  ['rust', '#A4532F'], ['terracotta', '#B5643F'], ['blush', '#D8B4A6'], ['mustard', '#C9A043'],
  ['olive', '#6E7350'], ['sage', '#9AA88E'], ['forest green', '#2F4A3A'], ['teal', '#2F6266'],
  ['slate blue', '#5C7389'], ['navy', '#2D3A55'], ['charcoal', '#3E4042'], ['black', '#1E1E1E'],
  ['chocolate', '#5A3D2E'], ['light oak', '#D6BA8C'], ['mid oak', '#B08D60'], ['walnut', '#6B4A33'],
  ['dark wood', '#4A3326'], ['concrete', '#9C9A94'], ['terracotta tile', '#A65E46'],
]

export function nameColor(hex) {
  let best = NAMED[0], bestD = Infinity
  for (const entry of NAMED) {
    const d = deltaE(hex, entry[1])
    if (d < bestD) { bestD = d; best = entry }
  }
  return best[0]
}

// Colors offered in the brief, grouped the way people shop.
export const BRIEF_COLORS = [
  { name: 'Oat', hex: '#D9CDB8' }, { name: 'Ivory', hex: '#ECE7DC' }, { name: 'Sand', hex: '#CDB998' },
  { name: 'Sage', hex: '#9AA88E' }, { name: 'Olive', hex: '#6E7350' }, { name: 'Forest', hex: '#2F4A3A' },
  { name: 'Rust', hex: '#A4532F' }, { name: 'Cognac', hex: '#8B4F2B' }, { name: 'Mustard', hex: '#C9A043' },
  { name: 'Blush', hex: '#D8B4A6' }, { name: 'Slate blue', hex: '#5C7389' }, { name: 'Navy', hex: '#2D3A55' },
  { name: 'Charcoal', hex: '#3E4042' }, { name: 'Black', hex: '#232323' },
  { name: 'Light oak', hex: '#D6BA8C' }, { name: 'Walnut', hex: '#6B4A33' },
]
