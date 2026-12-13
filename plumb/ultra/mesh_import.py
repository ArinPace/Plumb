"""Import only bounded arrays from the browser. No executable Blender payloads."""
import base64, os
import numpy as np
import bpy
from mathutils import Matrix
from pathlib import Path

def read_details(job,cam):
    details=job.get('details',{})
    images={}
    for key,payload in details.get('textures',{}).items():
        path=Path('study-'+key+'.jpg')
        path.write_bytes(base64.b64decode(payload,validate=True))
        image=bpy.data.images.load(str(path.resolve()))
        image.pack()
        images[key]=image
    mats={}
    def finish(part):
        key=part['key']
        if key in mats:return mats[key]
        m=bpy.data.materials.new(key)
        mats[key]=m
        m.use_nodes=True
        nodes=m.node_tree.nodes
        link=m.node_tree.links.new
        shader=nodes.get('Principled BSDF')
        inputs=shader.inputs
        inputs['Base Color'].default_value=(*part['c'],1)
        inputs['Roughness'].default_value=part['r']
        inputs['Metallic'].default_value=part['metal']
        inputs['Emission Color'].default_value=(*part.get('glow',[0,0,0]),1)
        inputs['Emission Strength'].default_value=1
        if key in images:
            tex=nodes.new('ShaderNodeTexImage')
            tex.image=images[key]
            tex.location=(-740,360)
            tex.extension='MIRROR'
            if key in ('glass','screen'):
                em=nodes.new('ShaderNodeEmission')
                em.inputs['Strength'].default_value=1.29 if key=='glass' else .94
                link(tex.outputs[0],em.inputs['Color'])
                link(em.outputs[0],nodes.get('Material Output').inputs[0])
            else:
                link(tex.outputs[0],inputs['Base Color'])
                bump=nodes.new('ShaderNodeBump')
                bump.inputs['Strength'].default_value=.29
                bump.inputs['Distance'].default_value=.0012
                link(tex.outputs[0],bump.inputs['Height'])
                link(bump.outputs[0],inputs['Normal'])
                if key in ('leather','suede','weave'):
                    noise=nodes.new('ShaderNodeTexNoise')
                    noise.inputs['Scale'].default_value=480 if key=='weave' else 340
                    noise.inputs['Detail'].default_value=2.8
                    link(nodes.new('ShaderNodeTexCoord').outputs['Object'],noise.inputs[0])
                    grain=nodes.new('ShaderNodeBump')
                    grain.inputs['Distance'].default_value=.00054
                    grain.inputs['Strength'].default_value=.33
                    link(noise.outputs['Fac'],grain.inputs['Height'])
                    link(bump.outputs['Normal'],grain.inputs['Normal'])
                    link(grain.outputs['Normal'],inputs['Normal'])
                    inputs['Sheen Weight'].default_value=.14 if key=='leather' else .29
                    if key=='leather':inputs['Coat Weight'].default_value=.085
        return m
    swap=Matrix.Rotation(np.pi/2,4,'X')
    sides={'front':(1,1),'back':(1,-1),'left':(0,-1),'right':(0,1)}
    def array(text,fmt,cols):
        data=np.frombuffer(base64.b64decode(text,validate=True),dtype=fmt).reshape(-1,cols)
        if not np.isfinite(data).all():raise ValueError('Invalid mesh values')
        return data
    count=0
    for part in details.get('meshes',[]):
        if part['wall']!='free':
            axis,side=sides[part['wall']]
            if side*cam[axis]>job['dims'][axis]/2:continue
        verts=array(part['positions'],'<f4',3)
        normals=array(part['normal'],'<f4',3)
        count+=len(verts)
        if count>650000 or len(verts)!=len(normals) or np.abs(verts).max()>60:raise ValueError('Invalid vertices')
        faces=array(part['faces'],'<u4',3) if part['faces'] else np.arange(len(verts),dtype=np.uint32).reshape(-1,3)
        if faces.max()>=len(verts):raise ValueError('Invalid index')
        mesh=bpy.data.meshes.new(part['key'])
        mesh.from_pydata(verts.tolist(),[],faces.tolist())
        mesh.update()
        if part['uv']:
            uv=array(part['uv'],'<f4',2)
            if len(uv)!=len(verts):raise ValueError('Invalid UVs')
            mesh.uv_layers.new().data.foreach_set('uv',uv[faces.ravel()].ravel())
        mesh.polygons.foreach_set('use_smooth',np.ones(len(faces),dtype=bool))
        mesh.normals_split_custom_set_from_vertices(normals.tolist())
        ob=bpy.data.objects.new(part['key'],mesh)
        bpy.context.collection.objects.link(ob)
        ob.matrix_world=swap@Matrix(np.array(part['matrix']).reshape(4,4).T.tolist())
        ob.data.materials.append(finish(part))
        # The projected exterior is a backplate. The window light and
        # shadow casters are separate, to avoid double-counting exposure.
        if not part.get('casts', True):ob.visible_shadow=False
        if part['key']=='glass':
            ob.visible_shadow=False
            ob.visible_diffuse=False
            ob.visible_glossy=False
    print('Detail vertices',count,'textures',list(images))
