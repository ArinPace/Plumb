import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export function disposeProductMesh(root) {
  const released = new Set()
  const dispose = resource => {
    if (resource && !released.has(resource)) {
      released.add(resource)
      resource.dispose()
    }
  }
  root.traverse(object => {
    if (!object.isMesh) return
    dispose(object.geometry)
    for (const material of [object.material].flat()) {
      for (const value of Object.values(material)) if (value?.isTexture) dispose(value)
      dispose(material)
    }
  })
}

export async function loadProductMesh(product) {
  const model = (await new GLTFLoader().loadAsync(product.modelUrl)).scene
  const box = new Box3().setFromObject(model)
  const size = box.getSize(new Vector3()), center = box.getCenter(new Vector3())
  if (Math.min(size.x,size.y,size.z)<.0001 || !Number.isFinite(size.length())) {
    disposeProductMesh(model)
    throw Error('Invalid product model bounds')
  }
  const {w,h,d}=product.dims
  model.scale.set(w/100/size.x,h/100/size.y,d/100/size.z)
  model.position.set(-center.x*model.scale.x,-box.min.y*model.scale.y,-center.z*model.scale.z)
  model.traverse(o=>{ if(o.isMesh) { o.castShadow=true; o.receiveShadow=true } })
  return model
}
