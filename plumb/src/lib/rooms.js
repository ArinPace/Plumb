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
