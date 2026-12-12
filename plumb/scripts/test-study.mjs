import assert from 'node:assert/strict'
import {buildRoom,disposeRoom} from '../src/lib/roommodel.js'
import {exportDetails} from '../src/lib/exportDetails.js'
const room={x0:-3.05,x1:3.05,z0:-2.285,z1:2.285,height:3.065,items:[],wallSystems:[],wallItems:[],floorColor:'#a88972',wallColor:'#fafafa'}
const sample={n:2,size:.5,color:new Uint8ClampedArray(16),rough:new Uint8ClampedArray(16)}
for(const emptyStudy of [true,false]){
  const g=buildRoom({...room,emptyStudy},{wall:sample,floor:sample},{})
  g.updateMatrixWorld()
  const {meshes}=exportDetails(g,0,0)
  assert.equal(meshes.some(o=>o.key==='glass'),true)
  assert.equal(meshes.some(o=>o.key==='leather'),!emptyStudy)
  assert.equal(meshes.some(o=>o.key==='screen'&&o.wall==='back'),!emptyStudy)
  assert.equal(meshes.some(o=>o.key==='suede'&&o.wall==='free'),!emptyStudy)
  assert.ok(JSON.stringify(meshes).length<31000000)
  g.traverse(o=>{
    if(!o.isMesh)return
    for(const name of ['position','normal','uv']){
      const a=o.geometry.attributes[name]
      assert.ok(a.array.every(Number.isFinite))
    }
  })
  disposeRoom(g)
  console.log(emptyStudy?'Cleared':'Furnished',meshes.length,'mesh transfers passed')
}
