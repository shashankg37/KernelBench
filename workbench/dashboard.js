const $ = s => document.querySelector(s);
const isRuns = document.body.dataset.page === 'runs';
let overview, filter = 'all', sort = 'recent', busy = false;
const node = (tag,text,cls) => { const el=document.createElement(tag); if(text!==undefined) el.textContent=text; if(cls) el.className=cls; return el; };
const set = (id,text) => { const el=document.getElementById(id); if(el) el.textContent=text; };
const icon = id => { const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS(svg.namespaceURI,'use'); use.setAttribute('href',`/workbench/dashboard-icons.svg#${id}`); svg.setAttribute('aria-hidden','true'); svg.append(use); return svg; };
const date = value => new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const speed = value => Number.isFinite(value)?`${value.toFixed(2)}×`:'—';
const attention = r => ['failed','rejected','revision_requested','failed_verification'].includes(r.status)||(r.status==='evaluated'&&!r.verified_kernels);
const matches = (r,f) => f==='all'||(f==='verified'?r.verified_kernels>0:f==='attention'?attention(r):r.status===f);
function openLink(run){ const a=node('a',undefined,'row-open'); a.href=`/workbench/candidates.html?run=${encodeURIComponent(run.run_id)}`; a.setAttribute('aria-label',`Open ${run.operator_id} run ${run.run_id}`); a.append(icon('arrow')); return a; }
function renderRuns(){
 if(!overview)return;
 const query=($('#run-search')?.value||'').trim().toLowerCase();
 const matching=overview.runs.filter(r=>matches(r,filter)&&`${r.operator_id} ${r.run_id}`.toLowerCase().includes(query));
 matching.sort((a,b)=>sort==='speedup'?(b.best_speedup??-1)-(a.best_speedup??-1):sort==='oldest'?a.updated_at.localeCompare(b.updated_at):b.updated_at.localeCompare(a.updated_at));
 const rows=isRuns?matching:matching.slice(0,6),body=$('#run-rows'); body.replaceChildren();
 for(const run of rows){
  const tr=node('tr'),operator=node('td'),link=node('a',run.operator_id); link.href=`/workbench/candidates.html?run=${encodeURIComponent(run.run_id)}`; operator.append(link,node('span',run.run_id.slice(0,14),'run-id'));
  const state=node('td'),label=run.approved?'Approved':run.verified_kernels?'Verified':attention(run)?'Needs attention':({created:'Created',candidate_submitted:'Candidates ready'}[run.status]||run.status.replaceAll('_',' '));
  state.append(node('span',label,`badge ${run.approved||run.verified_kernels?'success':attention(run)?'warning':'purple'}`));
  const action=node('td'); action.append(openLink(run));
  tr.append(operator,state,node('td',run.candidate_count),node('td',speed(run.best_speedup),run.best_speedup?'speedup':''),node('td',date(run.updated_at)),action); body.append(tr);
 }
 if(!rows.length){ const tr=node('tr'),td=node('td',overview.runs.length?'No runs match these filters. Try another search or status.':'No optimization runs yet. Start a new optimization to see activity here.','empty'); td.colSpan=6; tr.append(td); body.append(tr); }
 set('activity-count',`Showing ${rows.length} of ${overview.total_runs} runs`); set('sort-label',sort==='speedup'?'Best speedup first':'Latest activity first');
 document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
}
function renderHome(){
 set('stat-runs',overview.total_runs); set('stat-verified',overview.verified_kernels); set('stat-speedup',speed(overview.average_speedup));
 set('stat-correctness',Number.isFinite(overview.correctness_pass_rate)?`${Number(overview.correctness_pass_rate.toFixed(1))}%`:'—'); set('correctness-detail',`${overview.checks_passed} / ${overview.checks_total} completed checks passed`);
 const latest=overview.runs.find(r=>r.verified_kernels>0); $('#latest-run').hidden=!latest;
 if(latest){ const steps=[['PyTorch input',true],[latest.generated?'Triton generated':'Candidate submitted',true],['GPU verified',true],['Approved',latest.approved]];
 $('#workflow-track').replaceChildren(...steps.map(([label,done])=>{const li=node('li',undefined,done?'':'pending');li.append(icon(done?'check':'clock'),node('span',label));return li;}));
 set('latest-detail',`${latest.operator_id} · ${speed(latest.best_speedup)} best measured speedup · ${latest.verified_kernels} verified kernel${latest.verified_kernels === 1 ? '' : 's'}`); }
 set('rule-count',`${overview.active_rules} active`); const rules=$('#playbook-rules');rules.replaceChildren();
 if(!overview.latest_rules.length){const empty=node('div',undefined,'playbook-empty');empty.append(node('strong','The next improvement starts here.'),node('span','No Playbook rules yet. Validated lessons from optimization runs will appear here.'));rules.append(empty);}
 for(const rule of overview.latest_rules){const item=node('div',undefined,'rule');item.append(node('strong',rule.pattern),node('p',rule.applies_when),node('span',rule.status,'badge'));rules.append(item);}
 set('failure-count',`${overview.recent_failures.length} recent`);const failures=$('#failure-list');failures.replaceChildren();
 if(!overview.recent_failures.length)failures.append(node('div','No failed candidate evaluations recorded.','empty'));
 for(const failure of overview.recent_failures){const row=node('div',undefined,'failure'),title=node('div');title.append(node('strong',failure.operator_id),node('small',date(failure.created_at)));const reason=failure.reason?.includes('No valid default credentials')?'GPU evaluation could not start because Google credentials were unavailable.':failure.reason||failure.status.replaceAll('_',' ');row.append(icon('alert'),title,node('p',reason.length>180?`${reason.slice(0,180)}…`:reason),node('span',failure.recovered?'Recovered':'Needs attention',`badge ${failure.recovered?'success':'warning'}`),openLink(failure));failures.append(row);}
}
function render(){renderRuns();if(!isRuns)renderHome();set('last-updated',`Snapshot updated ${date(overview.as_of)}`);}
function renderRunner(ready){
 if(isRuns)return;const checks=ready?.checks||{},backend=checks.execution_backend||{},selected=backend.selected,config=checks[({colab_cli:'colab_cli_t4',colab:'colab_t4',modal:'modal_sandbox'})[selected]]||{};
 const configured=backend.configured===true;
 set('gpu-backend',({colab_cli:'Colab CLI',colab:'Google Colab',modal:'Modal sandbox'})[selected]||selected||'Unavailable');set('gpu-target',config.gpu||(selected==='colab_cli'?'NVIDIA T4':'Not reported'));
 set('gpu-connection',ready?'Backend reachable':'Backend offline');set('gpu-badge',!ready?'Offline':configured?'Configured':'Setup required');$('#gpu-badge').className=`badge ${configured?'success':'warning'}`;
 set('runner-note',config.note||backend.note||'Configuration status does not confirm a live GPU connection.');
}
async function read(path){const response=await fetch(path,{signal:AbortSignal.timeout(15000),cache:'no-store'});if(!response.ok)throw new Error(`Request failed (${response.status})`);return response.json();}
async function refresh(){
 if(busy)return;busy=true;document.body.classList.add('refreshing');$('#refresh').disabled=true;
 const [summary,ready]=await Promise.allSettled([read('/api/overview'),read('/api/ready')]);const connected=summary.status==='fulfilled'&&Array.isArray(summary.value.runs);
 if(connected){overview=summary.value;try{sessionStorage.setItem('kernelbench-system-overview',JSON.stringify(overview));}catch{}}
 $('.system-strip').classList.toggle('offline',!connected);set('api-status',connected?'● System connected · Reading the optimization ledger':overview?`Offline · Showing saved snapshot from ${date(overview.as_of)}`:'System unavailable · Check the backend connection and refresh');
 if($('.live-label'))$('.live-label').lastChild.textContent=connected?' LIVE LEDGER':overview?' SAVED SNAPSHOT':' UNAVAILABLE';
 if(overview)render();else{const td=node('td','Optimization data is unavailable. Reconnect the backend and refresh.','empty');td.colSpan=6;const tr=node('tr');tr.append(td);$('#run-rows').replaceChildren(tr);set('playbook-rules','Playbook data unavailable.');set('failure-list','Candidate history unavailable.');}
 renderRunner(ready.status==='fulfilled'?ready.value:null);busy=false;document.body.classList.remove('refreshing');$('#refresh').disabled=false;
}
if(!isRuns&&location.hash==='#runs')location.replace('/workbench/runs.html');
try{const saved=JSON.parse(sessionStorage.getItem('kernelbench-system-overview'));if(Array.isArray(saved?.runs)){overview=saved;render();set('api-status',`Saved snapshot from ${date(saved.as_of)} · Connecting…`);}}catch{}
$('#refresh').addEventListener('click',refresh);
document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;sort='recent';renderRuns();}));
document.querySelectorAll('[data-metric]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.metric==='verified'?'verified':'all';sort=b.dataset.metric==='speedup'?'speedup':'recent';renderRuns();$('#activity').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});}));
$('#run-search')?.addEventListener('input',renderRuns);$('#run-status')?.addEventListener('change',e=>{filter=e.target.value;renderRuns();});$('#run-sort')?.addEventListener('change',e=>{sort=e.target.value;renderRuns();});
$('#clear-filters')?.addEventListener('click',()=>{filter='all';sort='recent';$('#run-status').value='all';$('#run-sort').value='recent';$('#run-search').value='';renderRuns();});
await refresh();
setInterval(()=>{if(!document.hidden)refresh();},30000);
