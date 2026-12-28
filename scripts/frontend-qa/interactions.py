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
 p=b.new_page()
 p.route('**/*',serve)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 def go(a):
  p.goto('http://localhost/workbench/'+a+'?run='+x['run_id'],wait_until='domcontentloaded')
  p.wait_for_timeout(650)
 go('candidates')
 p.locator('.candidate-selector button').nth(4).click()
 assert p.locator('.candidate-detail h3').first.inner_text().endswith('Candidate 2')
 assert p.locator('.navigation-toggle').count()==0
 assert p.locator('#workbench-navigation .nav-text').first.is_visible()
 go('evaluation')
 p.get_by_role('button',name='Inspect',exact=True).first.click()
 assert p.locator('.candidate-selector button[aria-pressed=true]').count()==1
 p.get_by_role('button',name='Approve',exact=True).click()
 assert p.locator('#review-dialog').is_visible()
 p.locator('#review-cancel').click()
 assert not p.locator('#review-dialog').is_visible()
 go('replay')
 p.get_by_role('button',name='Next',exact=True).click()
 assert p.locator('#events h2').inner_text()==x['events'][1]['event_type'].replace('.',' ').replace('_',' ')
 p.get_by_role('button',name='Play',exact=True).click()
 p.wait_for_timeout(1700)
 p.get_by_role('button',name='Pause',exact=True).click()
 assert p.locator('#events h2').inner_text()==x['events'][2]['event_type'].replace('.',' ').replace('_',' ')
 go('setup')
 p.locator('.setup-topbar .kb-dropdown-trigger').first.click()
 p.get_by_role('menuitemradio',name='Softmax',exact=True).click()
 p.wait_for_timeout(300)
 assert 'torch.softmax' in p.locator('input[name=reference_code]').input_value()
 assert p.locator('input[name=operator_id]').input_value()=='softmax'
 p.locator('.shape-builder .kb-dropdown-trigger').click()
 p.get_by_role('menuitemradio',name='32 × 64 and 128 × 256 matrices',exact=True).click()
 assert p.locator('input[name=shapes]').input_value()=='[[32, 64], [128, 256]]'
 p.set_viewport_size({'width':375,'height':900})
 go('runs')
 assert p.locator('tbody tr').first.evaluate('(e)=>e.getBoundingClientRect().right')<=375
 assert not errors,errors
 print('PASS candidate switching, navigation, leaderboard, review dialog, replay controls, setup examples and shape payload, mobile cards. No runtime errors.')

