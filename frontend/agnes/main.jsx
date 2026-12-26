import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import ConnectedWorkspace from './ConnectedWorkspace';
import {WorkspaceBoundary} from './WorkspaceState';
import './style.css';
import './kernelbench-preview.css';
const preview=new URLSearchParams(location.search).get('preview')==='kernelbench';
const icons=['▥','▤','⌕','◇','▦','▥','↺','⌘','⚙'];
const pages=['Overview','Agents','Trace Explorer','Failure Analysis','Optimization Workspace','Evaluations','Version History','Integrations','Settings'];
const descriptions={Overview:'Inspect recorded executions and optimization work.',Agents:'Inspect agent configuration, performance, and version history.','Trace Explorer':'Search executions and inspect their steps.','Failure Analysis':'Investigate recurring failures using trace evidence.','Optimization Workspace':'Edit a proposed correction and run replay checks.',Evaluations:'Compare failing and protected passing cases before review.','Version History':'Inspect configuration versions and reviewer decisions.',Integrations:'Inspect trace sources and version write-back status.',Settings:'Configure replay and inspect enforced workspace policies.'};
function currentPage(){try{const value=decodeURIComponent(location.hash.slice(1));return pages.includes(value)?value:'Overview'}catch{return 'Overview'}}
function App(){
 const [page,setPage]=useState(currentPage);
 useEffect(()=>{const change=()=>setPage(currentPage());window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change)},[]);
 function go(next){location.hash=encodeURIComponent(next);setPage(next)}
 return <div className={'layout'+(preview?' kernelbench-preview':'')}><aside><a className="brand" href="#Overview" aria-label={preview?'KernelBench Layer B':'AGNES'}>{preview?<><img className="preview-logo-mark" src="/sign-in/mark.svg" alt=""/><img className="preview-logo-full" src="/kernelbench-logo.svg" alt="KernelBench"/></>:'AGNES'}</a><p className="workspace-label">Agent observability</p><nav aria-label="Layer B navigation">{pages.map((name,i)=><button key={name} title={name} aria-label={name} aria-current={name===page?'page':undefined} className={name===page?'selected':''} onClick={()=>go(name)}>{preview&&<span className="preview-nav-icon" aria-hidden="true">{icons[i]}</span>}<span className="page-nav-label">{name}</span></button>)}</nav><div className="aside-bottom"><a href="/workbench/" title="KernelBench workbench">{preview?<><span aria-hidden="true">⌂</span><span className="page-nav-label">KernelBench</span></>:'KernelBench'}</a><p>Layer B workspace</p></div></aside><div className="body"><main><header><div><h1>{preview&&page==='Overview'?'Agent observability':page}</h1><p>{descriptions[page]}</p></div>{preview&&page==='Overview'&&<button className="primary" onClick={()=>go('Trace Explorer')}>Explore traces</button>}</header><ConnectedWorkspace page={page} go={go}/><footer><span>Layer B</span><span>Data comes from the connected service.</span></footer></main></div></div>;
}
createRoot(document.getElementById('root')).render(<WorkspaceBoundary><App/></WorkspaceBoundary>);
