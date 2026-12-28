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
 p.mouse.move(800,80)
 p.wait_for_timeout(350)
 rail=p.locator('.workbench-sidebar')
 logo=p.locator('.sidebar-logo-full')
 mark=p.locator('.sidebar-logo-mark')
 text=p.locator('.sidebar-signout .nav-text')
 def opacity(locator):return locator.evaluate('(e)=>Number(getComputedStyle(e).opacity)')
 assert abs(rail.bounding_box()['width']-64)<1
 assert opacity(logo)==0 and opacity(text)==0 and opacity(mark)==1
 before=p.locator('main').bounding_box()['x']
 rail.hover()
 p.wait_for_timeout(350)
 assert abs(rail.bounding_box()['width']-280)<1
 assert opacity(logo)==1 and opacity(text)==1 and opacity(mark)==0
 assert p.locator('#workbench-navigation .nav-text').first.evaluate('(e)=>getComputedStyle(e).opacity')=='1'
 assert abs(p.locator('main').bounding_box()['x']-before)<1
 p.screenshot(path=d/'sidebar-expanded.png',full_page=True)
 p.mouse.move(800,80)
 p.wait_for_timeout(350)
 assert abs(rail.bounding_box()['width']-64)<1
 assert opacity(logo)==0 and opacity(text)==0 and opacity(mark)==1
 p.screenshot(path=d/'sidebar-collapsed.png',full_page=True)
 p.locator('.sidebar-signout').focus()
 p.wait_for_timeout(350)
 assert abs(rail.bounding_box()['width']-280)<1
 assert opacity(text)==1 and opacity(logo)==1
 p.emulate_media(reduced_motion='reduce')
 assert rail.evaluate('(e)=>getComputedStyle(e).transitionDuration')=='0s'
 p.set_viewport_size({'width':375,'height':900})
 p.locator('.sidebar-signout').evaluate('(e)=>e.blur()')
 p.mouse.move(350,10)
 p.wait_for_timeout(200)
 assert p.evaluate('document.documentElement.scrollWidth')==375
 print('PASS collapsed icons, hover reveal of branding/navigation/sign out, collapse after exit, stable content position, keyboard expansion, reduced motion and mobile overflow.')
