import test from 'node:test'
import assert from 'node:assert/strict'
import { refineFinish } from '../src/lib/scanFinishes.js'
import { buildRoom, disposeRoom } from '../src/lib/roommodel.js'

const room={wallColor:'#e5dece', floorColor:'#895c36', floorWood:true,
  x0:-2,x1:2,z0:-2,z1:2,height:2.6,wallItems:[],items:[]}

test('no safe photo patch still produces full resolution relief and roughness',()=>{
  const floor=refineFinish('floor',room)
  assert.equal(floor.n,768)
  for(const map of [floor.color,floor.normal,floor.rough]){
    assert.equal(map.length,768*768*4)
    assert.equal(map[3],255)
    assert.ok(new Set(map.filter((_,i)=>i%4===0)).size>1)
  }
  assert.ok(floor.color[0]>floor.color[2])
  assert.ok(floor.normal[2]>245)
})

test('new room color, patch orientation and scale survive detail transfer',()=>{
  const color=new Uint8ClampedArray([30,80,180,255])
  const rough=new Uint8ClampedArray([138,138,138,255])
  const normal=new Uint8ClampedArray([145,128,254,255])
  const source={n:1,color,rough,normal}
  const result=refineFinish('floor',room,{...source,size:.42,crosswise:true,index:2},{floor:source})
  assert.ok(result.color[2]>result.color[0])
  assert.equal(result.normal[0],145)
  assert.equal(result.size,.42)
  assert.equal(result.index,2)
  assert.ok(result.crosswise)
  assert.equal(color[0],30)
})

test('scan furniture and empty room share PBR surfaces without installing Study 01',()=>{
  const surfaces={floor:refineFinish('floor',room),wall:refineFinish('wall',room),swatches:{weave:{}}}
  for(const items of [[{kind:'sofa',w:2,d:.88,h:.9,x:0,z:0,color:'#456789'}],[]]){
    const model=buildRoom({...room,items},surfaces)
    assert.equal(model.userData.studyRoots,undefined)
    assert.equal(model.userData.scanFurniture.children.length,items.length)
    let boards=0,pads=0
    model.traverse(o=>{
      if(o.userData.floor){
        boards++
        assert.equal(o.material.normalMap.image.width,768)
        assert.equal(o.material.roughnessMap.image.width,768)
      }
      if(o.material?.bumpMap && o.geometry.attributes.position.count>1000) pads++
    })
    assert.ok(boards>1)
    assert.equal(pads>0,!!items.length)
    disposeRoom(model)
  }
})

test('curtains have folded fabric and scanned plants have individual leaves',()=>{
  const model=buildRoom({...room,
    items:[{kind:'plant',w:.6,d:.6,h:1.4,x:0,z:0}],
    wallItems:[{kind:'curtain',wall:'front',u0:-1,u1:1,v0:.1,v1:2.4,color:'#84868b'}]
  },{floor:refineFinish('floor',room),swatches:{weave:{}}})
  const curtain=model.userData.walls[0].children.find(o=>o.userData.item?.kind==='curtain')
  const cloth=curtain.children[0]
  assert.ok(cloth.material.bumpMap)
  const pos=cloth.geometry.attributes.position
  const z=Array.from({length:pos.count},(_,i)=>pos.getZ(i))
  assert.ok(Math.max(...z)-Math.min(...z)>.06)
  assert.ok(model.userData.scanFurniture.children[0].children.length>20)
  disposeRoom(model)
})
