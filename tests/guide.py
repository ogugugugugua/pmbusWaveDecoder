from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'),args=['--no-sandbox'])
 p=b.new_page(offline=True,viewport={'width':1280,'height':800})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.set_content((root/'dist/PMBus.html').read_text(encoding='utf8'))
 expect(p.locator('#issues')).to_contain_text('PEC 不匹配')
 for swap in range(2):
  if swap:p.click('#swap')
  p.click('#plus')
  state=lambda:[p.inner_text(k) for k in ['#scale','#tokens','#quality']]
  old=state()
  p.click('#guideOpen')
  for i in range(7):
   p.locator('#guideTabs button').nth(i).click()
   assert p.evaluate("""()=>['scl','sda'].every((k,j)=>getComputedStyle(document.querySelectorAll('#guideGraph g')[j]).fill===getComputedStyle(document.getElementById(k+'Dot')).backgroundColor)""")
   if not swap and i in (2,4,5):p.locator('#guide').screenshot(path=str(root/'docs'/('guide%d.png'%i)))
  p.keyboard.press('Escape')
  assert old==state()
 assert not errors,errors
 print('14 color checks and view preservation passed')
 b.close()
