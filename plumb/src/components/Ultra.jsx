import { lampProfile } from '../lib/lighting.js'
import { exportDetails } from '../lib/exportDetails.js'
import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { buildRoom, disposeRoom } from '../lib/roommodel.js'

function snapshot(room, samples, direction, study, lines, furniture) {
  const root = buildRoom(room, samples, study)
  root.updateMatrixWorld()
  const parts = [], maps = {}, walls = []
  const cx = (room.x0+room.x1)/2, cz = (room.z0+room.z1)/2
  for (const [kind,s] of Object.entries(samples)) {
    if (!s.color) continue
    let rgba = s.color
    if (s.n !== 256) {
      const original = document.createElement('canvas')
      original.width = original.height = s.n
      original.getContext('2d').putImageData(new ImageData(s.color,s.n,s.n),0,0)
      const tile = document.createElement('canvas')
      tile.width = tile.height = 256
      const context = tile.getContext('2d')
      context.drawImage(original,0,0,256,256)
      rgba = context.getImageData(0,0,256,256).data
    }
    let binary = ''
    for (let i=0;i<rgba.length;i+=8192) binary += String.fromCharCode(...rgba.subarray(i,i+8192))
    maps[kind] = { rgba:btoa(binary), size:s.size, crosswise:!!s.crosswise }
  }
  for (const wall of root.userData.walls) {
    wall.traverse(o => {
      if (!o.isMesh || o.userData.noPick || o.material.colorWrite === false) return
      for(let p=o;p;p=p.parent)if(p.userData.study)return
      const box = new THREE.Box3().setFromObject(o)
      const pos = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3())
      const m = o.material
      const kind = m.map ? 'wall' : (m.transmission > 0 || (m.transparent && m.opacity === .34)) ? 'glass'
        : m.metalness > .3 ? 'frame' : size.y < .13 ? 'trim' : 'solid'
      walls.push(wall.userData.wall)
      parts.push([kind,[pos.x-cx,cz-pos.z,pos.y],[size.x,size.z,size.y].map(v=>Math.max(.006,v)),m.color.toArray()])
    })
  }
  const lamps = lines.flatMap(({product,placed}) => {
    const profile = placed && lampProfile(product)
    return profile ? [{...profile, x:placed.x-cx, y:cz-placed.z}] : []
  })
  const details=exportDetails(root,cx,cz,furniture)
  disposeRoom(root)
  const opening = room.wallItems.filter(i=>i.kind==='window'||(i.kind==='glazing'&&!i.door))
    .sort((a,b)=>(b.u1-b.u0)*(b.v1-b.v0)-(a.u1-a.u0)*(a.v1-a.v0))[0]
  return { parts,maps,walls,details,lamps,wood:!!room.floorWood,direction,light:opening?.wall || 'none',dims:[room.x1-room.x0,room.z1-room.z0,room.height] }
}

async function pixels(url) {
  const img=new Image()
  img.src=url
  await img.decode()
  const c=document.createElement('canvas')
  c.width=c.height=img.width
  const ctx=c.getContext('2d')
  ctx.drawImage(img,0,0)
  return ctx.getImageData(0,0,c.width,c.height).data
}

export default function Ultra({room,samples,stage,lines,onMaps,study}) {
  const [online,setOnline]=useState(false)
  const [status,setStatus]=useState('')
  const [result,setResult]=useState('')
  const [open,setOpen]=useState(false)
  const [busy,setBusy]=useState(false)
  const controller=useRef(null)
  useEffect(()=>{
    fetch('/ultra/health').then(r=>r.json()).then(d=>setOnline(!!d.online)).catch(()=>{})
    return ()=>controller.current?.abort()
  },[])
  async function render(){
    const req=controller.current=new AbortController()
    setBusy(true);setStatus('Preparing scene')
    try {
      const data=snapshot(room,samples,stage.current.direction(),study,lines,stage.current.furnitureRoots())
      const res=await fetch('/ultra',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:req.signal})
      const job=await res.json()
      if(!res.ok)throw Error(job.error || 'Could not start Ultra.')
      const url='/ultra/'+job.key+'/'
      let applied=false
      while(!req.signal.aborted){
        await new Promise(resolve=>setTimeout(resolve,1500))
        const {stage:step}=await (await fetch(url+'status',{signal:req.signal})).json()
        if(step==='Failed')throw Error('Ultra failed. Check the local GPU worker log.')
        setStatus(step)
        if(!applied && ['Tracing light on GPU','Ready'].includes(step)){
          const next={}
          for(const [name,s] of Object.entries(samples)){
            if (!s.color) continue
            const [color,rough,normal]=await Promise.all(['color','rough','normal'].map(t=>pixels(url+name+'-'+t+'.png')))
            next[name]={...s,n:Math.sqrt(color.length/4),color,rough,normal}
          }
          if(req.signal.aborted)return
          onMaps(next);applied=true
        }
        if(step==='Ready'){setResult(url);setStatus('');setOpen(true);break}
      }
    }catch(e){if(!req.signal.aborted)setStatus(e.message)}
    finally{setBusy(false)}
  }
  if(!online)return null
  return <>
    <button className="tool on" disabled={busy || !Object.keys(samples).length} onClick={render}
      title="Render the scanned scene from this orbit angle on the local GPU">Cycles render</button>
    {status && <span role="status" className="muted">{status}</span>}
    {result && <button className="tool" onClick={()=>setOpen(true)}>Last render</button>}
    {open && <div className="ultra-overlay" role="dialog" aria-label="Ultra preview" onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
      <img src={result+'room.png'} alt="Ray-traced room" />
      <div><b>Ultra · Cycles</b>
        <a download href={result+'room.png'}>PNG</a>
        <a download href={result+'room.blend'}>Blender</a>
        <a download href={result+'maps.zip'}>PBR maps</a>
        <button className="tool on" autoFocus onClick={()=>setOpen(false)}>Back to 3D</button>
      </div>
    </div>}
  </>
}
