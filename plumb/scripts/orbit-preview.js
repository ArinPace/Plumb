import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildRoom } from '../src/lib/roommodel.js'

async function preview(){
  const maps={}
  for(const [kind,s] of Object.entries(IMAGES)){
    const result=maps[kind]={size:s.size,crosswise:s.crosswise}
    for(const type of ['color','normal','rough']){
      const img=new Image()
      img.src='data:image/png;base64,'+s[type]
      await img.decode()
      const c=document.createElement('canvas')
      c.width=c.height=result.n=img.width
      const ctx=c.getContext('2d')
      ctx.drawImage(img,0,0)
      result[type]=ctx.getImageData(0,0,c.width,c.height).data
    }
  }
  const study={}
  for(const [key,src] of Object.entries(STUDY)){
    const img=new Image()
    img.src='data:image/jpeg;base64,'+src
    await img.decode()
    const c=study[key]=document.createElement('canvas')
    c.width=img.width;c.height=img.height;c.getContext('2d').drawImage(img,0,0)
  }
  const room=SHELL, r=new T.WebGLRenderer({antialias:true})
  r.setPixelRatio(Math.min(2,devicePixelRatio))
  r.setClearColor(0xedece8)
  r.toneMapping=T.ACESFilmicToneMapping
  r.shadowMap.enabled=true
  r.shadowMap.type=T.PCFShadowMap
  document.body.append(r.domElement)
  const scene=new T.Scene(),model=buildRoom(room,maps,study.glass?study:null)
  scene.add(model)
  const studio=new RoomEnvironment(), gen=new T.PMREMGenerator(r)
  scene.environment=gen.fromScene(studio,.04).texture
  scene.environmentIntensity=.35
  studio.dispose();gen.dispose()
  const c=new T.PerspectiveCamera(31,1,.05,120),controls=new OrbitControls(c,r.domElement)
  controls.minDistance=1.55;controls.maxDistance=90;controls.maxPolarAngle=1.49
  const center=new T.Vector3((room.x1+room.x0)/2,room.height*.34,(room.z1+room.z0)/2)
  const sun=new T.DirectionalLight(0xffeed9,1.85)
  sun.position.set(-5,6,.9).add(center);sun.target.position.copy(center)
  sun.castShadow=true;sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-7,right:7,top:7,bottom:-7,near:.1,far:24})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias=-.0004;sun.shadow.radius=5
  scene.add(sun,sun.target,new T.HemisphereLight(0xffffff,0xbba990,1.1))
  window.previewModel=model
  function draw(){
    for(const wall of model.userData.walls)wall.visible=c.position.clone().sub(wall.userData.center).dot(wall.userData.outward)<=0
    r.render(scene,c)
  }
  controls.addEventListener('change',draw)
  let index=0
  function pose(i){
    index=i
    if(i>=3){
      const [focus,eye]=[
        [[1.31,.46,-.6],[-.72,1.35,1.1]],
        [[-1.87,.48,-.2],[.69,1.53,1.45]],
        [[-.28,.94,-1.96],[.89,1.6,1.75]],
      ][i-3]
      controls.target.copy(center).setY(0).add(new T.Vector3(...focus))
      c.position.copy(center).setY(0).add(new T.Vector3(...eye))
      controls.update();draw();return
    }
    controls.target.copy(center)
    c.position.set(...[[.49,.97,.91],[-.49,.97,-.91],[0,1,.02]][i])
    c.position.setLength(Math.max(1,1/c.aspect)*Math.hypot(room.x1-room.x0,room.z1-room.z0,room.height)*2.1).add(center)
    controls.update();draw()
  }
  document.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>pose(i))
  window.onresize=()=>{c.aspect=innerWidth/innerHeight;c.updateProjectionMatrix();r.setSize(innerWidth,innerHeight);pose(index)}
  window.onresize()
}
preview()
