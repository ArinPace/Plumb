"""Build a metre-scale cutaway from the web solver's walls and image-derived maps."""
import bpy as b
import json, math, random, os
from mathutils import Vector
from pathlib import Path
job=json.load(open('input.json'))
W,D,H=job['dims']
direction=Vector(job['direction']).normalized()
random.seed(937)
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene
s.render.engine='CYCLES'
prefs=b.context.preferences.addons['cycles'].preferences
backend=os.getenv('PLUMB_GPU','METAL')
prefs.compute_device_type=backend
devices=prefs.get_devices_for_type(backend)
for device in devices:
    device.use=device.type==backend
if not any(device.use for device in devices):raise RuntimeError('No compatible GPU')
print('Cycles GPU:',[d.name for d in devices if d.use])
s.cycles.device='GPU'
s.cycles.samples=int(os.getenv('PLUMB_SAMPLES','64'))
s.cycles.use_denoising=True
s.cycles.max_bounces=9
s.cycles.diffuse_bounces=5
s.cycles.transparent_max_bounces=12
s.render.resolution_x=1600
s.render.resolution_y=1200
s.render.resolution_percentage=100
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.world=b.data.worlds.new('Sky')
s.world.use_nodes=True
bg=s.world.node_tree.nodes['Background']
bg.inputs[0].default_value=(.76,.84,1,1)
bg.inputs[1].default_value=.48
maps={}
for kind in job['maps']:
    for suffix in ['color','rough','normal']:
        im=b.data.images.load(os.path.abspath(kind+'-'+suffix+'.png'))
        if suffix!='color':im.colorspace_settings.name='Non-Color'
        im.pack()
        maps[kind,suffix]=im
cache={}
def material(key,color,scale=1):
    token=key,tuple(color),scale
    if token in cache:return cache[token]
    mat=b.data.materials.new(key)
    mat.use_nodes=True
    nodes=mat.node_tree.nodes
    link=mat.node_tree.links.new
    shader=nodes.get('Principled BSDF');val=shader.inputs
    val['Base Color'].default_value=(*color,1)
    val['Roughness'].default_value={'frame':.26,'trim':.42,'glass':.085,'floor':.39}.get(key,.82)
    if key=='frame':val['Metallic'].default_value=.72
    if key=='glass':
        val['Metallic'].default_value=.68
        mix=nodes.new('ShaderNodeMixShader')
        mix.inputs[0].default_value=.245
        clear=nodes.new('ShaderNodeBsdfTransparent')
        clear.inputs[0].default_value=(.91,.975,.99,1)
        link(clear.outputs[0],mix.inputs[1]);link(shader.outputs[0],mix.inputs[2])
        link(mix.outputs[0],nodes.get('Material Output').inputs[0])
    if key in job['maps']:
        def texture(suffix):
            tex=nodes.new('ShaderNodeTexImage')
            tex.image=maps[key,suffix]
            tex.extension='MIRROR'
            tex.location=(-850,{'color':380,'rough':0,'normal':-380}[suffix])
            return tex.outputs[0]
        multiply=nodes.new('ShaderNodeVectorMath')
        multiply.operation='SCALE';multiply.inputs['Scale'].default_value=scale
        link(texture('color'),multiply.inputs[0]);link(multiply.outputs[0],val['Base Color'])
        link(texture('rough'),val['Roughness'])
        normal=nodes.new('ShaderNodeNormalMap')
        normal.inputs['Strength'].default_value=.36 if key=='floor' else .13
        link(texture('normal'),normal.inputs['Color']);link(normal.outputs[0],val['Normal'])
    cache[token]=mat
    return mat
def box(key,pos,dims,col,edge=.002,scale=1):
    b.ops.mesh.primitive_cube_add(size=1,location=pos)
    o=b.context.object
    o.name=key
    o.data.materials.append(material(key,col,scale))
    for vert in o.data.vertices:
        for i in range(3):vert.co[i]*=dims[i]
    if key in job['maps']:
        patch=job['maps'][key]
        span=patch['size']
        u0,v0=random.random(),random.random()
        for loop in o.data.loops:
            x,y,z=o.data.vertices[loop.vertex_index].co
            if key=='wall':
                u,v=(x+pos[0] if dims[0]>dims[1] else y+pos[1]),z+pos[2]
            else:
                u,v=(y,-x) if patch['crosswise'] else (x,y)
                u+=u0;v+=v0
            o.data.uv_layers.active.data[loop.index].uv=(u/span,v/span)
    if edge:
        m=o.modifiers.new('Edge highlights','BEVEL')
        m.width=min(edge,min(dims)*.32);m.segments=3;m.harden_normals=True
    return o
# Recreate the shell in the current cutaway. Hide near walls as a whole.
target=Vector((0,0,H*.39))
camPos=target+direction*max(W,D,H)*2.4
for index,(kind,xyz,dims,col) in enumerate(job['parts']):
    x,y,z=xyz
    axis,side={'front':(1,1),'back':(1,-1),'left':(0,-1),'right':(0,1)}[job['walls'][index]]
    if side*camPos[axis]>job['dims'][axis]/2:continue
    if kind=='trim' and z<.12:col=(.042,.029,.021)
    if kind=='trim' and z>H:col=(.48,.46,.43)
    box(kind,xyz,dims,col,.003 if kind=='frame' else .0015)
box('plinth',(0,0,-.088),(W+.16,D+.16,.143),(.26,.23,.195),.006)
box('underlay',(0,0,-.013),(W,D,.006),(.04,.025,.019))
patch=job['maps'].get('floor',{})
across=patch.get('crosswise',False)
span,length=(D,W) if across else (W,D)
N=max(1,round(span/.15)) if job.get('wood',True) else 1
width=span/N
for j in range(N):
    start=-length/2
    while start<length/2-.002:
        end=min(length/2,start+(random.uniform(.36,1.86) if start==-length/2 else random.uniform(1.35,2.25))) if N>1 else length/2
        if length/2-end<.24:end=length/2
        pos=[(j+.5)*width-span/2,(start+end)/2]
        dims=[width-.0006,end-start-.0007]
        if across:pos.reverse();dims.reverse()
        box('floor',(*pos,-.005),(*dims,.01),(.23,.15,.08),.00065,random.choice([.77,.86,.92,.99,1.04]))
        start=end
from mesh_import import read_details
read_details(job,camPos)
def aim(o,t):
    o.rotation_euler=(Vector(t)-o.location).to_track_quat('-Z','Y').to_euler()
def light(name,pos,power,size,col):
    data=b.data.lights.new(name,'AREA')
    data.energy=power;data.size=size;data.color=col
    o=b.data.objects.new(name,data);s.collection.objects.link(o)
    o.location=pos;aim(o,(0,0,0))
# Soft skylight plus a narrower source through the detected main opening.
axis=Vector({'left':(-1,0,0),'right':(1,0,0),'front':(0,1,0),'back':(0,-1,0),'none':(-1,0,0)}[job['light']])
tangent=Vector((-axis.y,axis.x,0))
dist=(W if axis.x else D)/2
study=bool(job.get('details',{}).get('meshes'))
light('Window sky',axis*(dist+.85)+Vector((0,0,H*.71)),330,3.7,(.82,.91,1))
light('Daylight',axis*(dist+3.2)+tangent*1.7+Vector((0,0,H*1.22)),205,2.5,(1,.87,.73))
light('Overhead bounce',(0,0,H+3),160,5,(1,.90,.80))
if study:
    light('Warm spill',(W/2+1.5,.2,1.85),148,2.6,(1,.74,.51))

for index,lamp in enumerate(job.get('lamps',[]),1):
    rgb = tuple((int(lamp['color'][i:i+2],16)/255)**2.2 for i in (1,3,5))
    for kind,flux in [('POINT',lamp['ambientLumens']),('SPOT',lamp['downLumens'])]:
        source = b.data.lights.new(f'Floor lamp {index} {kind.lower()}',kind)
        source.color = rgb
        source.energy = flux * (.095 if kind=='POINT' else .125)
        source.shadow_soft_size = .13 if kind=='POINT' else .08
        ob = b.data.objects.new(source.name,source)
        s.collection.objects.link(ob)
        ob.location = (lamp['x'],lamp['y'],lamp['height']-(.035 if kind=='SPOT' else 0))
        if kind=='SPOT':
            source.spot_size = 2*lamp['angle']
            source.spot_blend = .65
            aim(ob,(lamp['x'],lamp['y'],0))
box('studio',(0,0,-.196),(120,120,.06),(.71,.68,.62),0)
b.ops.object.camera_add()
cam=s.camera=b.context.object
cam.location=camPos;aim(cam,target);cam.data.type='ORTHO'
inv=cam.rotation_euler.to_matrix().transposed()
corners=[inv@(Vector((x,y,z))-target) for x in (-W/2-.1,W/2+.1) for y in (-D/2-.1,D/2+.1) for z in (-.17,H+.05)]
cam.data.ortho_scale=2.16*max(max(abs(p.x),abs(p.y)*4/3) for p in corners)
s.render.filepath=os.path.abspath('room.png')
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('room.blend'))
b.ops.render.render(write_still=True)
