import { PointLight, SpotLight } from 'three'

export const SOFT_DAYLIGHT = {
  sun: '#fff1d9',
  sky: '#edf4ff',
  sunIntensity: 1.18,
  skyIntensity: .82,
  reflections: .22,
}

// Nominal warm household bulb. The luminous flux is apportioned between
// light filtered by the shade and light leaving the bottom of the fixture.
export function lampProfile(product) {
  if (product.kind !== 'floorlamp') return null
  const height = product.dims.h / 100
  const globe = product.variant === 'globe'
  const cone = product.variant === 'cone'
  return {
    height: Math.max(.15, height - (globe ? .17 : cone ? .22 : .28)),
    color: '#ffd1a1',
    ambientLumens: globe ? 730 : cone ? 245 : 540,
    downLumens: globe ? 170 : cone ? 655 : 360,
    angle: cone ? .63 : .94,
  }
}

export function attachLamp(group, profile) {
  const fill = new PointLight(profile.color, profile.ambientLumens / (4 * Math.PI), 8, 2)
  fill.name = 'Filtered warm light'
  fill.position.y = profile.height
  const spot = new SpotLight(profile.color, 0, 7, profile.angle, .65, 2)
  spot.name = 'Light below shade'
  spot.intensity = profile.downLumens / (2 * Math.PI * (1 - Math.cos(profile.angle)))
  spot.position.y = profile.height - .035
  spot.target.position.y = 0
  spot.castShadow = true
  spot.shadow.mapSize.set(512, 512)
  spot.shadow.camera.near = .07
  spot.shadow.normalBias = .025
  spot.shadow.bias = -.00015
  group.add(fill, spot, spot.target)
  return () => { spot.dispose(); fill.dispose() }
}
