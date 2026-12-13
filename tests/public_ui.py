"""Offline replay of five calibration projects and selected raw public images."""
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import os, sys, tempfile, zipfile

root = Path(__file__).resolve().parents[1]
# These assertions are on rendered UI tokens, not on Node's intermediate data.
expected = {
    'projects/000': 'ACK STOP',
    'projects/001': 'NACK STOP',
    'projects/026': 'START ADDR 0x0B W NACK STOP',
    'projects/351': 'START ADDR 0x1A W NACK STOP',
    'projects/593': 'START ADDR 0x19 W ACK',
    'images/275': 'START ADDR 0x47 W ACK',
    'images/276': 'START ADDR 0x47 W ACK? STOP',
    'images/010': 'START ADDR 0x0B W NACK STOP',
    'images/027': 'START ADDR 0x0B W ACK',
    'images/151': 'START ADDR 0x50 W ACK CMD 0x00 ACK DATA 0x00 ACK',
    'images/152': 'START ADDR 0x50 W ACK CMD 0x00 ACK DATA 0x08 ACK',
    'images/264': 'START ADDR 0x3E W ACK STOP',
    'images/309': 'START ADDR 0x57 W ACK?',
    'images/610': 'START ADDR 0x20 W ACK?',
}
def main(archive):
    with sync_playwright() as pw, zipfile.ZipFile(archive) as cases, tempfile.TemporaryDirectory() as tmp:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'),args=['--no-sandbox'])
        page = browser.new_page(viewport=dict(width=1366,height=768),offline=True)
        errors, requests = [], []
        page.on("pageerror",lambda err:errors.append(str(err)))
        page.on("request",lambda req: requests.append(req.url[:100]) if req.url.startswith("http") else None)
        page.set_content((root/'dist/PMBus.html').read_text(encoding='utf-8'))
        expect(page.locator('#fileName')).to_contain_text('pec-mismatch')
        for prefix, tokens in expected.items():
            member=next(n for n in cases.namelist() if n.startswith(prefix))
            path=Path(tmp)/Path(member).name
            path.write_bytes(cases.read(member))
            page.set_input_files('#file',path)
            expect(page.locator('#fileName')).to_contain_text(prefix[-3:],timeout=30000)
            if prefix in ('images/151','images/152'):
                # Plain I2C, no PEC. Check display of the first write only.
                page.select_option('#pec','off')
            observed=' '.join(page.locator('#tokens').inner_text().split())
            print(prefix,observed[:110])
            assert observed.startswith(tokens), (member,tokens,observed)
            if prefix=='images/276':
                assert '应答位与 STOP' in page.locator('#issues').inner_text()
            assert not errors and not requests,(errors,requests)
        browser.close()
        print('Replayed',len(expected),'public inputs offline')
if __name__=='__main__':
    main(sys.argv[1])
