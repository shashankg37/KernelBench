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
base_serve=serve
def serve(r):
 if r.request.method=='POST':
  posts.append((urlsplit(r.request.url).path,r.request.post_data_json))
  return r.fulfill(json={})
 return base_serve(r)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge')
 p=b.new_page(viewport={'width':1903,'height':1023})
 p.route('**/*',serve)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto('http://localhost/workbench/evaluation?run='+x['run_id'],wait_until='domcontentloaded')
 p.wait_for_timeout(700)
 assert p.locator('#run-summary,#refresh-run,.baseline-details,#recommendation').count()==0
 assert p.get_by_text('Candidate leaderboard',exact=False).count()==0
 assert p.locator('#run-content> .table-wrap').count()==0
 p.locator('.candidate-selector button').nth(3).click()
 card=p.locator('.candidate-detail>.evaluation-layout')
 assert p.get_by_role('button',name='Compare with PyTorch baseline',exact=True).count()==0
 assert p.locator('.source-comparison').count()==0
 assert p.locator('.evaluation-review-pane .mac-terminal').count()==0
 assert card.evaluate('(e)=>getComputedStyle(e).backgroundColor')=='rgba(0, 0, 0, 0)'
 assert card.evaluate('(e)=>getComputedStyle(e).borderTopWidth')=='0px'
 lights=card.locator('.evaluation-code-pane .terminal-lights>*')
 rects=[lights.nth(i).bounding_box() for i in range(3)]
 assert max(r['y'] for r in rects)-min(r['y'] for r in rects)<1
 assert rects[0]['x']<rects[1]['x']<rects[2]['x']
 table=card.locator('table').first
 assert table.locator('thead th').all_inner_texts()==['Shape','Baseline ms','Candidate ms','Speedup']
 assert table.locator('tbody tr').count()==3
 assert len(table.locator('tbody tr').first.locator('td').all_inner_texts())==4
 ratio=card.bounding_box()['width']/p.locator('.candidate-detail').bounding_box()['width']
 assert .98<ratio<1.02,ratio
 code=card.locator('.evaluation-code-pane')
 review=card.locator('.evaluation-review-pane')
 left=code.bounding_box()
 right=review.bounding_box()
 assert left['x']+left['width']<=right['x']
 assert abs(left['y']-right['y'])<2
 assert p.locator('#candidates>h3').inner_text()=='Candidate code'
 assert p.get_by_role('heading',name='Candidate code',exact=True).count()==1
 editor=code.locator('.mac-terminal')
 assert abs(editor.bounding_box()['height']-review.bounding_box()['height'])<2
 assert abs(editor.bounding_box()['y']-review.bounding_box()['y'])<2
 assert card.get_by_text('Recorded evidence',exact=True).count()==0
 normal_height=card.locator('.evaluation-code-pane .mac-terminal').bounding_box()['height']
 expand=card.locator('.evaluation-code-pane .terminal-expand-light')
 expand.click()
 assert expand.get_attribute('aria-expanded')=='true'
 p.keyboard.press('Escape')
 assert expand.get_attribute('aria-expanded')=='false'
 assert abs(card.locator('.evaluation-code-pane .mac-terminal').bounding_box()['height']-normal_height)<2
 for candidate_index in [0,3]:
  p.locator('.candidate-selector button').nth(candidate_index).click()
  p.wait_for_timeout(150)
  assert abs(card.locator('.evaluation-code-pane .mac-terminal').bounding_box()['height']-card.locator('.evaluation-review-pane').bounding_box()['height'])<2
 assert card.locator('.evaluation-code-pane .mac-terminal').is_visible()
 assert table.locator('td').first.evaluate('(e)=>parseFloat(getComputedStyle(e).fontSize)')>=14
 assert '3/3 correct' in card.locator('.verdict-summary').inner_text()
 p.screenshot(path=d/'evaluation-compact-desktop.png',full_page=True)
 p.get_by_role('button',name='Approve',exact=True).click()
 p.locator('input[name=reviewer]').fill('Compact UI QA')
 p.get_by_role('button',name='Record decision',exact=True).click()
 p.wait_for_timeout(250)
 assert posts[-1][1]['candidate_id']==x['candidates'][3]['candidate_id']
 assert posts[-1][1]['decision']=='approve'
 assert not p.locator('#review-dialog').is_visible()
 with p.expect_download() as download:
  p.get_by_role('button',name='Export benchmark report',exact=True).click()
 assert download.value.suggested_filename=='benchmark-report.json'
 for w in [768,375]:
  p.set_viewport_size({'width':w,'height':900})
  p.wait_for_timeout(200)
  assert p.evaluate('document.documentElement.scrollWidth')<=w
  ratio=card.bounding_box()['width']/p.locator('.candidate-detail').bounding_box()['width']
  assert .98<ratio<1.02
 p.screenshot(path=d/'evaluation-compact-mobile.png',full_page=True)
 assert not errors,errors
 print('PASS comparison removal, code outside review tile, aligned window controls, expand/restore, responsive stacking, approval payload and report export.')
