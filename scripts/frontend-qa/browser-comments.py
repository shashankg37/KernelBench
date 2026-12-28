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
 p=b.new_page(viewport={'width':1903,'height':1023})
 p.route('**/*',serve)
 p.goto('http://localhost/workbench/setup',wait_until='domcontentloaded')
 for delay in [0,200,800]:
  p.wait_for_timeout(delay)
  assert p.locator('#workbench-navigation .nav-text').first.is_visible()
  assert p.locator('.workbench-sidebar').evaluate('(e)=>e.getBoundingClientRect().width')==240
 assert p.locator('select').count()==0
 assert p.locator('.navigation-toggle,.sidebar-run-picker').count()==0
 heights=p.evaluate('()=>[document.querySelector(".setup-code-column>.mac-terminal").getBoundingClientRect().height,document.querySelector(".setup-options").getBoundingClientRect().height]')
 assert abs(heights[0]-heights[1])<2,heights
 p.screenshot(path=d/'comment-fixes-desktop.png',full_page=True)
 p.locator('.shape-builder .kb-dropdown-trigger').click()
 p.get_by_role('menuitemradio',name='32 × 64 and 128 × 256 matrices',exact=True).click()
 assert p.locator('input[name=shapes]').input_value()=='[[32, 64], [128, 256]]'
 p.set_viewport_size({'width':375,'height':900})
 p.wait_for_timeout(200)
 p.wait_for_function('document.querySelector(".workbench-sidebar").getBoundingClientRect().width === 56')
 assert p.evaluate('document.documentElement.scrollWidth')==375
 p.screenshot(path=d/'comment-fixes-mobile.png',full_page=True)
 print('PASS stable navigation labels and width, removed menu and run selector, custom shapes dropdown, matching panel heights, mobile overflow.')
