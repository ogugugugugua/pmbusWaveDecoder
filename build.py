from pathlib import Path
import json,base64,os,subprocess,sys
base=Path(__file__).resolve().parent
os.chdir(base)
out=base/'dist'
out.mkdir(exist_ok=True)
demos=[]
fixtures=base/'tests/fixtures'
for item in json.loads((fixtures/'truth.json').read_text(encoding='utf-8'))[:10]:
    f=fixtures/item['file']
    mime='png' if f.suffix=='.png' else 'jpeg'
    d={k:item[k] for k in ['name','form','speed','file']}
    d['url']=f'data:image/{mime};base64,'+base64.b64encode(f.read_bytes()).decode()
    demos.append(d)
src=base/'src'
code='const demos='+json.dumps(demos,ensure_ascii=False)+';\n'+';\n'.join((src/f).read_text(encoding='utf-8') for f in ['geometry.js','vision.js','protocol.js','features.js','app.js'])
page=(src/'index.html').read_text(encoding='utf-8').replace('/*CODE*/',code).replace('/*STYLE*/',(src/'style.css').read_text(encoding='utf-8'))
(out/'PMBus.html').write_text(page,encoding='utf-8')
if '--win' in sys.argv:
    subprocess.run([sys.executable,'-m','ziglang','rc','/fo','dist/app.res','win/app.rc'],check=True)
    subprocess.run([sys.executable,'-m','ziglang','cc','-target','x86_64-windows-gnu','-O2','-s','-municode','-Wl,--subsystem,windows','win/main.c','dist/app.res','-lshlwapi','-lshell32','-ladvapi32','-luser32','-o','dist/PMBus.exe'],check=True)
