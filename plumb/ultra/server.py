"""Single-user loopback server. Only accepts scene values and fixed-size RGBA patches."""
import base64,json,math,os,re,sys,subprocess,tempfile,threading,uuid,shutil
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
BASE=Path(__file__).resolve().parent
HOST='127.0.0.1'
PORT=int(os.environ.get('PLUMB_PORT','5190'))
ROOT=Path(tempfile.mkdtemp(prefix='plumb-ultra-'))
lock=threading.Lock()
jobs={}
def validate(body):
    def nums(a,n,limit=60):
        return isinstance(a,list) and len(a)==n and all(type(x) in (int,float) and math.isfinite(x) and abs(x)<=limit for x in a)
    assert nums(body['direction'],3,1.01) and .96<sum(x*x for x in body['direction'])<1.04
    assert nums(body['dims'],3) and min(body['dims'])>.2
    assert body['light'] in ['front','back','left','right','none']
    assert 0<len(body['parts'])<=2000
    assert len(body['walls'])==len(body['parts']) and all(w in ['front','back','left','right'] for w in body['walls'])
    assert isinstance(body['wood'],bool)
    for m,x,d,c in body['parts']:
        assert m in ('frame','glass','wall','floor','trim','solid')
        assert nums(x,3) and nums(d,3) and min(d)>0 and nums(c,3,1) and min(c)>=0
    assert body['maps'] and set(body['maps']) <= {'floor','wall'}
    for sample in body['maps'].values():
        assert .1<=sample['size']<=2 and isinstance(sample['crosswise'],bool)
        assert len(base64.b64decode(sample['rgba'],validate=True))==256*256*4
    lamps=body.get('lamps',[])
    assert isinstance(lamps,list) and len(lamps)<=64
    for light in lamps:
        assert nums([light['x'],light['y'],light['height']],3) and 0<light['height']<=15
        assert 0<=light['ambientLumens']<=2000 and 0<=light['downLumens']<=2000
        assert .2<=light['angle']<=1.5 and re.fullmatch(r'#[a-fA-F0-9]{6}',light['color'])
    details=body.get('details',{})
    meshes=details.get('meshes',[])
    assert len(meshes)<1800
    for mesh in meshes:
        assert mesh['wall'] in ('free','front','back','left','right')
        assert nums(mesh['matrix'],16) and nums(mesh['c'],3,1) and 0<=mesh['r']<=1 and 0<=mesh['metal']<=1
        assert nums(mesh.get('glow',[0,0,0]),3,20)
        assert isinstance(mesh['key'],str) and len(mesh['key'])<80
        assert all(isinstance(mesh[k],str) for k in ('positions','faces','normal','uv'))
    for key,data in details.get('textures',{}).items():
        assert key in ('screen','glass','weave','veneer','leather','birch','suede') or re.fullmatch(r'product-[0-9]+',key)
        assert len(data)<3000000 and base64.b64decode(data,validate=True).startswith(b'\xff\xd8')
def run(key,folder):
    try:
        for script,stage in [('materials','Generating AI materials'),('render','Tracing light on GPU')]:
            jobs[key]=stage
            with open(folder/(script+'.log'),'w') as log:
                for attempt in range(2):
                    worker=subprocess.run([sys.executable,'-u',str(BASE/(script+'.py'))],cwd=folder,
                                          stdout=log,stderr=subprocess.STDOUT,timeout=1200)
                    if script=='render' and worker.returncode==-6 and not attempt:
                        jobs[key]='Retrying GPU initialization'
                        continue
                    worker.check_returncode()
                    break
        jobs[key]='Ready'
    except Exception as exc:
        print(key,exc,flush=True)
        jobs[key]='Failed'
    finally:
        lock.release()
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw):super().__init__(*a,directory=str(BASE.parent/'dist'),**kw)
    def reply(self,v,status=200):
        data=json.dumps(v).encode()
        self.send_response(status);self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(data)))
        self.end_headers();self.wfile.write(data)
    def local(self):return self.headers.get('Host') in (f'{HOST}:{PORT}',f'localhost:{PORT}')
    def do_POST(self):
        if not self.local() or self.headers.get('Origin')!='http://'+self.headers['Host'] or self.path!='/ultra' or self.headers.get('Content-Type')!='application/json':
            return self.send_error(403)
        try:
            n=int(self.headers['Content-Length'])
            if not 0<n<36000000:raise ValueError()
            body=json.loads(self.rfile.read(n))
            validate(body)
        except Exception:return self.reply({'error':'Invalid room or missing surface samples.'},400)
        if not lock.acquire(False):return self.reply({'error':'The GPU is busy. Try again after this render.'},409)
        key=uuid.uuid4().hex
        try:
            folder=ROOT/key;folder.mkdir()
            (folder/'input.json').write_text(json.dumps(body))
            jobs[key]='Queued'
            threading.Thread(target=run,args=(key,folder),daemon=True).start()
        except Exception:
            lock.release();raise
        self.reply({'key':key})
    def do_GET(self):
        if not self.local():return self.send_error(403)
        path=urlsplit(self.path).path
        if path=='/ultra/health':return self.reply({'online':True})
        if not path.startswith('/ultra/'):return super().do_GET()
        m=re.fullmatch(r'/ultra/([a-f0-9]{32})/(status|room.png|room.blend|maps.zip|(?:floor|wall)-(?:color|normal|rough).png)',path)
        if not m or m[1] not in jobs:return self.send_error(404)
        key,name=m.groups()
        if name=='status':return self.reply({'stage':jobs[key]})
        f=ROOT/key/name
        if not f.is_file():return self.send_error(404)
        self.send_response(200);self.send_header('Content-Type','image/png' if name.endswith('.png') else 'application/octet-stream')
        self.send_header('Content-Length',str(f.stat().st_size));self.send_header('Cache-Control','private, no-store');self.end_headers()
        with open(f,'rb') as stream:shutil.copyfileobj(stream,self.wfile)
if __name__=='__main__':
    if not __debug__:raise RuntimeError('Run without -O to enforce input validation')
    print('Local job directory',ROOT,flush=True)
    try:ThreadingHTTPServer((HOST,PORT),Handler).serve_forever()
    finally:shutil.rmtree(ROOT,ignore_errors=True)
