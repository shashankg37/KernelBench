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


requests=[]
original_serve=serve
def serve(r):
 u=urlsplit(r.request.url).path
 if '/workbench/editor/' in u:return r.abort()
 if r.request.method=='POST':
  requests.append((u,r.request.post_data_json))
  if u.endswith('/evaluate'):return r.fulfill(status=503,json={'detail':'Test runner unavailable'})
  return r.fulfill(json={})
 return original_serve(r)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge')
 p=b.new_page(viewport={'width':1903,'height':1023})
 p.route('**/*',serve)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto('http://localhost/workbench/candidates?run='+x['run_id'],wait_until='domcontentloaded')
 p.wait_for_timeout(700)
 assert p.locator('#run-summary,#refresh-run,.baseline-details,#evaluation-link,.next-step').count()==0
 assert p.locator('.candidate-grid-item').count()==len(x['candidates'])
 assert p.locator('.candidate-grid').count()==2
 heading=p.locator('.candidates-page>.heading').bounding_box()
 first_round=p.locator('.candidate-round-group>h2').first.bounding_box()
 assert 0<=first_round['y']-(heading['y']+heading['height'])<=20

 assert p.locator('.generation').count()==0
 assert p.locator('.heading #generate-candidates').count()==1
 assert p.locator('.candidate-grid article.candidate').count()==0
 assert 'Latest evaluation:' not in p.locator('#candidates').inner_text()
 editor=p.locator('.candidate-code-column .mac-terminal').first
 reason=p.locator('.candidate-code-column .candidate-intro').first
 assert reason.evaluate('(e)=>getComputedStyle(e).whiteSpace')=='normal'
 assert reason.bounding_box()['y']>=editor.bounding_box()['y']+editor.bounding_box()['height']
 assert p.locator('.candidate-code-column').first.evaluate('(e)=>getComputedStyle(e).backgroundColor')=='rgba(0, 0, 0, 0)'
 toggle=p.get_by_role('button',name='Submit a candidate manually',exact=True)
 assert toggle.get_attribute('aria-expanded')=='false'
 assert not p.locator('#candidate-form').is_visible()
 toggle.click()
 assert toggle.get_attribute('aria-expanded')=='true'
 assert p.locator('#candidate-form').is_visible()
 assert p.locator('#candidate-form').locator('xpath=ancestor::details').count()==0
 cards=p.locator('.candidate-grid').first.locator('.candidate-grid-item')
 rects=[cards.nth(i).bounding_box() for i in range(3)]
 assert max(r['y'] for r in rects)-min(r['y'] for r in rects)<2
 assert rects[0]['x']<rects[1]['x']<rects[2]['x']
 assert p.locator('.candidate-grid .mac-terminal').first.bounding_box()['height']>=390
 for i,c in enumerate(x['candidates']):
  p.locator('.candidate-grid-item').nth(i).get_by_role('button',name='Evaluate on GPU:',exact=False).click()
  p.wait_for_timeout(150)
  assert requests[-1][0].endswith('/candidates/'+c['candidate_id']+'/evaluate')
  assert requests[-1][1]=={}
 p.locator('#candidate-form textarea').fill('def kernel(x):\n    return x')
 p.locator('#candidate-form input[name=strategy_note]').fill('Manual submission test')
 toggle.click()
 assert not p.locator('#candidate-form').is_visible()
 toggle.click()
 assert p.locator('#candidate-form input[name=strategy_note]').input_value()=='Manual submission test'
 p.get_by_role('button',name='Submit candidate',exact=True).click()
 p.wait_for_timeout(200)
 assert requests[-1][0].endswith('/candidates')
 assert requests[-1][1]['strategy_note']=='Manual submission test'
 assert requests[-1][1]['code'].startswith('def kernel')
 p.screenshot(path=d/'candidate-grid-desktop.png',full_page=True)
 p.set_viewport_size({'width':375,'height':900})
 p.wait_for_timeout(200)
 assert p.evaluate('document.documentElement.scrollWidth')==375
 p.screenshot(path=d/'candidate-grid-mobile.png',full_page=True)
 p.goto('http://localhost/workbench/evaluation?run='+x['run_id'],wait_until='domcontentloaded')
 p.wait_for_timeout(500)
 assert p.locator('#refresh-run').count()==0
 assert p.locator('.baseline-details').count()==0
 assert p.locator('.candidate-selector').count()==1
 assert not errors,errors
 print('PASS header generation action, tile-free code editors, bottom strategy notes, removed status line, manual button toggle with preserved input, per-candidate GPU requests, mobile layout and unchanged evaluation.')
