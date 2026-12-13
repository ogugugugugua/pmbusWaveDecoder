from playwright.sync_api import sync_playwright,expect
from pathlib import Path
root=Path(__file__).resolve().parents[1]
import os
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport=dict(width=1440,height=900),accept_downloads=True,offline=True)
    errors=[];requests=[]
    page.on("pageerror",lambda err:errors.append(str(err)))
    page.on("request",lambda r: requests.append(r.url[:100]) if r.url.startswith("http") else None)
    page.set_content((root/'dist/PMBus.html').read_text())
    page.wait_for_timeout(700)
    print(errors,page.locator('body').inner_text()[:700])
    page.screenshot(path=str(root/'docs/screen.png'),full_page=True)
    for i in range(10):
        page.select_option('#examples',str(i))
        page.wait_for_function('i=>document.getElementById("fileName").textContent===demos[i].file',arg=i)
        print(i,page.locator('#quality').inner_text(),page.locator('#issues').inner_text()[:100])
    print(errors,requests)
    assert not errors and not requests
    def demo(i):
        page.select_option('#examples',str(i))
        page.wait_for_function('i=>document.getElementById("fileName").textContent===demos[i].file',arg=i)
    demo(1)
    assert "正常结束" in page.inner_text('#issues')
    page.select_option('#event','Sr')
    assert page.inner_text('#counter')=='1 / 1'
    page.click('#fit')
    demo(5)
    page.select_option('#event','edges')
    page.click('#next')
    assert '2 / 6' in page.inner_text('#counter')
    page.select_option('#tx','2')
    assert page.input_value('#tx')=='2'
    demo(4)
    page.click('#find summary')
    page.fill('#prior','21 34')
    page.click('#match')
    assert '精确匹配' in page.inner_text('#hits')
    assert page.locator('#partial select option').count()==9
    page.click('#find summary')
    demo(0)
    def point(expr):
        return page.evaluate('()=>{let b=plot.getBoundingClientRect();return [b.x+ox+ratio*('+expr+'),b.y+b.height/2]}')
    page.click('[data-mode=anchor]')
    page.mouse.click(*point('vis.bits[8].x'))
    assert page.evaluate('settings.anchor.bit')==8
    page.click('#undo')
    page.click('[data-mode=ruler]')
    page.mouse.move(*point('vis.bits[0].x'));page.mouse.down()
    page.mouse.move(*point('vis.bits[8].x'),steps=6);page.mouse.up()
    assert abs(page.evaluate('settings.period')-32)<.3
    page.click('[data-mode=ruler]')
    page.click('#auto')
    page.locator('#details button').first.click()
    assert '1 修正' in page.inner_text('#quality')
    import tempfile
    with tempfile.TemporaryDirectory() as tempdir:
        with page.expect_download(timeout=5000) as dl:
            page.click('#save')
        f=Path(tempdir)/'test.pmbus'
        dl.value.save_as(f)
        demo(2)
        page.set_input_files('#file',f)
        expect(page.locator("#quality")).to_contain_text("1 修正")
        assert 'pec-mismatch' in page.inner_text('#fileName')
    page.set_input_files('#file',root/'tests/fixtures/read.png')
    expect(page.locator("#fileName")).to_have_text("read.png")
    assert '正常结束' in page.inner_text('#issues')
    page.click('#swap');page.click('#undo')
    assert '正常结束' in page.inner_text('#issues')
    for w,h in [(1366,768),(1024,768),(1920,1080)]:
        page.set_viewport_size(dict(width=w,height=h));page.wait_for_timeout(120)
        assert page.evaluate('document.body.scrollWidth <= innerWidth')
    print('Navigation, alignment, scan, ruler, edits, project, local input, resize OK',errors,requests)
    assert not errors and not requests
    import json
    from PIL import Image
    page.set_viewport_size(dict(width=1440,height=900))
    demo(1)
    page.click('#pin')
    expect(page.locator('#comparison')).to_contain_text("可见位及事件一致")
    page.click('#dictionary summary')
    page.fill('#exp','-9');page.press('#exp','Tab')
    expect(page.locator('#meaning')).to_contain_text('1 V')
    page.select_option('#semantics','off')
    assert not page.inner_text('#meaning')
    page.select_option('#semantics','on')
    page.set_input_files('#mapFile',root/'commands.example.json')
    expect(page.locator('#mapInfo')).to_contain_text("5 条")
    page.set_input_files('#mapFile',dict(name='bad.json',mimeType='application/json',buffer=b'{"0xD0":{}}'))
    expect(page.locator('#toast')).to_contain_text("加载命令表失败")
    assert '5 条' in page.inner_text('#mapInfo')
    demo(0)
    expect(page.locator('#comparison')).to_contain_text("项不同")
    page.click('#comparison button')
    assert page.evaluate("focusX!=null")
    page.click('#removePin')
    assert page.inner_text('#comparison')==''
    assert '仅供复核' in page.inner_text('#meaning')
    page.click('#resetMap')
    page.click('#dictionary summary')
    page.click('#cal summary')
    page.fill('#time','78.125');page.press('#time','Tab')
    expect(page.locator('#timing')).to_contain_text("400 kHz")
    assert 'tHIGH' in page.inner_text('#measure') and 'ns' in page.inner_text('#measure')
    page.fill('#vHigh','3.3');page.fill('#vLow','0');page.press('#vLow','Tab')
    page.click('#fit')
    page.mouse.move(*point('vis.bits[12].x'))
    expect(page.locator('#readout')).to_contain_text('V')
    page.click('#cal summary')
    page.click('[data-mode=quad]')
    page.get_by_text('估计四角',exact=True).click()
    page.get_by_text('重选',exact=True).click()
    page.wait_for_timeout(200)
    def xy(a,b):
        return page.evaluate('([x,y])=>{const r=plot.getBoundingClientRect();return [r.x+ox+ratio*x*img.width,r.y+oy+ratio*y*img.height]}',[a,b])
    for a,b in [(.015,.02),(.985,.03),(.985,.98),(.015,.98)]:
        page.mouse.click(*xy(a,b))
    assert page.evaluate('corners.length')==4
    page.get_by_text('应用校正',exact=True).click()
    expect(page.locator('#size')).to_contain_text("已校正")
    assert page.input_value('#time')==''
    with tempfile.TemporaryDirectory() as tempdir:
        with page.expect_download() as dl:page.click('#save')
        file=Path(tempdir)/'perspective.pmbus'
        dl.value.save_as(file)
        data=json.loads(file.read_text(encoding='utf-8'))
        assert len(data['settings']['quad'])==4
        page.click('#undo')
        expect(page.locator('#size')).not_to_contain_text("已校正")
        page.set_input_files('#file',file)
        expect(page.locator('#size')).to_contain_text("已校正")
        page.click('[data-mode=quad]')
        page.get_by_text('恢复原图',exact=True).click()
        expect(page.locator('#size')).not_to_contain_text("已校正")
        expect(page.locator('#issues')).to_contain_text("PEC 不匹配")
        data['settings']['period']=0
        data['name']='rejected.jpg'
        file.write_text(json.dumps(data),encoding='utf-8')
        page.set_input_files('#file',file)
        expect(page.locator('#toast')).to_contain_text("工程参数无效")
        assert page.inner_text('#fileName')=='pec-mismatch.png'
        for suffix in ['png','bmp','webp']:
            f=Path(tempdir)/('blank.'+suffix)
            Image.new('RGB',(512,300),'white').save(f)
            page.set_input_files('#file',f)
            expect(page.locator('#fileName')).to_have_text(f.name)
            expect(page.locator('#issues')).to_contain_text('未找到可采样时钟')
            assert not page.locator('#next').is_enabled()
            page.click('#auto')
            assert page.locator('#pin').is_disabled()
        page.set_input_files('#file',dict(name='bad.svg',mimeType='image/svg+xml',buffer=b'<svg/>'))
        expect(page.locator('#toast')).to_contain_text("仅支持")
    demo(1)
    page.fill('#address','41');page.press('#address','Tab')
    expect(page.locator('#issues')).to_contain_text('与设定')
    page.fill('#address','40');page.press('#address','Tab')
    expect(page.locator('#issues')).not_to_contain_text('与设定')
    page.select_option('#event','NACK')
    assert page.inner_text('#counter')=='1 / 1'
    page.click('#fit')
    page.click('[data-mode=crop]')
    page.wait_for_timeout(200)
    page.mouse.move(*xy(.015,.04));page.mouse.down()
    page.mouse.move(*xy(.985,.96),steps=4);page.mouse.up()
    assert page.evaluate('settings.roi.length')==4
    page.click('#undo')
    assert page.evaluate('settings.roi==null')
    print('Offline reference, device interpretation, map import, timing, perspective projects, invalid files, empty traces and crop OK',errors,requests)
    assert not errors and not requests
    browser.close()
