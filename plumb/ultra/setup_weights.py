"""Fetch only the two public networks; verify their contents before use."""
import hashlib
from pathlib import Path
from urllib.request import urlopen
root=Path(__file__).resolve().parent/'weights'
root.mkdir(exist_ok=True)
for repo,name,digest in [
    ('HugoTini/DeepBump','deepbump256.onnx','3a2ababc5fa652b19040a0f3d639b71826368e52ad805cf70ffb0e7c96a54d67'),
    ('Saafke/FSRCNN_Tensorflow','models/FSRCNN_x3.pb','efd38655a815908c6c8954db6052f128e76a735f1de657894c477d0dc0b64481')
]:
    path=root/Path(name).name
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest()==digest:continue
    with urlopen(f'https://raw.githubusercontent.com/{repo}/master/{name}',timeout=90) as response:
        data=response.read(32000000)
    if hashlib.sha256(data).hexdigest()!=digest:raise ValueError('Unexpected model checksum: '+name)
    path.write_bytes(data)
    print(path.name,'verified')
