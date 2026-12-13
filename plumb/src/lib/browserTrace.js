import * as T from 'three'
import { DenoiseMaterial, GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer'

// Freeze the current cutaway, including placed products and their light targets.
// Keep the editor's camera, renderer, material state and animation loop independent.
function snapshot(st) {
  const scene=new T.Scene()
  scene.background=new T.Color('#e9e6e0')
  st.scene.updateMatrixWorld(true)
  function include(o) {
    if (!o.visible || o.name==='exterior') return
    if (o.isMesh) {
      const m=o.material
      if (m.colorWrite===false || m.isShaderMaterial || (m.isMeshBasicMaterial && m.transparent)) return
      const mesh=new T.Mesh(o.geometry,m)
      mesh.matrixAutoUpdate=false
      mesh.matrix.copy(o.matrixWorld)
      scene.add(mesh)
    } else if (o.isLight) {
      const light=o.clone(false)
      o.getWorldPosition(light.position)
      if (o.target) {
        o.target.getWorldPosition(light.target.position)
        scene.add(light.target)
      }
      scene.add(light)
    }
    o.children.forEach(include)
  }
  include(st.houseModel)
  include(st.items)
  include(st.sun)
  const sky=new GradientEquirectTexture(256)
  sky.topColor.set('#e7f1ff')
  sky.bottomColor.set('#b9aa93')
  sky.update()
  scene.environment=sky
  scene.environmentIntensity=.75
  scene.updateMatrixWorld(true)
  return scene
}

export function trace(st, canvas, progress, fail) {
  let renderer, scene, tracer, frame, denoise, stopped=false
  const cancel=()=>{
    if(stopped) return
    stopped=true
    cancelAnimationFrame(frame)
    canvas.removeEventListener('webglcontextlost',lost)
    denoise?.dispose()
    scene?.environment.dispose()
    if(tracer){
      // 0.0.23 creates _quad but its dispose method expects _renderQuad.
      tracer._renderQuad=tracer._quad
      tracer.dispose()
      tracer._lowResPathTracer.dispose()
    }
    renderer?.dispose()
    renderer?.forceContextLoss()
  }
  const lost=()=>{ cancel(); fail() }
  try {
    if(!st?.renderer?.isWebGLRenderer || !st.houseModel) throw Error('WebGL required')
    renderer=new T.WebGLRenderer({canvas,preserveDrawingBuffer:true})
    canvas.addEventListener('webglcontextlost',lost)
    if (!renderer.extensions.has('EXT_color_buffer_float')) throw Error('Floating point targets unavailable')
    renderer.debug.onShaderError=(_gl,_program,_vs,fs)=>{
      console.error(_gl.getShaderInfoLog(fs))
      throw Error('Path tracing shader failed')
    }
    const camera=st.orbit.clone()
    const width=Math.round(Math.min(1920,1440*camera.aspect))
    renderer.setSize(width,Math.round(width/camera.aspect),false)
    renderer.toneMapping=T.ACESFilmicToneMapping
    scene=snapshot(st)
    tracer=new WebGLPathTracer(renderer)
    tracer.textureSize.set(1024,1024)
    tracer.tiles.set(4,4)
    tracer.bounces=5
    tracer.filterGlossyFactor=.4
    tracer.minSamples=1
    tracer.fadeDuration=0
    tracer.renderDelay=0
    denoise=new DenoiseMaterial({sigma:2,threshold:.15})
    // Only filter a completed sample, never overwrite the accumulation buffer.
    tracer.renderToCanvasCallback=(target,gl,quad)=>{
      if(tracer.samples%1!==0) return
      const original=quad.material
      denoise.map=target.texture
      denoise.threshold=Math.max(.045,.32/Math.sqrt(tracer.samples))
      quad.material=denoise
      try { quad.render(gl) } finally { quad.material=original }
    }
    tracer.setScene(scene,camera)
    let count=0
    const draw=()=>{
      if(stopped) return
      try {
        tracer.renderSample()
        const samples=Math.floor(tracer.samples)
        if(samples>count) progress(count=samples)
        if(samples<128) frame=requestAnimationFrame(draw)
      } catch(error) { console.error(error); lost() }
    }
    draw()
  } catch(error) { console.warn(error); lost() }
  return cancel
}
