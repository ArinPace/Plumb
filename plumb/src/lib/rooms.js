export function boxRoom(width = 5, depth = 4, height = 2.7) {
  return {
    width,
    depth,
    height,
    x0: -width / 2,
    x1: width / 2,
    z0: -depth / 2,
    z1: depth / 2,
    wallColor: '#E8E2D7',
    floorColor: '#B98E68',
    floorWood: true,
    wallItems: [],
    items: [],
    wallSystems: [],
    manual: true,
    provenance: 'measured',
  }
}
export function exampleRoom() {
  const r = boxRoom(5.4, 4.3)
  r.wallItems = [
    { kind: 'window', wall: 'front', u0: -1.85, u1: 1.85, v0: 0.66, v1: 2.35 },
    { kind: 'door', wall: 'right', u0: 0.87, u1: 1.78, v0: 0, v1: 2.15 },
  ]
  return { ...r, sample: true }
}
export const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
export const profile = () => window.dispatchEvent(new Event('plumb:account'))

const roomEstimates = { bedroom: [3.6, 3.8], office: [3.4, 3.2], living: [4.8, 4], dining: [4, 3.6], kitchen: [3.8, 3.4] }
export function estimatedRoom(kind) {
  return { ...boxRoom(...(roomEstimates[kind] || roomEstimates.living)), provenance: 'estimate', assumed: { height: true } }
}
export function planRoom(measure, provenance) {
  return { ...boxRoom(measure.width, measure.depth), provenance, assumed: { height: true } }
}
export function roomBasis(room) {
  if (room.sample) return 'Example room'
  return ({ listed:'Listed floor dimensions', 'image-estimate':'Plan image estimate', estimate:'Estimated dimensions', measured:'Entered measurements' })[room.provenance] || (room.manual ? 'Entered measurements' : 'Photo reconstruction')
}

export function floorPlanAttachment(kind, measure) {
  if (kind === 'unscaled') return { kind }
  if (!['listed', 'image-estimate'].includes(kind) ||
      ![measure?.width, measure?.depth].every(n => Number.isFinite(n) && n >= 1.5 && n <= 20)) return null
  return { kind, width: measure.width, depth: measure.depth }
}
export function floorPlanLabel(plan) {
  if (!plan) return ''
  if (plan.kind === 'unscaled') return 'Unscaled floor plan attached'
  const label = plan.kind === 'listed' ? 'Listed floor dimensions' : 'Plan image estimate'
  return label + ' · ' + plan.width.toFixed(2) + ' × ' + plan.depth.toFixed(2) + ' m'
}
export function roomFromFloorPlan(plan, roomType) {
  const room = plan?.width ? planRoom(plan, plan.kind) : estimatedRoom(roomType)
  return plan ? { ...room, floorPlan: plan } : room
}
