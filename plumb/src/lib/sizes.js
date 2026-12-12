// Size constraints are applied to one retailer SKU in every shopping path.
// A frame's outside dimensions cannot establish which mattress it accepts.
export const BED_SIZES = ['Twin', 'Twin XL', 'Full', 'Queen', 'King', 'California King']
const bedWords =
  /\b(?:twin[\s-]*(?:xl|extra[\s-]*long)|(?:california|cal)[\s-]*king|twin|full|queen|king)\b/gi
export function bedSize(text) {
  const names = (String(text || '').match(bedWords) || []).map((word) => {
    if (/^cal/i.test(word)) return 'California King'
    if (/^twin.+/i.test(word)) return 'Twin XL'
    return BED_SIZES.find((s) => s.toLowerCase() === word.toLowerCase())
  })
  return names.length && names.every((v) => v === names[0]) ? names[0] : null
}

const widths = {
  desk: [100, 140],
  standing: [100, 140],
  gaming: [100, 140],
  vanity: [80, 110],
  sofa: [180, 220],
  loveseat: [140, 180],
  sleeper: [180, 220],
  dtable: [120, 180],
  bartable: [90, 140],
  coffee: [75, 110],
  island: [90, 140],
  wardrobe: [80, 140],
  shelf: [60, 100],
  cabinet: [60, 100],
  bench: [90, 130],
  dresser: [80, 120],
  buffet: [100, 150],
  media: [120, 180],
}
export function sizeOptions(kind) {
  if (kind === 'bed') return BED_SIZES.map((id) => ({ id, label: id }))
  const cuts = kind === 'rug' ? [180, 250] : widths[kind]
  if (!cuts) return []
  const [a, b] = cuts
  return [
    { id: 'small', label: 'Up to ' + a + ' cm' },
    { id: 'medium', label: 'Over ' + a + ' to ' + b + ' cm' },
    { id: 'large', label: 'Over ' + b + ' cm' },
  ]
}
export function fitsSize(product, size) {
  if (!size || size === 'any') return true
  if (product.kind === 'bed') return bedSize(product.name) === size
  const cuts = product.kind === 'rug' ? [180, 250] : widths[product.kind]
  const cm = product.kind === 'rug' ? Math.max(product.dims?.w, product.dims?.d) : product.dims?.w
  if (!cuts || !Number.isFinite(cm) || cm <= 0) return false
  return size === (cm <= cuts[0] ? 'small' : cm <= cuts[1] ? 'medium' : 'large')
}
export function constraintsValid(brief) {
  const validMap = (map, validate) =>
    map === undefined ||
    (map &&
      typeof map === 'object' &&
      !Array.isArray(map) &&
      Object.entries(map).every(([kind, value]) => brief.kinds.includes(kind) && validate(kind, value)))
  return (
    validMap(brief.sizes, (k, v) => v === 'any' || sizeOptions(k).some((o) => o.id === v)) &&
    validMap(brief.quantities, (_, v) => Number.isInteger(v) && v >= 1 && v <= 12)
  )
}
