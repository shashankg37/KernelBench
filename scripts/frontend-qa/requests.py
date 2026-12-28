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

posts=[]
fail=True
original=serve
def serve(r):
 global fail
 u=urlsplit(r.request.url).path
 if r.request.method=='POST':
  posts.append((u,r.request.post_data_json))
  if fail:return r.fulfill(status=503,json={'detail':'Runner unavailable. Retry evaluation.'})
  if u.endswith('/approval'):
   x['approvals'].append(dict(r.request.post_data_json))
  return r.fulfill(json={})
 return original(r)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge')
 p=b.new_page()
 p.route('**/*',serve)
 p.goto('http://localhost/workbench/evaluation?run='+x['run_id'],wait_until='domcontentloaded')
 p.wait_for_timeout(700)
 p.get_by_role('button',name='Evaluate on GPU:',exact=False).click()
 p.wait_for_timeout(300)
 assert 'Runner unavailable' in p.locator('#status').inner_text()
 assert posts[-1][0].endswith('/candidates/'+x['candidates'][0]['candidate_id']+'/evaluate')
 assert posts[-1][1]=={}
 assert not p.get_by_role('button',name='Evaluate on GPU:',exact=False).is_disabled()
 fail=False
 p.get_by_role('button',name='Evaluate on GPU:',exact=False).click()
 p.wait_for_timeout(300)
 assert 'Evaluation recorded' in p.locator('#status').inner_text()
 p.get_by_role('button',name='Inspect',exact=True).first.click()
 p.get_by_role('button',name='Approve',exact=True).click()
 p.locator('input[name=reviewer]').fill('QA reviewer')
 p.locator('textarea[name=note]').fill('Verified payload')
 p.get_by_role('button',name='Record decision',exact=True).click()
 p.wait_for_timeout(300)
 assert posts[-1][0].endswith('/approval')
 assert posts[-1][1]['decision']=='approve'
 assert posts[-1][1]['reviewer']=='QA reviewer'
 assert posts[-1][1]['candidate_id']==x['candidates'][3]['candidate_id']
 assert not p.locator('#review-dialog').is_visible()
 print('PASS evaluation payload, failure visibility, retry recovery, approval payload, refresh and dialog closure.')
