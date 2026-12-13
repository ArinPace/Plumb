// Small depth-buffered renderer for the room editor when WebGL2 is unavailable.
// OrbitControls, raycasts, measurements and model geometry stay in Three.js.
import { Matrix4, Matrix3, Vector3, Vector4, Color } from 'three'

const textures = new WeakMap()
function pixels(map) {
  const c = map?.image
  if (c?.data && c.width && c.height) return c
  if (!c?.getContext || !c.width || !c.height) return
  if (!textures.has(c)) {
    const data = c.getContext('2d')?.getImageData(0,0,c.width,c.height)
    textures.set(c,data)
  }
  return textures.get(c)
}
const light = new Vector3(-.45,.85,.32).normalize()
const color = new Color()
function rgb(mat) {
  return color.copy(mat.color || new Color(0xffffff)).convertLinearToSRGB()
}

// Clip crossings of the near plane before the perspective divide (important in photos).
function clip(a,b,c) {
  const out = []
  let last = c
  for (const p of [a,b,c]) {
    const d = p.w+p.z, prev = last.w+last.z
    if ((d<0)!==(prev<0)) {
      const t=prev/(prev-d)
      const q = last.clone().lerp(p,t)
      q.u=last.u+t*(p.u-last.u)
      q.v=last.v+t*(p.v-last.v)
      out.push(q)
    }
    if (d>=0) out.push(p)
    last=p
  }
  return out
}

export class SoftwareRenderer {
  constructor(canvas=document.createElement('canvas')) {
    this.domElement=canvas
    this.ctx=canvas.getContext('2d')
    if (!this.ctx) throw new Error('Canvas unavailable')
    canvas.dataset.renderer='software'
    this.shadowMap={}
    this.vertices=[]
    this.ratio=1
    this.software=true
  }
  setClearColor(){}
  setPixelRatio(value){this.ratio=Math.min(1.5,value)}
  setSize(w,h){
    if (w===this.width && h===this.height) return
    this.width=w;this.height=h
    const scale=Math.min(this.ratio,Math.sqrt(1450000/(w*h)))
    const W=this.domElement.width=Math.max(1,Math.round(w*scale))
    const H=this.domElement.height=Math.max(1,Math.round(h*scale))
    this.frame=this.ctx.createImageData(W,H)
    this.depth=new Float32Array(W*H)
  }
  getSize(v){return v.set(this.width,this.height)}
  setScissor(x,y,w){this.fraction=w/this.width}
  setScissorTest(enabled){this.scissor=enabled}
  dispose(){this.frame=null;this.depth=null;this.vertices=[]}

  render(scene,camera){
    if(!this.frame) return
    const {width:w,height:h,data}=this.frame
    const limit=this.scissor?Math.round(this.fraction*w):w
    if(!limit)return
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
    const projection=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    const mvp=new Matrix4(), normalMatrix=new Matrix3(), n=new Vector3()
    this.depth.fill(2)
    data.fill(0)
    if (scene.background?.isColor) {
      const hex=scene.background.getHex()
      for(let i=0;i<data.length;i+=4){
        data[i]=hex>>16;data[i+1]=(hex>>8)&255;data[i+2]=hex&255;data[i+3]=255
      }
    }
    const objects=[],lines=[]
    scene.traverseVisible(o=>{
      if(o.isLine)lines.push(o)
      else if(o.isMesh && o.material.visible!==false && !o.material.isShadowMaterial)objects.push(o)
    })
    const layer=o=>!o.material.colorWrite?-1:!o.material.depthTest?2:o.material.transparent?1:0
    objects.sort((a,b)=>layer(a)-layer(b))
    for(const o of objects){
      const geo=o.geometry,mat=o.material, {position,uv,normal}=geo.attributes
      if(!position||!position.count)continue
      const tex=pixels(mat.map), rx=mat.map?.repeat.x||1,ry=mat.map?.repeat.y||1
      const {r,g,b}=rgb(mat)
      mvp.multiplyMatrices(projection,o.matrixWorld)
      normalMatrix.getNormalMatrix(o.matrixWorld)
      const vs=this.vertices
      for(let i=0;i<position.count;i++){
        const p=vs[i] ||= new Vector4()
        p.set(position.getX(i),position.getY(i),position.getZ(i),1).applyMatrix4(mvp)
        p.u=tex&&uv?uv.getX(i)*rx:0
        p.v=tex&&uv?(1-uv.getY(i))*ry:0
      }
      const ids=geo.index?.array
      const count=ids?.length||position.count
      for(let i=0;i<count;i+=3){
        const ia=ids?ids[i]:i, ib=ids?ids[i+1]:i+1, ic=ids?ids[i+2]:i+2
        const a=vs[ia],d=vs[ib],c=vs[ic]
        let brightness=1
        if(normal && !mat.isMeshBasicMaterial){
          n.fromBufferAttribute(normal,ia).applyNormalMatrix(normalMatrix)
          brightness=.76+.26*Math.max(0,n.dot(light))+.07*n.y
        }
        if(a.w+a.z<0||d.w+d.z<0||c.w+c.z<0){
          if(a.w+a.z<0&&d.w+d.z<0&&c.w+c.z<0)continue
          const poly=clip(a,d,c)
          for(let j=2;j<poly.length;j++) this.triangle(poly[0],poly[j-1],poly[j],mat,tex,r*brightness,g*brightness,b*brightness,limit)
        }else this.triangle(a,d,c,mat,tex,r*brightness,g*brightness,b*brightness,limit)
      }
    }
    this.ctx.putImageData(this.frame,0,0,0,0,limit,h)
    const ctx=this.ctx
    ctx.save()
    ctx.beginPath();ctx.rect(0,0,limit,h);ctx.clip()
    for(const o of lines){
      const {position}=o.geometry.attributes
      mvp.multiplyMatrices(projection,o.matrixWorld)
      ctx.strokeStyle=o.material.color.getStyle()
      ctx.globalAlpha=o.material.opacity
      ctx.lineWidth=o.material.depthTest?1:2
      ctx.beginPath()
      for(let i=0;i<position.count;i++){
        const p=n.fromBufferAttribute(position,i).applyMatrix4(mvp)
        ctx[!i||(o.isLineSegments&&i%2===0)?'moveTo':'lineTo']((p.x+1)*w/2,(1-p.y)*h/2)
      }
      if(o.isLineLoop)ctx.closePath()
      ctx.stroke()
    }
    ctx.restore()
  }

  triangle(a,b,c,mat,tex,red,green,blue,limit){
    const {width:w,height:h,data}=this.frame, depth=this.depth
    const aw=1/a.w,bw=1/b.w,cw=1/c.w
    const ax=(a.x*aw+1)*w*.5,ay=(1-a.y*aw)*h*.5
    const bx=(b.x*bw+1)*w*.5,by=(1-b.y*bw)*h*.5
    const cx=(c.x*cw+1)*w*.5,cy=(1-c.y*cw)*h*.5
    const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
    if(Math.abs(det)<.001 || (mat.side===0&&det>0) || (mat.side===1&&det<0))return
    const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))), x1=Math.min(limit-1,Math.ceil(Math.max(ax,bx,cx)))
    const y0=Math.max(0,Math.floor(Math.min(ay,by,cy))), y1=Math.min(h-1,Math.ceil(Math.max(ay,by,cy)))
    const az=a.z*aw,bz=b.z*bw,cz=c.z*cw
    const da=(by-cy)/det,db=(cy-ay)/det
    for(let y=y0;y<=y1;y++){
      let u=da*(x0+.5-cx)+(cx-bx)*(y+.5-cy)/det
      let v=db*(x0+.5-cx)+(ax-cx)*(y+.5-cy)/det
      for(let x=x0;x<=x1;x++,u+=da,v+=db){
        const k=1-u-v
        if(u<-.000001||v<-.000001||k<-.000001)continue
        const i=y*w+x,z=u*az+v*bz+k*cz
        if(z>1||(mat.depthTest && z>depth[i]+1e-7))continue
        if(mat.depthWrite)depth[i]=z
        if(!mat.colorWrite)continue
        let r=red*255,g=green*255,bv=blue*255,alpha=mat.opacity
        if(tex){
          const scale=1/(u*aw+v*bw+k*cw)
          const s=(u*a.u*aw+v*b.u*bw+k*c.u*cw)*scale
          const t=(u*a.v*aw+v*b.v*bw+k*c.v*cw)*scale
          const idx=4*(Math.floor((s-Math.floor(s))*tex.width)+tex.width*Math.floor((t-Math.floor(t))*tex.height))
          r=red*tex.data[idx];g=green*tex.data[idx+1];bv=blue*tex.data[idx+2];alpha*=tex.data[idx+3]/255
        }
        const j=i*4,prior=(1-alpha)*data[j+3]/255,out=alpha+prior
        if(!out)continue
        data[j]=(r*alpha+data[j]*prior)/out
        data[j+1]=(g*alpha+data[j+1]*prior)/out
        data[j+2]=(bv*alpha+data[j+2]*prior)/out
        data[j+3]=255*out
      }
    }
  }
}
