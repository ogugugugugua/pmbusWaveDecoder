from PIL import Image
from pathlib import Path
import subprocess
p=Path(__file__).parent
tmp=[]
try:
    for f in (p/'fixtures').glob('*'):
        if f.suffix in ['.png','.jpg']:
            t=f.with_suffix(f.suffix+'.rgba')
            t.write_bytes(Image.open(f).convert('RGBA').tobytes())
            tmp.append(t)
    subprocess.run(['node',p/'test.js'],check=True)
finally:
    for t in tmp:t.unlink(missing_ok=True)
