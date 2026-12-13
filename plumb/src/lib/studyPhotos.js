// Study 01. Landmarks manually registered on 840 x 630 review frames.
// The calibrated profile is opt-in and never applied to a generic scan.
import { photoPixels } from './scan.js'

function patch(src,w,h,point,base) {
  const canvas=document.createElement('canvas')
  canvas.width=w; canvas.height=h
  const ctx=canvas.getContext('2d'), image=ctx.createImageData(w,h)
  const pixels=image.data
  let mean=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const [a,b]=point((x+.5)/w,(y+.5)/h)
    const X=a*src.w/840,Y=b*src.h/630,fx=X%1,fy=Y%1
    const i=4*(y*w+x),k=4*(Math.floor(Y)*src.w+Math.floor(X))
    for(let c=0;c<3;c++){
      const line=q=>src.data[q+c]*(1-fx)+src.data[q+4+c]*fx
      pixels[i+c]=line(k)*(1-fy)+line(k+4*src.w)*fy
    }
    mean+=pixels[i+1]/(w*h)
    pixels[i+3]=255
  }
  if(base)for(let i=0;i<pixels.length;i+=4){
    const d=Math.min(31,Math.max(-31,(pixels[i+1]-mean)*1.1))
    for(let c=0;c<3;c++)pixels[i+c]=base[c]+d
  }
  ctx.putImageData(image,0,0)
  return canvas
}
export async function studyPhotos(list,detail){
  const src=async i=>photoPixels(detail[i]||list[i].src,2400)
  const win=await src(3)
  // Exclude the seated person and foreground objects. Continue the lower
  // translucent shade with a nearby empty strip. Avoid reprinting the mullions.
  const glass=patch(win,1280,768,(u,v)=>{
    const t=v<.79?v:.79-(v-.79)*.38
    const y=69+269*t
    let x=202+24*t+u*(496-71*t)
    if(x<242 && y<255)x=242+(242-x)*.42
    const bars=[257+13*t,317+11*t,379+6*t,437,496-5*t,562-19*t,621-23*t]
    for(const b of bars)if(Math.abs(x-b)<4)x=b+(x<b?-5:5)
    const line=[120,204,287].find(l=>Math.abs(y-l)<5)
    return [x,line?line-6:y]
  })
  const screen=patch(await src(2),768,432,(u,v)=>[318+277*u+v*(9-17*u),165+u*2+v*158])
  const rectangle=(p,a,b,w,h,rgb)=>patch(p,256,256,(u,v)=>[a+w*u,b+h*v],rgb)
  const front=await src(0),door=await src(1)
  return {
    glass,screen,
    veneer:rectangle(win,282,574,104,43,[137,76,40]),
    leather:rectangle(front,568,536,107,56,[177,127,86]),
    suede:rectangle(win,428,497,125,17,[147,91,39]),
    weave:rectangle(win,162,510,25,40,[206,186,149]),
    birch:rectangle(door,632,510,20,19,[215,183,145]),
  }
}
