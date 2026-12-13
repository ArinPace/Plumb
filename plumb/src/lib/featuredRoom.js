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

// Neutral microtexture, tinted by each detected object's own color.
let swatches
export function furnitureSwatches(study) {
  if (swatches) return swatches
  swatches = {}
  for (const key of ['weave','veneer','suede']) {
    const source = study[key]
    const tile = document.createElement('canvas')
    tile.width=source.width
    tile.height=source.height
    const ctx=tile.getContext('2d')
    ctx.drawImage(source,0,0)
    const image=ctx.getImageData(0,0,tile.width,tile.height)
    const p=image.data
    let mean=0
    for(let i=1;i<p.length;i+=4) mean+=p[i]
    mean/=p.length/4
    for(let i=0;i<p.length;i+=4) p[i]=p[i+1]=p[i+2]=Math.max(165,235+(p[i+1]-mean)*(key==='weave' ? .35 : .85))
    ctx.putImageData(image,0,0)
    swatches[key]=tile
  }
  return swatches
}
