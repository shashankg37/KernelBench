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
 p.wait_for_timeout(500)
 p.get_by_role('button',name='Create optimization',exact=True).click()
 p.wait_for_timeout(700)
 assert '/workbench/candidates?run=' in p.url
 assert posts[-1][1]['shapes']==[{'shape':[1024]},{'shape':[4096]}]
 assert p.locator('#workbench-navigation button').count()==4
 assert p.locator('h1').inner_text()==current['spec']['operator_id']
 p.get_by_role('button',name='Generate candidates',exact=True).click()
 p.wait_for_timeout(300)
 assert 'Generation unavailable' in p.locator('#status').inner_text()
 p.get_by_role('button',name='Generate candidates',exact=True).click()
 p.wait_for_timeout(300)
 assert posts[-1][1]=={'round_index':0}
 p.get_by_role('button',name='Test candidates on GPU',exact=True).click()
 p.wait_for_timeout(300)
 assert 'failed' in p.locator('#status').inner_text()
 p.get_by_role('button',name='Test candidates on GPU',exact=True).click()
 p.wait_for_timeout(300)
 assert p.get_by_role('button',name='Review best candidate',exact=True).is_visible()
 p.get_by_role('button',name='Review best candidate',exact=True).click()
 p.locator('input[name=reviewer]').fill('Beginner QA')
 p.get_by_role('button',name='Record decision',exact=True).click()
 p.wait_for_timeout(300)
 assert posts[-1][1]['decision']=='approve'
 assert p.get_by_role('button',name='View approved result',exact=True).is_visible()
 p.get_by_role('button',name='Source code',exact=True).click()
 assert p.locator('.source-comparison').is_visible()
 p.get_by_role('button',name='Activity & evidence',exact=True).click()
 assert p.locator('#run-activity').is_visible()
 p.get_by_role('button',name='Advanced tools',exact=True).click()
 assert p.get_by_role('link',name='Open full Workspace').is_visible()
 assert p.locator('#candidate-form').count()==1
 p.goto('http://localhost/workbench/evaluation?run='+current['run_id'],wait_until='domcontentloaded')
 p.wait_for_timeout(500)
 assert p.get_by_role('button',name='View approved result',exact=True).is_visible()
 for w in [1440,768,375]:
  p.set_viewport_size({'width':w,'height':900})
  p.wait_for_timeout(200)
  assert p.evaluate('document.documentElement.scrollWidth')<=w
  p.screenshot(path=d/('unified-'+str(w)+'.png'),full_page=True)
 assert not errors,errors
 print('PASS create, generation failure and retry, GPU failure and retry, approval, source, evidence, advanced tools, legacy URL, four-link navigation and three viewport sizes.')
