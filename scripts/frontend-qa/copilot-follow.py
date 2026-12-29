"""Check page following and visible activity on the actual embedded widget."""
import json
import runpy
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

fixture = runpy.run_path(str(Path(__file__).with_name('copilot-context.py')))
BASE, run, serve = fixture['BASE'], fixture['run'], fixture['serve']
run['spec'].update(iteration_budget=1, rtol=1e-5, atol=1e-5, gpu_time_budget_seconds=60)
confirmed = {'event_type': 'copilot.confirmed', 'data': {'session_id': 'follow-session'}}
run['events'] = [confirmed]
session = {'session_id': 'follow-session', 'run_id': None, 'rejected': False, 'plan': {'revision': 1, 'gpu': 'T4', 'spec': run['spec']}}
messages = []
stage = 0
stages = [[], [{'event_type': 'generation.started', 'data': {}}], [{'event_type': 'evaluation.progress', 'data': {'message': 'Checking correctness for shape 128 on the GPU…'}}], [{'event_type': 'copilot.completed', 'data': {}}], [{'event_type': 'run.failed', 'data': {'reason': 'Fixture runner stopped'}}]]

def route(request):
    path = urlsplit(request.request.url).path
    if path == '/api/copilot/chat':
        messages.extend([{'role': 'user', 'text': 'Optimize this operator'}, {'role': 'assistant', 'text': 'Review the prepared plan.', 'plan_session': session}])
        return request.fulfill(json={'conversation_id': 'follow-chat', 'messages': messages})
    if path == '/api/copilot/chats/follow-chat':
        return request.fulfill(json={'conversation_id': 'follow-chat', 'messages': messages})
    if path == '/api/copilot/sessions/follow-session/decision':
        assert request.request.post_data_json['confirm_gpu_spend'] is True
        session['run_id'] = run['run_id']
        return request.fulfill(json=session)
    if path == '/api/copilot/sessions/follow-session':
        return request.fulfill(json=session)
    if path.endswith('/stream'):
        snapshot = {'run': {**run, 'events': [confirmed] + stages[stage]}, 'done': stage == 3, 'explanation': 'Recorded evaluation is ready for review.' if stage == 3 else 'The run stopped: Fixture runner stopped.' if stage == 4 else 'Run in progress.'}
        return request.fulfill(content_type='text/event-stream', body='data: ' + json.dumps(snapshot) + '\n\n')
    if path.endswith('/status'):
        return request.fulfill(json={'run': {**run, 'events': [confirmed] + stages[stage]}, 'done': stage == 3, 'explanation': 'Recorded evaluation is ready for review.' if stage == 3 else 'The run stopped: Fixture runner stopped.' if stage == 4 else 'Run in progress.'})
    return serve(request)

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', headless=True)
    try:
        page = browser.new_page(viewport={'width': 1440, 'height': 1000})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('**/*', route)
        page.goto(BASE + '/workbench/setup')
        page.get_by_role('button', name='Open AI copilot', exact=True).click()
        page.get_by_role('textbox', name='Message copilot', exact=True).fill('Optimize this operator')
        page.get_by_role('button', name='Send copilot message', exact=True).click()
        page.get_by_role('heading', name='Ready to optimize', exact=True).wait_for()
        page.get_by_label('Use up to 60s GPU time', exact=True).check()
        page.get_by_role('button', name='Run optimization', exact=True).click()
        # The existing workspace route is named studio; the workflow must use it.
        expect(page).to_have_url(BASE + '/workbench/studio?run=context-run')
        expect(page.locator('.kb-chat-window')).to_be_visible()
        expect(page.locator('.kb-chat-plan')).to_contain_text('Starting the optimization workflow')
        expect(page.locator('.ide-main .working-status')).to_be_visible()
        expect(page.locator('.ide-main .working-status')).to_have_attribute('aria-busy', 'true')
        stage = 1
        page.reload()
        expect(page).to_have_url(BASE + '/workbench/candidates?run=context-run')
        expect(page.locator('.kb-chat-plan')).to_contain_text('Generating candidate kernels')
        expect(page.locator('#main .working-status')).to_be_visible()
        expect(page.locator('#main .working-status')).to_contain_text('Generating candidate kernels')
        expect(page.locator('#generate-candidates')).to_be_disabled()
        expect(page.locator('#main')).not_to_contain_text('No candidates yet. Generate candidates to begin.')
        stage = 2
        page.reload()
        expect(page).to_have_url(BASE + '/workbench/evaluation?run=context-run')
        expect(page.locator('.kb-chat-plan')).to_contain_text('Checking correctness for shape 128')
        expect(page.locator('#main .working-status')).to_be_visible()
        expect(page.locator('#main .working-status')).to_contain_text('Checking correctness for shape 128')
        expect(page.locator('#evaluate-all')).to_be_disabled()
        page.reload()
        expect(page.locator('#main .working-status')).to_be_visible()
        page.get_by_role('button', name='Close AI copilot', exact=True).click()
        expect(page.locator('.kb-chat-window')).to_have_count(0)
        expect(page.locator('#main .working-status')).to_be_visible()
        stage = 3
        expect(page.locator('#main .working-status')).to_have_count(0, timeout=10000)
        expect(page.locator('#main')).to_contain_text('Recorded evaluation is ready for review.')
        expect(page.locator('#main')).to_have_attribute('aria-busy', 'false')
        stage = 2
        page.reload()
        expect(page.locator('#main .working-status')).to_be_visible()
        stage = 4
        expect(page.locator('#main .working-status')).to_have_count(0, timeout=10000)
        expect(page.locator('#main')).to_contain_text('The run stopped: Fixture runner stopped.')
        assert not errors, errors
        print('Passed: confirmed run navigates through workspace, candidates and evaluation with page loading until completion, reload persistence, disabled duplicate actions and failure cleanup even with chat closed. API fixtures; no GPU execution.')
    finally:
        browser.close()
