import assert from 'node:assert/strict'
import { findPatch } from '../src/lib/surfaces.js'
const w=1024, h=768
const seg={w,h,labels:['wall','floor','chair'],data:new Uint8Array(w*h)}
const big={w,h,data:new Uint8ClampedArray(w*h*4).fill(115)}
const pose={ok:true,front:3,fov:68,camHeight:1.5,tilt:-9,yawOffset:4}
const find=kind=>findPatch([{seg,big}], [pose], kind)
assert.equal(find('floor'),null)
seg.data.fill(1, w*480)
for(const kind of ['floor','wall']){
  const patch=find(kind)
  assert.ok(patch)
  for(let i=-10;i<=10;i++)for(let j=-10;j<=10;j++){
    const [u,v]=patch.project(i*patch.size/20,j*patch.size/20)
    assert.equal(seg.labels[seg.data[Math.floor(v*h)*w+Math.floor(u*w)]],kind)
  }
}
seg.data.fill(2)
assert.equal(find('wall'),null)
assert.equal(find('floor'),null)
seg.data.fill(1)
big.data.fill(255)
assert.equal(find('floor'),null)
console.log('Surface selection, projection, missing classes and overexposure passed')

import { buildRoom, disposeRoom } from '../src/lib/roommodel.js'
const sample = {
  n: 2, size: .3, color: new Uint8ClampedArray(16).fill(150),
  rough: new Uint8ClampedArray(16).fill(175),
}
const model = buildRoom({
  x0: -2.3, x1: 2.3, z0: -3, z1: 3, height: 3, floorWood: true,
  wallItems: [], items: [], wallColor: '#dddddd', floorColor: '#765432'
}, {floor: {...sample, crosswise: true}, wall: sample})
const maps = new Set()
let boards = 0
model.traverse(o => {
  if (o.userData.floor) boards++
  if (o.material?.roughnessMap) {
    maps.add(o.material.map)
    maps.add(o.material.roughnessMap)
  }
})
assert.equal(boards,40)
assert.equal(maps.size,4)
let disposed=0
for(const texture of maps) texture.addEventListener('dispose',()=>disposed++)
disposeRoom(model)
assert.equal(disposed,4)
console.log('Scan-specific materials and disposal passed')

// Both photos are labelled floor. A large grid-patterned rug must not
// outrank a smaller, uninterrupted patch of the actual floor.
const rug = { ...big, data: new Uint8ClampedArray(w*h*4).fill(158) }
const plain = { ...big, data: new Uint8ClampedArray(w*h*4).fill(90) }
const floor = { ...seg, data: new Uint8Array(w*h).fill(1) }
const exposed = { ...seg, data: new Uint8Array(w*h).fill(2) }
for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
  const i=y*w+x
  if (x%38<4 || y%38<4) rug.data.fill(103,i*4,i*4+3)
  if (x>w*.32 && x<w*.68 && y>h*.72) exposed.data[i]=1
}
const winner = findPatch([{seg:floor,big:rug},{seg:exposed,big:plain}],[pose,pose],'floor')
assert.equal(winner?.index,1)
const reversed = findPatch([{seg:exposed,big:plain},{seg:floor,big:rug}],[pose,pose],'floor')
assert.equal(reversed?.index,0)
console.log('Rug rejection in both upload orders passed')

import { removeCornerEchoes } from '../src/lib/scan.js'
const edge = {kind:'glazing',wall:'front',u0:-3,u1:-2.5,v0:.2,v1:1.9}
const windowWall = {kind:'glazing',wall:'left',u0:-2,u1:2,v0:.3,v1:3,mullions:[-1,0,1]}
const filter = patch => removeCornerEchoes([{...edge,...patch}, windowWall],{x0:-3,x1:3,z0:-2,z1:2})
assert.equal(filter({}).length,1)
for(const patch of [{v1:3},{mullions:[-2.8]},{door:[-3,-2.5]},{u0:0,u1:.5}])assert.equal(filter(patch).length,2)
console.log('Corner glazing checks passed')
