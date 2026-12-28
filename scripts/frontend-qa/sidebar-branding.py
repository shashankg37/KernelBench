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
 p.goto('http://localhost/workbench/',wait_until='domcontentloaded')
 p.wait_for_timeout(800)
 logo=p.locator('.sidebar-logo-full')
 signout=p.locator('.sidebar-signout .nav-text')
 def visible():
  assert logo.is_visible()
  assert signout.is_visible()
  assert logo.evaluate('(e)=>getComputedStyle(e).opacity')=='1'
  assert signout.evaluate('(e)=>getComputedStyle(e).opacity')=='1'
  assert logo.evaluate('(e)=>e.complete && e.naturalWidth>0')
 visible()
 p.locator('.workbench-sidebar').hover()
 p.wait_for_timeout(250)
 visible()
 assert logo.evaluate('(e)=>getComputedStyle(e).transform')!='none'
 p.locator('h1').hover()
 p.wait_for_timeout(250)
 visible()
 p.locator('.sidebar-signout').focus()
 visible()
 p.screenshot(path=d/'branding-hover-fixed.png',full_page=True)
 p.emulate_media(reduced_motion='reduce')
 assert logo.evaluate('(e)=>getComputedStyle(e).transitionDuration')=='0s'
 print('PASS wordmark and Sign out visibility before, during and after hover, keyboard focus and reduced motion.')
