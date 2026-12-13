import { roomById, SET_QTY } from './catalog.js'
import { deltaE, rgbToLab, hexToRgb } from './color.js'
import { footprint, planSet } from './layout.js'

const recommended = {
  living: ['sofa','coffee','rug','armchair','floorlamp','side','media','plant'],
  bedroom: ['bed','nightstand','rug','dresser','floorlamp','mirror','armchair','plant'],
  office: ['desk','chair','rug','floorlamp','shelf','armchair','plant'],
  dining: ['dtable','chair','rug','media','floorlamp','mirror','plant'],
}
const essential = { living: ['sofa','coffee'], dining: ['dtable','chair'], bedroom: ['bed','nightstand'], office: ['desk','chair'] }
const cash = price => Math.round(price * 100)
const fits = (x, z, w, d, b) => x-w/2>=b.x0+.07 && x+w/2<=b.x1-.07 && z-d/2>=b.z0+.07 && z+d/2<=b.z1-.07
const collides = (a,b) => Math.abs(a.x-b.x)<(a.w+b.w)/2+.055 && Math.abs(a.z-b.z)<(a.d+b.d)/2+.055

function doorZones(room) {
  return room.wallItems.filter(i => i.kind === 'door' || i.door).map(i => {
    const alongX = i.wall === 'front' || i.wall === 'back'
    const [u0,rawEnd] = i.door || [i.u0,i.u1]
    // Reject implausible fused door widths when a measured mullion locates the door leaf.
    const u1 = i.door && rawEnd-u0>1.6 ? i.mullions?.[1] ?? u0+1.1 : rawEnd
    const width = Math.abs(u1-u0)+.22
    const mid = (u0+u1)/2
    const edge = { front: room.z0+.43, back: room.z1-.43, left: room.x0+.43, right: room.x1-.43 }[i.wall]
    return alongX ? { x:mid,z:edge,w:width,d:.86 } : { x:edge,z:mid,w:.86,d:width }
  })
}

function layout(items, room, brief, fixed, doors) {
  const center = { x:(room.x0+room.x1)/2, z:(room.z0+room.z1)/2 }
  const intended = planSet(items, center, brief.room, { box: true })
  const blockers = fixed.filter(l=>l.placed && l.product.kind!=='rug')
    .map(l=>({ ...l.placed, ...footprint(l.product,l.placed.rot) }))
  let best
  for(const angle of [0, Math.PI, Math.PI/2, -Math.PI/2]){
    const taken = [...blockers]
    let movement=0
    const entries=[]
    for(const item of items){
      const p=intended[item.uid], dx=p.x-center.x, dz=p.z-center.z
      const target={ x:center.x+dx*Math.cos(angle)+dz*Math.sin(angle), z:center.z-dx*Math.sin(angle)+dz*Math.cos(angle), rot:p.rot+angle }
      const rug=item.product.kind==='rug'
      const {w,d}=footprint(item.product,target.rot)
      let location
      for(let ring=0;ring<9&&!location;ring++){
        for(let s=0,steps=Math.max(1,ring*8);s<steps;s++){
          const theta=s*2*Math.PI/steps
          const x=target.x+ring*.18*Math.cos(theta), z=target.z+ring*.18*Math.sin(theta)
          const rect={x,z,w,d}
          if(!fits(x,z,w,d,room)||(!rug&&[...taken,...doors].some(t=>collides(rect,t))))continue
          location={x,z,rot:target.rot}
          if(!rug)taken.push(rect)
          movement+=ring*.18
          break
        }
      }
      if(!location)break
      entries.push({...item,placed:location})
    }
    if(entries.length===items.length && (!best||movement<best.movement))best={entries,movement}
  }
  return best
}

function harmony(a,b){
  const neutral = color => Math.hypot(...rgbToLab(hexToRgb(color)).slice(1))<18
  const colors = neutral(a.color)||neutral(b.color) ? 3 : Math.max(-10,7-deltaE(a.color,b.color)*.32)
  const finishes = a.wood && b.wood ? Math.max(-8,6-deltaE(a.wood,b.wood)*.32) : 0
  return colors+finishes
}

export function designShowroom(ranked, brief, room, existing = []) {
  const budget = cash(Number(brief.budget)) - existing.reduce((sum,l)=>sum+cash(l.product.price),0)
  if(!Number.isFinite(budget)||budget<=0)return null
  const anchors = essential[brief.room] || []
  const kinds = recommended[brief.room] || roomById[brief.room].kinds
  let beam=[{ items:[],cost:0,score:0 }]
  for(const kind of kinds){
    const qty=SET_QTY[brief.room]?.[kind]||1
    const candidates=ranked.filter(({product:p})=>{
      const { w,d,h }=p.dims
      return p.kind===kind&&Number.isFinite(p.price)&&p.price>0&&cash(p.price)*qty<=budget&&
        Math.max(w,d)/100<=Math.max(room.width,room.depth)-.14&&
        Math.min(w,d)/100<=Math.min(room.width,room.depth)-.14&&h/100<=room.height
    })
    const cheapest=[...candidates].sort((a,b)=>a.product.price-b.product.price).slice(0,3)
    const options=[...new Set([...candidates.filter(r=>r.curated).slice(0,5),...candidates.slice(0,7),...cheapest])]
    const next=[]
    for(const set of beam){
      next.push(set)
      if(set.items.length>=6)continue
      for(const item of options){
        const cost=set.cost+cash(item.product.price)*qty
        if(cost>budget)continue
        const match=item.product.styles.some(s=>brief.styles.includes(s))
        if(kind===anchors[0]&&brief.styles.length&&!match)continue
        const pair=set.items.reduce((sum,p)=>sum+harmony(p.product,item.product),0)/Math.max(1,set.items.length)
        const role=anchors.includes(kind)?56:kind==='rug'||kind==='floorlamp'||kind==='armchair'?24:8
        const score=set.score+role+(item.curated?20:0)+(item.score-50)*.45+(match?17:brief.styles.length?-15:0)+pair
        next.push({cost,score,items:[...set.items,{...item,qty}]})
      }
    }
    beam=next.sort((a,b)=>b.score-a.score||a.cost-b.cost).slice(0,90)
  }
  const doors=doorZones(room)
  let best
  for(const set of beam){
    if(!set.items.some(i=>i.product.kind===anchors[0]))continue
    const items=set.items.flatMap((it,i)=>Array.from({length:it.qty},(_,j)=>({uid:'plan-'+i+'-'+j,product:it.product})))
    let subset = items
    let plan = layout(subset,room,brief,existing,doors)
    while (!plan && subset.length>1) {
      const lastKind = subset.at(-1).product.kind
      subset = subset.filter(i=>i.product.kind!==lastKind)
      if (!subset.length) break
      plan = layout(subset,room,brief,existing,doors)
    }
    const value=plan && set.score-10*plan.movement-54*(items.length-subset.length)
    if(plan&&(!best||value>best.value)){
      const picked = set.items.filter(i=>subset.some(j=>j.product.id===i.product.id))
      best = {value,items:picked,total:picked.reduce((sum,i)=>sum+cash(i.product.price)*i.qty,0)/100,placed:plan.entries}
    }
  }
  return best || null
}
