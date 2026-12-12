// Export a private, self-contained orbit view with the same mesh and generated textures.
// Usage from plumb: node scripts/pack-room.cjs empty-room.json job-dir out.html
const fs=require('node:fs'),path=require('node:path')
const [roomFile,dir,out]=process.argv.slice(2)
const room=JSON.parse(fs.readFileSync(roomFile))
const job=JSON.parse(fs.readFileSync(path.join(dir,'input.json')))
const images={}
const photos=job.details?.textures||{}
const furnished=Boolean(photos.veneer)
for(const kind in job.maps){
 const {size,crosswise}=job.maps[kind]
 images[kind]={size,crosswise}
 for(const key of ['color','normal','rough']){
  images[kind][key]=fs.readFileSync(path.join(dir,kind+'-'+key+'.png')).toString('base64')
 }
}
const code=require('esbuild').buildSync({entryPoints:['scripts/orbit-preview.js'],define:{
 SHELL:JSON.stringify({x0:room.x0,x1:room.x1,z0:room.z0,z1:room.z1,height:room.height,
 wallColor:room.wallColor,floorColor:room.floorColor,floorWood:room.floorWood,
 emptyStudy:!furnished,items:[],wallSystems:[],wallItems:room.wallItems,assumed:room.assumed}),
 STUDY:JSON.stringify(photos), IMAGES:JSON.stringify(images)
},bundle:true,minify:true,write:false}).outputFiles[0].text
fs.writeFileSync(out,`<!doctype html><html lang="zh"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>Plumb Ultra</title>
<style>body{margin:0;background:#edece8;font:13px system-ui;color:#34322e;overflow:hidden}canvas{display:block;touch-action:none;cursor:grab}header,footer{position:absolute;left:4%;top:5%;pointer-events:none}b{font-size:23px;letter-spacing:-1px}footer{left:50%;transform:translateX(-50%);top:auto;bottom:4%;display:flex;align-items:center;white-space:nowrap;padding:5px;background:white;border-radius:50px;box-shadow:0 2px 12px #0001;pointer-events:auto}button{font:inherit;color:inherit;border:none;background:none;border-radius:50px;padding:10px 18px;cursor:pointer}button:hover{color:white;background:#36352d}@media(max-width:520px){button{padding:10px 8px}}</style>
<header><b>Plumb</b>　ULTRA　/　${furnished?'书房 01':'空房'}<br><br>拖动旋转　滚轮缩放</header><footer><button>外窗</button><button>隔断</button><button>俯视</button>${furnished?'<button>休闲椅</button><button>沙发</button><button>书桌</button>':''}</footer><script>${code.replace(/<\/script/gi,'<\\/script')}</script></html>`)
