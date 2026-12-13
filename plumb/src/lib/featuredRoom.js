import room from './studyRoom.json'

export const featuredRoom = room
export const studyAsset = name => import.meta.env.BASE_URL + 'study/' + name

async function canvasFor(name) {
  const image = new Image()
  image.src = studyAsset(name)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d').drawImage(image, 0, 0)
  return canvas
}

let assetRequest
export function loadFeaturedAssets() {
  return assetRequest ||= Promise.all([
    Promise.all(['glass', 'leather', 'birch', 'suede', 'veneer', 'weave'].map(async name =>
      [name, await canvasFor(name + '.jpg')])),
    Promise.all(['floor', 'wall'].map(async name => {
      const maps = await Promise.all(['color', 'normal', 'rough'].map(async type => {
        const canvas = await canvasFor(name + '-' + type + '.png')
        return [type, canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data]
      }))
      return [name, { ...Object.fromEntries(maps), n: 768, size: name === 'floor' ? .85 : .6, crosswise: true }]
    })),
  ]).then(([study, surfaces]) => ({ study: Object.fromEntries(study), surfaces: Object.fromEntries(surfaces) }))
    .catch(error => { assetRequest = null; throw error })
}
