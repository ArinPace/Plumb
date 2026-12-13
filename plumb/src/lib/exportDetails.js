// Binary attributes preserve curved silhouettes, materials and transforms.
import { Matrix4 } from 'three'

function encode(a) {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
  let text = ''
  for (let i=0; i<bytes.length; i+=12288) text += String.fromCharCode(...bytes.subarray(i,i+12288))
  return btoa(text)
}

function attribute(attr, size) {
  const array = new Float32Array(attr.count * size)
  for (let i=0; i<attr.count; i++) {
    array[i*size]=attr.getX(i)
    array[i*size+1]=attr.getY(i)
    if (size===3) array[i*size+2]=attr.getZ(i)
  }
  return encode(array)
}

function textureData(image) {
  if (!image?.width || !image?.height) return null
  const scale = Math.min(1, 1280 / Math.max(image.width,image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width*scale))
  canvas.height = Math.max(1, Math.round(image.height*scale))
  try {
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg',.94).split(',')[1]
  } catch { return null }
}

export function exportDetails(root,cx,cz,furniture = []) {
  const meshes = [], textures = {}, materialKeys = new Map()
  const transform = new Matrix4().makeTranslation(-cx,0,-cz)
  function transfer(group, wall, isProduct) {
    group.traverse(o => {
      if (!o.isMesh || o.userData.noPick) return
      const geometry = o.geometry, attr = geometry.attributes
      if (!attr.position || !attr.normal) return
      const sections = Array.isArray(o.material) ? geometry.groups : [
        { start:0, count:geometry.index?.count ?? attr.position.count, materialIndex:0 }
      ]
      const materials = [o.material].flat()
      const positions = attribute(attr.position,3), normal = attribute(attr.normal,3)
      for (const section of sections) {
        const material = materials[section.materialIndex]
        if (!material?.color || section.count<3 || section.count%3) continue
        if (!materialKeys.has(material)) materialKeys.set(material, isProduct ? 'product-'+materialKeys.size : material.name)
        const key = materialKeys.get(material)
        if (material.map && attr.uv && !(key in textures)) {
          const jpeg = textureData(material.map.image)
          if (jpeg) textures[key] = jpeg
        }
        const indices = new Uint32Array(section.count)
        for (let i=0; i<indices.length; i++) {
          const j = section.start + i
          indices[i] = geometry.index ? geometry.index.getX(j) : j
        }
        meshes.push({
          wall,key,r:material.roughness??.65,metal:material.metalness??0,c:material.color.toArray(),
          glow:material.emissive?.clone().multiplyScalar(material.emissiveIntensity).toArray() ?? [0,0,0],
          matrix:transform.clone().multiply(o.matrixWorld).toArray(),
          positions, normal, uv:textures[key] ? attribute(attr.uv,2) : '', faces:encode(indices),
          casts:o.castShadow,
        })
      }
    })
  }
  for (const group of root.userData.studyRoots || []) transfer(group,group.parent.userData.wall || 'free',false)
  if (root.userData.scanFurniture) transfer(root.userData.scanFurniture,'free',true)
  for (const group of furniture) transfer(group,'free',true)
  return {meshes,textures}
}
