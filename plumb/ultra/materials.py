from pathlib import Path
import os,base64,json,zipfile
import numpy as np,cv2,onnxruntime as ort
weights=Path(os.environ.get('PLUMB_WEIGHTS',Path(__file__).parent/'weights'))
sr=cv2.dnn_superres.DnnSuperResImpl_create()
sr.readModel(str(weights/'FSRCNN_x3.pb'));sr.setModel('fsrcnn',3)
opt=ort.SessionOptions();opt.intra_op_num_threads=3
net=ort.InferenceSession(str(weights/'deepbump256.onnx'),opt,providers=['CPUExecutionProvider'])
def normals(color):
    # A mirrored border and overlapping predictions suppress inference seams.
    x=np.pad(color.mean(2,dtype=np.float32)/255,64,mode='reflect')
    result=np.zeros((*x.shape,3),np.float32)
    weight=np.outer(np.hanning(256),np.hanning(256))[:,:,None]
    total=np.zeros((*x.shape,1),np.float32)
    for j in range(0,641,160):
        for i in range(0,641,160):
            tile=np.s_[j:j+256,i:i+256]
            pred=net.run(None,{'input':x[tile][None,None]})[0][0].transpose(1,2,0)
            result[tile]+=weight*pred
            total[tile]+=weight
    v=result[64:-64,64:-64]/total[64:-64,64:-64]*2-1
    v/=np.maximum(np.linalg.norm(v,axis=2,keepdims=True),1e-6)
    return np.clip(127.5*(v+1),0,255).astype('uint8')
with zipfile.ZipFile('maps.zip','w') as archive:
    for kind,s in json.load(open('input.json'))['maps'].items():
        src=np.frombuffer(base64.b64decode(s['rgba']),np.uint8).reshape(256,256,4)
        color=sr.upsample(cv2.cvtColor(src,cv2.COLOR_RGBA2BGR))
        lum=cv2.cvtColor(color,cv2.COLOR_BGR2GRAY).astype('float32')
        rough=np.clip((111 if kind=='floor' else 207)-1.5*(lum-cv2.GaussianBlur(lum,(0,0),11)),60,240).astype('uint8')
        for suffix,data in [('color',color),('normal',normals(color)[:,:,::-1]),('rough',rough)]:
            name=kind+'-'+suffix+'.png'
            if not cv2.imwrite(name,data):raise IOError(name)
            archive.write(name)
        print(kind,'FSRCNN and DeepBump complete',flush=True)
