import { hexToRgb } from './color.js'
import { wallOrtho } from './scan.js'

// Transfer only high-frequency relief and grain. Albedo comes from the new
// scan, never the study. Keep a physical repeat even for a tiny usable patch.
export function refineFinish(kind, room, sample, library) {
  const floor = kind === 'floor', wood = floor && room.floorWood
  const source = library?.[wood ? 'floor' : 'wall']
  const n = source?.n || 768
  const base = hexToRgb(floor ? room.floorColor : room.wallColor)
  const color = new Uint8ClampedArray(n*n*4)
  const normal = new Uint8ClampedArray(color.length), rough = new Uint8ClampedArray(color.length)
  const heights = new Float32Array(n*n)
  let mean=0, meanRough=0
  if(source) {
    for(let i=1;i<color.length;i+=4) {
      mean+=source.color[i]
      meanRough+=source.rough[i]
    }
    mean/=n*n
    meanRough/=n*n
  }
  let seed = 17
  const noise = () => ((seed = Math.imul(seed,1664525)+1013904223>>>0)/4294967296-.5)
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const j=y*n+x, i=j*4
    const grain = source ? (source.color[i+1]-mean)*(wood ? .85 : .5) : 0
    const relief = noise() * (wood ? 3 : 2)
    const d = sample ? sample.rough[i+1] - (floor ? 138 : 217) : 0
    heights[j] = relief - d
    for (let c=0; c<3; c++) {
      const tint = sample ? sample.color[i+c]*.8 + base[c]*.2 : base[c]
      color[i+c] = tint + relief + grain
      rough[i+c] = (wood ? 145 : floor ? 178 : 216) + d - relief + (source ? source.rough[i+1]-meanRough : 0)
    }
    color[i+3]=rough[i+3]=normal[i+3]=255
  }
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const j=y*n+x, i=j*4
    const dx=heights[x ? j-1 : j]-heights[x<n-1 ? j+1 : j]
    const dy=heights[y<n-1 ? j+n : j]-heights[y ? j-n : j]
    const nx=(source ? source.normal[i]-128 : 0)+3*dx
    const ny=(source ? source.normal[i+1]-128 : 0)+3*dy
    const k=127/Math.hypot(nx,ny,127)
    normal[i]=128+k*nx; normal[i+1]=128+k*ny; normal[i+2]=128+k*127
  }
  return { color, normal, rough, n, size:sample?.size || (wood ? .85 : .6),
    crosswise:!!sample?.crosswise, index:sample?.index }
}

// Use only window-class pixels, rectified to the wall plane. Reject crops
// dominated by occlusion, and fill small holes with diffuse sky.
const outside = new Set(['windowpane','glass','sky','building','tree','skyscraper','house','blind','awning'])
export function windowViews(room, shots, analyses, raws) {
  const views = {}
  shots.forEach((shot,i) => {
    const wall=['front','right','back','left'][((Math.round(-shot.yaw/90)%4)+4)%4]
    const a=analyses[i], cam=room.cameras?.[i]
    if (!a?.ok || !cam || !raws[i]?.seg) return
    const openings=room.wallItems.filter(o=>o.wall===wall && ['glazing','window'].includes(o.kind))
    if (!openings.length) return
    const grid=wallOrtho(shot,raws[i],a,a.camHeight,.008)
    if (!grid) return
    const {cols,rows,res,X0,lab,rgb}=grid
    const offset=['front','back'].includes(wall) ? cam.x : cam.z
    const sign=['back','left'].includes(wall) ? -1 : 1
    for (const o of openings) {
      const width=Math.round((o.u1-o.u0)/res), height=Math.round((o.v1-o.v0)/res)
      if (width<8 || height<8 || width*height>2000000) continue
      const left=Math.round(((sign>0 ? o.u0-offset : offset-o.u1)-X0)/res)
      const top=rows-Math.round(o.v1/res)
      const canvas=document.createElement('canvas')
      canvas.width=width; canvas.height=height
      const ctx=canvas.getContext('2d'), image=ctx.createImageData(width,height)
      let hits=0
      for(let y=0;y<height;y++) for(let x=0;x<width;x++){
        const k=(y+top)*cols+x+left, p=(y*width+x)*4
        const ok=x+left>=0 && x+left<cols && outside.has(lab[k])
        if(ok) hits++
        for(let c=0;c<3;c++) image.data[p+c]=ok ? rgb[k*3+c] : 214+c*5
        image.data[p+3]=255
      }
      const key=viewKey(o), score=hits/(width*height)
      if(score<.48 || score<=(views[key]?.score||0)) continue
      // Extend the nearest visible view over occluded foreground in each column.
      for(let x=0;x<width;x++){
        let last=-1
        for(let y=0;y<height;y++){
          const p=(y*width+x)*4
          if (x+left>=0 && x+left<cols && outside.has(lab[(y+top)*cols+x+left])) {
            if(last<0) for(let h=0;h<y;h++) image.data.copyWithin((h*width+x)*4,p,p+4)
            last=p
          } else if(last>=0) image.data.copyWithin(p,last,last+4)
        }
      }
      ctx.putImageData(image,0,0)
      views[key]={canvas,score}
    }
  })
  return views
}
export const viewKey=o=>[o.wall,o.u0,o.u1,o.v0,o.v1].join('/')
