// Binary attribute arrays preserve curved silhouettes and UVs between WebGL and Cycles.
import * as T from 'three'
function encode(a){
  const bytes=new Uint8Array(a.buffer,a.byteOffset,a.byteLength)
  let text=''
  for(let i=0;i<bytes.length;i+=12288)text+=String.fromCharCode(...bytes.subarray(i,i+12288))
  return btoa(text)
}
export function exportDetails(root,cx,cz){
  const meshes=[], textures={}
  for(const group of root.userData.studyRoots||[]){
    const wall=group.parent.userData.wall||'free'
    group.traverse(o=>{
      if(!o.isMesh)return
      const m=o.material,geo=o.geometry,attr=geo.attributes
      if(m.map&&!textures[m.name])textures[m.name]=m.map.image.toDataURL('image/jpeg',.96).split(',')[1]
      const mat=new T.Matrix4().makeTranslation(-cx,0,-cz).multiply(o.matrixWorld)
      meshes.push({wall,key:m.name,r:m.roughness,metal:m.metalness,c:m.color.toArray(),
        matrix:mat.toArray(),positions:encode(attr.position.array),
        uv:m.map?encode(attr.uv.array):'',normal:encode(attr.normal.array),
        faces:geo.index?encode(new Uint32Array(geo.index.array)):''})
    })
  }
  return {meshes,textures}
}
