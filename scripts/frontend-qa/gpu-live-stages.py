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


import asyncio,copy
from datetime import datetime,timezone
from playwright.async_api import async_playwright
async def main():
 async with async_playwright() as pw:
  browser=await pw.chromium.launch(channel='msedge')
  page=await browser.new_page(viewport={'width':1903,'height':1023})
  evaluation_gate=asyncio.Event()
  results_gate=asyncio.Event()
  requested=asyncio.Event()
  redirecting=False
  fail_next=False
  posts=[]
  stage_events=[]
  def stage(name,state,key=None,seconds=None,shape=None):
   stage_events.append({'event_type':'evaluation.progress','created_at':datetime.now(timezone.utc).isoformat(),'data':{'candidate_id':x['candidates'][1]['candidate_id'],'attempt_id':'live-attempt','stage':name,'state':state,'key':key or name,'elapsed_seconds':seconds,'shape':shape}})
  async def serve_async(r):
   nonlocal redirecting,fail_next
   u=urlsplit(r.request.url).path
   if u.startswith('/api/'):
    if r.request.method=='POST' and u.endswith('/evaluate'):
     posts.append((u,r.request.post_data_json))
     stage("provisioning","running")
     requested.set()
     if fail_next:
      fail_next=False
      return await r.fulfill(status=503,json={'detail':'GPU temporarily unavailable. Retry.'})
     await evaluation_gate.wait()
     redirecting=True
     x['candidates'][1]['evaluations']=copy.deepcopy(x['candidates'][3]['evaluations'])
     return await r.fulfill(json={})
    if u=='/api/runs/'+x['run_id']:
     if redirecting:await results_gate.wait()
     return await r.fulfill(json=x)
    if u.endswith('/replay'):return await r.fulfill(json={'events':stage_events})
    if u=='/api/ready':return await r.fulfill(json={'checks':{'harness_generation':{'configured':True}}})
    return await r.fulfill(json={})
   f=Path(u.lstrip('/'))
   if f.is_dir():f=f/'index.html'
   elif not f.suffix:f=f.with_suffix('.html')
   if f.is_file() and f.resolve().is_relative_to(Path.cwd()):
    return await r.fulfill(path=f,**({'content_type':'text/javascript'} if f.suffix=='.js' else {}))
   await r.abort()
  await page.route('**/*',serve_async)
  await page.goto('http://localhost/workbench/candidates?run='+x['run_id'],wait_until='domcontentloaded')
  button=page.locator('.candidate-grid-item').nth(1).get_by_role('button',name='Evaluate on GPU:',exact=False)
  await button.wait_for()
  await button.click()
  await asyncio.wait_for(requested.wait(),5)
  assert await page.locator('.working-status').is_visible()
  assert await button.is_disabled()
  assert await page.locator('.working-activity li[data-state=running]').count()==1
  assert 'Evaluate candidate on GPU' in await page.locator('.working-activity').inner_text()
  assert 'POST /api/runs/' in await page.locator('.working-activity code').inner_text()
  await page.wait_for_timeout(1100)
  assert await page.locator('.activity-duration').inner_text()!='0s'
  assert 'Evaluating on GPU' in await page.locator('.working-status').inner_text()
  assert await page.locator('.working-orb').evaluate('(e)=>getComputedStyle(e).animationName')=='working-pulse'
  await page.emulate_media(reduced_motion='reduce')
  assert await page.locator('.working-orb').evaluate('(e)=>getComputedStyle(e).animationName')=='none'
  await page.screenshot(path=d/'gpu-working.png',full_page=True)
  await page.get_by_text('Provisioning GPU sandbox',exact=True).wait_for()
  stage('provisioning','completed',seconds=1.2)
  stage('compiling','running',key='compiling:0',shape=[1024])
  await page.get_by_text('Compiling and first kernel launch',exact=True).wait_for()
  assert '1.2s' in await page.locator('.gpu-stage-log').inner_text()
  stage('compiling','completed',key='compiling:0',seconds=2.5,shape=[1024])
  stage('correctness','running',key='correctness:0',shape=[1024])
  await page.get_by_text('Checking correctness',exact=True).wait_for()
  stage('correctness','completed',key='correctness:0',seconds=.8,shape=[1024])
  stage('benchmarking','running',key='benchmarking:0',shape=[1024])
  await page.get_by_text('Benchmarking',exact=True).wait_for()
  assert await page.locator('.gpu-stage-log li[data-state=running]').count()==1
  assert '2.5s' in await page.locator('.gpu-stage-log').inner_text()
  await page.screenshot(path=d/'gpu-live-stages.png',full_page=True)
  stage('benchmarking','completed',key='benchmarking:0',seconds=1.8,shape=[1024])
  evaluation_gate.set()
  await page.wait_for_url('**/evaluation?**',wait_until='domcontentloaded')
  await page.locator('.working-status').wait_for()
  assert 'Loading optimization results' in await page.locator('.working-status').inner_text()
  assert 'Load optimization results' in await page.locator('.working-activity').inner_text()
  assert await page.locator('.working-activity li[data-state=completed]').count()>=1
  results_gate.set()
  await page.locator('.working-status').wait_for(state='hidden')
  assert 'candidate='+x['candidates'][1]['candidate_id'] in page.url
  assert await page.locator('.candidate-selector button[aria-pressed=true]').inner_text()=='Candidate 2\n1.95× median'
  assert posts[0][0].endswith('/'+x['candidates'][1]['candidate_id']+'/evaluate')
  assert posts[0][1]=={}
  heading=await page.locator('main>.heading').bounding_box()
  summary=await page.locator('.benchmark-summary').bounding_box()
  assert 0<=summary['y']-(heading['y']+heading['height'])<=20
  fail_next=True
  redirecting=False
  await page.goto('http://localhost/workbench/candidates?run='+x['run_id'],wait_until='domcontentloaded')
  button=page.locator('.candidate-grid-item').first.get_by_role('button',name='Evaluate on GPU:',exact=False)
  await button.wait_for()
  await button.click()
  await page.locator('#status.error').wait_for()
  assert '/workbench/candidates?' in page.url
  assert not await page.locator('.working-status').count()
  assert not await button.is_disabled()
  assert 'GPU temporarily unavailable' in await page.locator('#status').inner_text()
  await browser.close()
  print('PASS live provisioning, compilation, correctness and benchmarking updates, measured stage durations, result navigation and failure recovery.')
asyncio.run(main())
