from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import zipfile
d=Path(__file__).resolve().parent
z=zipfile.ZipFile(d.parent/'PMBus-public-cases.zip')
h=zipfile.ZipFile(d.parent/'PMBus-Windows-x64.zip').read('PMBus.html')
assert h in (d.parent/'PMBus.exe').read_bytes()
print('HTML identical to EXE resource')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 p=b.new_page(offline=True,viewport={'width':1366,'height':850})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('request',lambda r:errors.append(r.url) if r.url.startswith('http') else None)
 p.set_content(h.decode())
 def save(k,token):
  expect(p.locator('#tokens')).to_contain_text(token)
  p.wait_for_timeout(300)
  print(k,' '.join(p.inner_text('#tokens').split()),p.inner_text('#quality'),p.inner_text('#issues')[:90])
  p.screenshot(path=d/(k+'.png'),full_page=True)
 expect(p.locator('#issues')).to_contain_text('0xCA')
 save('pec','0xCE')
 p.locator('#tokens .item').nth(5).locator('button').first.click()
 p.locator('#details button').nth(5).click()
 expect(p.locator("#issues")).to_contain_text("PEC 无法验证")
 save("unknown","0x??")
 p.locator("#details button").nth(5).click()
 expect(p.locator('#issues')).to_contain_text('校验通过')
 p.click('#fit')
 save('corrected','0xCA')
 for k,t in [('275','ACK'),('276','ACK?'),('010','NACK'),('027','ACK')]:
  name=next(n for n in z.namelist() if n.startswith('images/'+k+'-'))
  p.set_input_files('#file',dict(name=k+'.png',mimeType='image/png',buffer=z.read(name)))
  expect(p.locator('#fileName')).to_have_text(k+'.png')
  save(k,t)
  if k=='276':
   p.select_option('#event','ACK?')
   save('zoom','ACK?')
 print('Page errors and external requests',errors)
 assert not errors
 b.close()
