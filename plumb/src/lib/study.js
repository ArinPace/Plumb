import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'


const sides=[-1,1],pi=Math.PI
const v=(...a)=>new T.Vector3(...a)
const signed=(x,p)=>Math.sign(x)*Math.pow(Math.abs(x),p)
export function cushionGeometry(w,h,d,tuft=false,p=.35){
    // Sample each side separately so flat faces get as much resolution
    // as the curved transitions. Project a lattice onto an Lp sphere.
    const geo=new T.BoxGeometry(2,2,2,tuft?52:25,tuft?24:12,12)
    const pos=geo.attributes.position,norm=geo.attributes.normal
    const exponent=2/p, pow=a=>Math.abs(a)**exponent
    for(let i=0;i<pos.count;i++){
      const a=pos.getX(i),b=pos.getY(i),c=pos.getZ(i)
      const k=(pow(a)+pow(b)+pow(c))**(-1/exponent)
      const X=w*.5*k*a,Y=h*.5*k*b
      let Z=d*.5*k*c
      let nx=signed(a,exponent-1)/w,ny=signed(b,exponent-1)/h,nz=signed(c,exponent-1)/d
      if(tuft){
        const dx=Math.abs(X)-w*.195, falloff=.0023
        const dip=.027*Math.exp(-(dx*dx+Y*Y)/falloff)
        Z-=Math.sign(c)*dip
        nx-=Math.abs(nz)*2*dx*Math.sign(X)*dip/falloff
        ny-=Math.abs(nz)*2*Y*dip/falloff
      }
      const l=Math.hypot(nx,ny,nz)
      norm.setXYZ(i,nx/l,ny/l,nz/l)
      pos.setXYZ(i,X,Y,Z)
    }
    return geo
}

export function installStudy(root,room,walls,photos){
  const cache=new Map(), tex=new Map(), resources=[]
  function material(key,hex,r=.58,metal=0){
    if(cache.has(key))return cache.get(key)
    const m=new T.MeshStandardMaterial({color:hex,roughness:r,metalness:metal})
    m.name=key
    if(photos[key]){
      const t=new T.CanvasTexture(photos[key])
      t.colorSpace=T.SRGBColorSpace;t.anisotropy=8
      t.wrapS=t.wrapT=T.MirroredRepeatWrapping
      tex.set(key,t);m.map=t;m.color.set(0xffffff)
      if(key==='glass'||key==='screen'){
        m.emissiveMap=t;m.emissive.setScalar(key==='glass'?.82:.54);m.color.setScalar(.22)
      }else{m.bumpMap=t;m.bumpScale=.001}
    }
    resources.push(m);cache.set(key,m);return m
  }
  const steel=material('polished nickel',0xbcbdbd,.19,.94),iron=material('black steel',0x222122,.35,.55)
  const white=material('satin lacquer',0xe4ded2,.4), paper=material('paper',0xe4dbca,.82)
  const hide=material('leather',0xbe9369,.52),welt=material('hide piping',0x916341)
  const fabric=material('suede',0xae743e,.86), seam=material('seam',0x824a25,.78)
  const birch=material('birch',0xd5af84,.41),wood=material('veneer',0x96572f,.34)
  const edge=material('end grain',0x683921,.48), charcoal=material('wool',0x272c38,.98)
  function group(parent,name,x=0,y=0,z=0,angle=0){
    const g=new T.Group();g.name=name;g.position.set(x,y,z);g.rotation.y=angle;parent.add(g);return g
  }
  function mesh(parent,geo,m,x,y,z){
    const o=new T.Mesh(geo,m);o.position.set(x,y,z);o.castShadow=m.name!=='glass';o.receiveShadow=true
    parent.add(o);return o
  }
  function block(g,m,x,y,z,a,b,c,r=0){
    return mesh(g,r?new RoundedBoxGeometry(a,b,c,1,r):new T.BoxGeometry(a,b,c),m,x,y,z)
  }
  function pipe(g,m,pts,r,closed=false,n=20){
    const path=new T.CatmullRomCurve3(pts.map(a=>v(...a)),closed)
    return mesh(g,new T.TubeGeometry(path,n,r,7,closed),m,0,0,0)
  }
  // Every wall is built in its own coordinate system, so the whole assembly
  // disappears together when the orbit camera crosses the wall plane.
  const W=room.x1-room.x0,D=room.z1-room.z0,H=room.height
  const wrappers=[]
  function wallGroup(i,name){
    const g=group(walls[i],name)
    g.scale.set((i%2?D:W)/(i%2?4.57:6.10),H/3.065,1)
    g.userData.study=true;wrappers.push(g);return g
  }
  const glazing=wallGroup(3,'Street / roller shades')
  const view=mesh(glazing,new T.PlaneGeometry(4.50,2.71),material('glass',0xffffff),2.29,1.65,-.084)
  view.receiveShadow=false
  for(const x of [1.55,3.025])block(glazing,white,x,1.75,.008,.009,2.49,.009)
  block(glazing,iron,2.29,.52,.012,4.49,.021,.016)
  block(glazing,iron,2.29,3.012,.018,4.53,.045,.06)
  block(glazing,material('sill',0xa7a9a8),2.29,.278,.04,4.51,.035,.19,.006)
  const daylight=group(root,'Study 01',(room.x0+room.x1)/2,0,(room.z0+room.z1)/2)
  daylight.scale.set(W/6.10,H/3.065,D/4.57)
  daylight.userData.study=true;wrappers.push(daylight)
  root.userData.studyRoots=wrappers
  root.userData.studyDispose=()=>{resources.forEach(m=>m.dispose());tex.forEach(t=>t.dispose())}
  if(room.cleared||room.emptyStudy)return

  // The back cushion is a superellipsoid with two stitched depressions on both faces.
  function pad(g,m,x,y,z,w,h,d,tuft=false,p=.35){
    const geo=cushionGeometry(w,h,d,tuft,p)
    return mesh(g,geo,m,x,y,z)
  }
  function piping(g,m,x,y,z,w,h,p=.35,flat=false){
    const pts=Array.from({length:48},(_,k)=>{
      const a=k*pi/24,X=w*.5*signed(Math.cos(a),p),Y=h*.5*signed(Math.sin(a),p)
      return flat?[x+X,y,z+Y]:[x+X,y+Y,z]
    })
    pipe(g,m,pts,.0036,true,80)
  }
  function lounge(x,z,rot){
    const g=group(daylight,'Sling chair',x,0,z,rot)
    const seat=group(g,'Suspended seat',0,.394,0);seat.rotation.x=-.105
    pad(seat,hide,0,0,0,.73,.108,.69,false,.29)
    piping(seat,welt,0,.008,0,.731,.692,.29,true)
    for(const s of sides){
      for(const k of [-1,0,1]){
        pad(seat,welt,s*.147,.052,k*.16,.022,.008,.022)
      }
      const x=s*.37
      // Continuous, bent flat-steel runners with a polished edge.
      const path=new T.CatmullRomCurve3([[x,.51,-.327],[x,.48,-.34],[x,.065,-.349],[x,.036,-.318],[x,.027,-.269],[x,.027,-.11],[x,.027,.114],[x,.027,.248],[x,.038,.295],[x,.062,.332],[x,.476,.323],[x,.539,.283],[x,.548,-.233],[x,.579,-.295],[x,.634,-.33],[x,.713,-.348]].map(a=>v(...a)))
      const shape=new T.Shape()
      shape.moveTo(-.022,-.004);shape.lineTo(.022,-.004);shape.lineTo(.022,.004);shape.lineTo(-.022,.004);shape.closePath()
      mesh(g,new T.ExtrudeGeometry(shape,{extrudePath:path,steps:80,bevelEnabled:false}),steel,0,0,0)
      block(g,steel,x,.351,0,.022,.027,.654,.003)
      pipe(g,steel,[[x,.50,-.334],[x,.55,-.322],[x,.612,-.335]],.013)
    }
    const back=group(g,'Double button back',0,.69,-.347);back.rotation.x=-.24
    pad(back,hide,0,0,0,.735,.292,.119,true,.39)
    piping(back,welt,0,0,0,.737,.294,.39)
    for(const s of sides)for(const t of sides)pad(back,welt,s*.143,0,t*.038,.032,.032,.015)
  }
  lounge(1.365,-.80,-1.84)
  lounge(1.51,.67,-1.31)
  function task(x,z,angle){
    const g=group(daylight,'Bent plywood chair',x,0,z,angle)
    for(const k of sides){
      pipe(g,steel,[[k*.24,.012,.235],[k*.197,.383,.154],[k*.174,.416,.115],[k*.174,.412,-.14],[k*.20,.377,-.167],[k*.235,.012,-.242]],.009)
      pipe(g,steel,[[k*.146,.41,-.08],[k*.147,.437,-.18],[k*.147,.66,-.248],[k*.148,.698,-.245]],.012)
      pad(g,iron,k*.148,.684,-.256,.04,.04,.017)
    }
    for(const back of [false,true]){
      const shell=new RoundedBoxGeometry(.48,.019,back?.27:.44,4,.009)
      const a=shell.attributes.position
      for(let i=0;i<a.count;i++){
        const X=a.getX(i),Z=a.getZ(i)
        const bend=.037*(X/.24)**2
        a.setXYZ(i,X*(1-.087*(Z/(back?.135:.22))**6),a.getY(i)+bend+(back?0:.017*(Z/.22)**2),Z)
      }
      shell.computeVertexNormals()
      mesh(g,shell,birch,0,back?.685:.428,back?-.225:0).rotation.x=back?1.39:0
    }
  }
  task(-.61,-1.37,2.92);task(.39,1.37,-.34)
  const sofa=group(daylight,'Ochre daybed',-1.895,0,-.085,pi/2)
  block(sofa,iron,0,.047,0,1.985,.085,.79,.016)
  block(sofa,fabric,0,.188,0,2.14,.232,.935,.043)
  pad(sofa,fabric,0,.391,.037,2.15,.213,.89,false,.22)
  piping(sofa,seam,0,.398,.037,2.15,.89,.22,true)
  pad(sofa,fabric,0,.553,-.37,2.114,.49,.187,false,.26)
  piping(sofa,seam,0,.553,-.37,2.115,.495,.26)
  const pillow=group(sofa,'Loose bolster',-.828,.577,.145,-.06)
  pillow.rotation.z=-.43; pillow.rotation.x=.14
  pad(pillow,fabric,0,0,0,.43,.257,.872,false,.55)
  piping(pillow,seam,0,0,0,.435,.877,.55,true)
  pad(sofa,charcoal,.753,.544,.06,.55,.109,.713,false,.4).rotation.z=-.08

  const table=group(daylight,'Moulded walnut table',-.21,0,-.035,pi/2)
  const top=new RoundedBoxGeometry(1.33,.035,.678,5,.017)
  const attr=top.attributes.position
  for(let i=0;i<attr.count;i++){
    const a=attr.getX(i)/.665,b=attr.getZ(i)/.339
    attr.setXYZ(i,a*(.643-.022*b*b),attr.getY(i)+.024*(a*a+b*b),b*(.318-.008*a*a))
  }
  top.computeVertexNormals()
  mesh(table,top,wood,0,.376,0)
  for(const s of sides)for(const t of sides){
    const leg=block(table,edge,s*.548,.211,t*.242,.068,.43,.052,.008)
    leg.rotation.z=s*.141;leg.rotation.x=-t*.19;leg.rotation.y=-s*t*.43
  }
  const rug=group(daylight,'Ivory grid rug',-.32,.008,0)
  block(rug,material('weave',0xd2bda1),0,0,0,3.72,.014,2.96,.006)
  const yarn=material('grid yarn',0x5f4935,.95)
  for(let j=-7;j<=7;j++)block(rug,yarn,j*.248,.0077,0,.006,.001,2.95)
  for(let j=-5;j<=5;j++)block(rug,yarn,0,.008,j*.252,3.715,.001,.006)
  const side=group(daylight,'Black folded pedestal',-1.59,0,-1.327,-.18)
  for(const h of [.017,.614])block(side,iron,0,h,0,.36,.018,.37,.006)
  block(side,iron,0,.313,-.12,.21,.59,.028,.003)

  // Rail-mounted lacquer system. The centre bay on wall three is occupied by
  // the display; each side has its own shallow reading desk.
  const covers=[0x9f593a,0x41474b,0xbfb7a1,0x385657,0xc6a665,0xdcd5bf].map((c,i)=>material('book '+i,c,.71))
  function stack(g,x,y,count,k){
    for(let i=0;i<count;i++){
      const volume=group(g,'Bound volume',x,y+.015+i*.032,.135,(i%2?-.065:.05))
      const w=.29+.016*((i+k)%4),m=covers[(k+i)%6]
      block(volume,paper,0,0,0,w,.025,.191)
      block(volume,m,0,0,.096,w,.028,.005)
      block(volume,m,0,.014,0,w,.003,.196)
      block(volume,paper,0,0,.099,w*.42,.006,.001)
    }
  }
  for(const [wall,tv] of [[0,false],[2,true]]){
    const g=wallGroup(wall,tv?'Display wall':'Library')
    const start=tv?.34:.32,n=tv?6:5,bay=tv?.91:.96
    for(let i=0;i<=n;i++){
      const x=start+bay*i
      block(g,steel,x,1.293,.013,.024,2.11,.022)
      for(const h of [.71,1.375,1.87,2.293])
        block(g,steel,x,h-.039,.108,.014,.049,.195)
    }
    for(let i=0;i<n;i++){
      const x=start+(i+.5)*bay
      const middle=tv&&(i===2||i===3)
      for(const [level,height] of [1.39,1.89,2.31].entries()){
        if(middle&&level<2||!tv&&level===0&&i>0&&i<4)continue
        block(g,white,x,height,.155,bay-.009,.022,.29)
        block(g,white,x+bay*.5-.01,height+.05,.129,.012,.111,.236)
        if(!(middle||i===3&&level===2))stack(g,x+Math.sin(2*i+level)*.175,height+.012,1+(i*3+level)%4,i+level)
      }
      if(i===n-1){
        for(let k=0;k<4;k++)block(g,covers[k],x-.32+.044*k,2.45,.144,.04,.254,.177).rotation.z=k===3?-.14:0
      }
      const deep=tv?(i===1||i===4):i===2
      if(i===1 || i===n-2){
        block(g,white,x,.958,.029,.128,.085,.024,.005)
        for(const s of sides)block(g,iron,x+s*.026,.958,.043,.009,.02,.004)
      }
      block(g,white,x,.726,deep?.37:.256,bay-.008,.029,deep?.726:.498)
      if(middle){
        block(g,white,x,.516,.251,bay-.01,.39,.466)
        block(g,white,x,.515,.494,bay-.02,.369,.029)
        block(g,iron,x,.681,.511,.149,.016,.009,.003)
      }else if(i===0||i===n-1){
        block(g,white,x,.305,.233,bay-.005,.021,.45)
        stack(g,x+.1,.32,3,4)
      }
      if(i===0||i===n-1)stack(g,x-.04,.741,2,1)
      if(i===2&&!tv){
        pipe(g,iron,[[x-.27,.747,.23],[x-.08,.753,.29],[x+.06,.748,.14],[x-.05,.749,.12],[x+.17,.75,.19]],.004)
        block(g,edge,x+.1,.75,.41,.18,.012,.012,.002)
      }
    }
    if(tv){
      const left=.88
      block(g,iron,left,1.12,.024,.19,.051,.02,.009)
      pipe(g,iron,[[left,1.12,.037],[left-.13,.98,.116],[left-.33,.754,.14],[left-.26,.751,.46]],.006)
      const x=start+bay*3
      block(g,iron,x,1.488,.134,1.679,.99,.082,.016)
      mesh(g,new T.PlaneGeometry(1.612,.896),material('screen',0x8294ab),x,1.495,.177)
      block(g,iron,x,2.001,.148,.132,.047,.054,.009)
      pipe(g,iron,[[x+.95,.752,.31],[x+1.02,.746,.142],[x+1.17,1.09,.06],[x+1.42,1.108,.018]],.005)
    }
    for(const x of [.218,5.82]){
      block(g,white,x,2.73,.078,.323,.255,.158,.026)
      block(g,material('speaker',0x6d6962),x,2.727,.16,.266,.184,.009,.004)
    }
  }
}
