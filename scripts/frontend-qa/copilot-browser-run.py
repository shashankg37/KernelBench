"""Real end-to-end run: click the existing corner widget on port 4174."""
import json
from pathlib import Path
import secrets
import argparse

import httpx
from playwright.sync_api import sync_playwright

BASE = 'http://127.0.0.1:4174'
out = Path('artifacts/copilot')
out.mkdir(parents=True, exist_ok=True)
parser=argparse.ArgumentParser()
parser.add_argument('--follow-run',help='Resume observing an already-started browser run; never start a replacement.')
args=parser.parse_args()
with httpx.Client(base_url=BASE, timeout=30) as client:
    client.post('/api/auth/register', json={'email': f'copilot-browser-{secrets.token_hex(5)}@example.invalid', 'password': secrets.token_urlsafe(24)}).raise_for_status()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True)
        context = browser.new_context(viewport={'width':1440,'height':1000})
        context.add_cookies([{'name':k,'value':v,'url':BASE} for k,v in client.cookies.items()])
        page = context.new_page()
        page.add_init_script("""{
          const Native = window.EventSource;
          window.__copilotEvents = [];
          window.EventSource = class extends Native {
            constructor(...args) { super(...args); this.addEventListener('message', event => {
              const snapshot = JSON.parse(event.data);
              window.__copilotLast = snapshot;
              window.__copilotEvents.push({done:snapshot.done, candidates:snapshot.run.candidates.length});
            }); }
          };
        }""")
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto(BASE+('/workbench/candidates?run='+args.follow_run if args.follow_run else '/workbench/setup'),wait_until='networkidle')
        page.get_by_role('button',name='Open AI copilot',exact=True).click()
        if not args.follow_run:
            page.get_by_role('textbox',name='Message copilot',exact=True).fill('Optimize this PyTorch operator. Prepare an executable optimization plan.')
            page.get_by_role('button',name='Send copilot message',exact=True).click()
            page.get_by_role('heading',name='Ready to optimize',exact=True).wait_for(timeout=180000)
            page.get_by_role('button',name='Edit settings',exact=True).click()
            page.get_by_label('Plan settings (JSON)',exact=True).fill(json.dumps({'dtype':'fp32','rtol':1e-5,'atol':1e-5,'shapes':[{'shape':[128]},{'shape':[1024]},{'shape':[513]}],'iteration_budget':1,'gpu_time_budget_seconds':90}))
            page.get_by_role('button',name='Save plan settings',exact=True).click()
            page.get_by_label('Use up to 90s GPU time',exact=True).check()
            page.get_by_role('button',name='Run optimization',exact=True).click()
        page.get_by_role('heading',name='Optimization started',exact=True).wait_for(timeout=30000)
        href = page.get_by_role('link',name='Open run & results',exact=True).get_attribute('href')
        print('Started from real widget: '+href,flush=True)
        (out/'browser-run-url.txt').write_text(href)
        import time
        deadline=time.monotonic()+480
        while time.monotonic()<deadline:
            if page.evaluate('() => Boolean(window.__copilotLast?.done)'): break
            page.wait_for_timeout(1000)
        else: raise RuntimeError('Run remains live; use the saved run URL to inspect it instead of restarting it.')
        result=page.evaluate('() => window.__copilotLast')
        snapshots=page.evaluate('() => window.__copilotEvents')
        run=result['run']
        passed=[c for c in run['candidates'] if c.get('evaluations') and c['evaluations'][-1]['status']=='passed']
        assert len(run['candidates'])==3,result['explanation']
        assert passed,result['explanation']
        if not args.follow_run: assert any(not item['done'] for item in snapshots),'No progress events before completion'
        assert all(len(c['evaluations'][-1]['results'])==3 for c in passed)
        assert run['approvals']==[], 'Copilot must leave approval to the reviewer'
        page.screenshot(path=str(out/'desktop-real-completed.png'),full_page=True)
        page.set_viewport_size({'width':390,'height':844})
        page.screenshot(path=str(out/'mobile-real-completed.png'),full_page=True)
        page.get_by_role('button',name='Minimize copilot',exact=True).click()
        assert not page.locator('.kb-chat-window').count()
        page.get_by_role('button',name='Open AI copilot',exact=True).click()
        page.get_by_role('link',name='Open run & results',exact=True).click()
        page.wait_for_url('**/workbench/candidates?run=*')
        page.wait_for_load_state('networkidle')
        assert page.url.startswith(BASE+'/workbench/candidates?run=')
        assert not errors,errors
        summary={'passed':True,'frontend_port':4174,'real_widget_click':True,'real_model_chat_and_plan':True,
                 'run_id':run['run_id'],'run_status':run['status'],'candidates':len(run['candidates']),
                 'verified_candidates':len(passed),'shapes_per_verified_candidate':3,'sse_updates':len(snapshots),
                 'progress_before_completion':any(not item['done'] for item in snapshots),'resumed_observation':bool(args.follow_run),'approvals':len(run['approvals']),'explanation':result['explanation'],
                 'browser_errors':errors,'results_url':page.url}
        (out/'browser-run-verification.json').write_text(json.dumps(summary,indent=2))
        print(json.dumps(summary),flush=True)
        browser.close()
