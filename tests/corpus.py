"""Offline public-corpus benchmark. Accepts the unpacked image directory."""
import json,hashlib,sys,subprocess,tempfile
from pathlib import Path
from PIL import Image
base=Path(__file__).resolve().parent
root=Path(sys.argv[1])
with tempfile.TemporaryDirectory() as buf:
    for row in json.loads((base/'sources.json').read_text(encoding='utf-8')):
        stem=row['url'].split('/')[-1]
        f=root/(str(row['key']).zfill(3)+'-'+stem)
        if not f.exists():f=root/stem
        if not f.exists():continue
        if hashlib.sha256(f.read_bytes()).hexdigest()!=row['sha256']:raise ValueError(str(f))
        with Image.open(f) as im:
            if im.size!=(row['w'],row['h']):raise ValueError(str(f))
            (Path(buf)/str(row['key'])).write_bytes(im.convert('RGBA').tobytes())
    subprocess.run(['node',base/'public.js',buf],check=True)
