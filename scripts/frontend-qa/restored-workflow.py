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


import copy
fixture=copy.deepcopy(x)
current=copy.deepcopy(x)
current['candidates']=[]
current['approvals']=[]
fail_generate=True
fail_evaluate=True
posts=[]
base_serve=serve
def serve(r):
 global fail_generate,fail_evaluate,current
 u=urlsplit(r.request.url).path
 if u=='/api/ready':return r.fulfill(json={'checks':{'http_generation':{'configured':True}}})
 if u=='/api/runs/'+current['run_id'] and r.request.method=='GET':return r.fulfill(json=current)
 if r.request.method=='POST':
  body=r.request.post_data_json
  posts.append((u,body))
  if u=='/api/runs':return r.fulfill(json=current)
  if u.endswith('/generate'):
   if fail_generate:
    fail_generate=False
    return r.fulfill(status=503,json={'detail':'Generation unavailable. Retry.'})
   candidate=copy.deepcopy(fixture['candidates'][0])
   candidate['evaluations']=[]
   current['candidates']=[candidate]
   return r.fulfill(json=current)
  if u.endswith('/evaluate'):
   if fail_evaluate:
    fail_evaluate=False
    return r.fulfill(status=503,json={'detail':'GPU unavailable. Retry.'})
   current['candidates'][0]['evaluations']=copy.deepcopy(fixture['candidates'][3]['evaluations'])
   return r.fulfill(json={})
  if u.endswith('/approval'):
   current['approvals'].append(body)
   return r.fulfill(json={})
 return base_serve(r)

with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge')
 p=b.new_page(viewport={'width':1440,'height':900})
 p.route('**/*',serve)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto('http://localhost/workbench/setup',wait_until='domcontentloaded')
 p.wait_for_timeout(600)
 p.get_by_role('button',name='Create optimization',exact=True).click()
 p.wait_for_timeout(700)
 assert '/workbench/candidates?run=' in p.url
 assert posts[-1][1]['shapes']==[{'shape':[1024]},{'shape':[4096]}]
 assert p.locator('#workbench-navigation button').count()==6
 assert p.locator('h1').inner_text()=='Candidates & review'
 p.get_by_role('button',name='Generate 3 candidates',exact=True).click()
 p.wait_for_timeout(300)
 assert 'Generation unavailable' in p.locator('#status').inner_text()
 p.get_by_role('button',name='Generate 3 candidates',exact=True).click()
 p.wait_for_timeout(300)
 assert posts[-1][1]=={'round_index':0}
 p.get_by_role('button',name='Evaluate on GPU:',exact=False).click()
 p.wait_for_timeout(300)
 assert 'GPU unavailable' in p.locator('#status').inner_text()
 p.get_by_role('button',name='Evaluate on GPU:',exact=False).click()
 p.wait_for_timeout(300)
 p.locator('.run-view-tabs').get_by_role('link',name='Evaluation & Benchmarks').click()
 p.wait_for_timeout(600)
 p.screenshot(path=d/'restored-evaluation.png',full_page=True)
 assert '/workbench/evaluation?run='+current['run_id'] in p.url
 assert p.locator('h1').inner_text()=='Evaluation & benchmarks'
 p.get_by_role('button',name='Approve',exact=True).click()
 p.locator('input[name=reviewer]').fill('Restoration QA')
 p.get_by_role('button',name='Record decision',exact=True).click()
 p.wait_for_timeout(300)
 assert posts[-1][1]['decision']=='approve'
 assert 'Approved' in p.locator('.verdict-summary').inner_text()
 p.get_by_role('button',name='Compare with PyTorch baseline',exact=True).click()
 assert p.locator('.source-comparison').is_visible()
 for w in [1440,768,375]:
  p.set_viewport_size({'width':w,'height':900})
  p.wait_for_timeout(200)
  assert p.evaluate('document.documentElement.scrollWidth')<=w
 p.set_viewport_size({'width':1440,'height':900})
 p.mouse.move(20,100)
 p.wait_for_timeout(300)
 p.locator('#workbench-navigation').get_by_role('button',name='Workspace',exact=True).click()
 p.wait_for_timeout(600)
 assert '/workbench/studio?run='+current['run_id'] in p.url
 p.goto('http://localhost/workbench/',wait_until='domcontentloaded')
 p.wait_for_timeout(500)
 assert p.locator('.metrics').is_visible()
 assert p.locator('.overview-grid').is_visible()
 assert p.locator('.overview-details').count()==0
 p.screenshot(path=d/'restored-overview.png',full_page=True)
 assert not errors,errors
 print('PASS restored Overview, grouped candidate/evaluation tabs, Workspace navigation, run context, generation retry, GPU retry, approval, source comparison and responsive evaluation.')
