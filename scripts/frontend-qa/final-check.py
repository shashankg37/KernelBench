from playwright.sync_api import sync_playwright
import runpy,json,os
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image
d=Path(os.environ['TEMP'])/'kbqa'
x=json.load(open('artifacts/model-flow-run.json'))
overview=runpy.run_path('backend/kernelbench/overview.py')['summarize']([x],{'rules':[]})
def serve(r):
 u=urlsplit(r.request.url).path
 if u.startswith('/api/'):
  return r.fulfill(json={'overview':overview,'playbook':{'rules':[]},'replay':{'events':x['events']},x['run_id']:x}.get(u.split('/')[-1],{}))
 f=Path(u.lstrip('/'))
 if f.is_dir(): f=f/'index.html'
 elif not f.suffix:f=f.with_suffix('.html')
 if f.is_file() and f.resolve().is_relative_to(Path.cwd()):return r.fulfill(path=f,**({'content_type':'text/javascript'} if f.suffix=='.js' else {}))
 r.abort()

with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge')
 p=b.new_page(viewport={'width':375,'height':900})
 p.route('**/*',serve)
 p.goto('http://localhost/workbench/studio?run='+x['run_id'],wait_until='domcontentloaded')
 p.wait_for_timeout(1000)
 p.locator('.mobile-file-picker .kb-dropdown-trigger').click()
 p.get_by_role('menuitemradio',name='evidence.json',exact=True).click()
 assert p.locator('#active-file-name').inner_text()=='evidence.json'
 assert p.locator('.activity-rail').is_hidden()
 p.screenshot(path=d/'final-workspace.png',full_page=True)
 p.goto('http://localhost/workbench/evaluation?run='+x['run_id'],wait_until='domcontentloaded')
 p.wait_for_timeout(700)
 p.get_by_role('button',name='Source code',exact=True).click()
 assert p.locator('.source-comparison').is_visible()
 p.get_by_role('button',name='Results',exact=True).click()
 p.get_by_text('Benchmark charts and report',exact=True).click()
 with p.expect_download() as download:
  p.get_by_role('button',name='Export benchmark report',exact=True).click()
 assert download.value.suggested_filename=='benchmark-report.json'
 print('PASS mobile workspace file selection, comparison panel and benchmark export.')
