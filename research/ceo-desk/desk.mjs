// Read-only CEO research desk. This CLI never runs agents, modifies products, spends money, or submits entries.
import {readFileSync} from 'node:fs';
import {buildTriage} from './triage.mjs';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const p=read('portfolio.json'),w=read('work.json'),f=read('workflow.json'),s=read('references/source-index.json');
const check=(v,m)=>{if(!v)throw Error(m)};
const ids=new Set(p.projects.map(x=>x.id)),tasks=new Map(w.tasks.map(t=>[t.id,t])),stages=new Map(f.stages.map(t=>[t.id,t]));
function verify(){
 check(ids.size===p.projects.length&&ids.size===10,'portfolio ids');
 check(tasks.size===w.tasks.length&&tasks.size===ids.size*stages.size,'task coverage');
 check(f.limits.cliExecutionAuthorized===false&&f.limits.productDevelopmentAuthorized===false&&f.limits.externalSubmissionAuthorized===false&&f.limits.maxAdditionalSpendKrw===0,'research boundary');
 for(const t of w.tasks){
  check(ids.has(t.projectId)&&stages.has(t.stage)&&t.id===t.projectId+'-'+t.stage,'task identity');
  const expected=stages.get(t.stage).dependencies.map(x=>t.projectId+'-'+x).sort();
  check(JSON.stringify([...t.dependencies].sort())===JSON.stringify(expected),'dependency contract '+t.id);
  check(t.dependencies.every(x=>tasks.has(x)),'missing dependency');
  check(t.sourceRefs.every(x=>Object.hasOwn(s.sources,x)),'missing source');
  check(f.states.includes(t.status)&&f.gateValues.includes(t.gate),'invalid status');
  check(t.status!=='done'||(t.evidence.length>0&&t.finishedAt),'completion evidence missing');
  check(t.gate!=='PASS'||t.status==='done','PASS requires done');
  check(t.gate!=='PASS'||t.dependencies.every(x=>tasks.get(x).gate==='PASS'&&tasks.get(x).status==='done'),'dependency gate not passed');
 }
 const visit=(key,active=new Set(),seen=new Set())=>{check(!active.has(key),'cycle');if(seen.has(key))return;active.add(key);for(const d of tasks.get(key).dependencies)visit(d,active,seen);active.delete(key);seen.add(key);};
 for(const key of tasks.keys())visit(key);
 for(const project of p.projects)check(project.outsourceAuthorized===false,'outsource not permitted');
 return {ok:true,projects:ids.size,tasks:tasks.size,sources:Object.keys(s.sources).length,scope:'research_only',executionAuthorized:false};
}
const projectFor=t=>p.projects.find(x=>x.id===t.projectId);
const stageFor=t=>stages.get(t.stage);
const ready=t=>t.status==='pending'&&t.dependencies.every(x=>tasks.get(x).status==='done'&&tasks.get(x).gate==='PASS');
const order=(a,b)=>String(projectFor(a)?.deadline??'9999').localeCompare(String(projectFor(b)?.deadline??'9999'))||a.projectId.localeCompare(b.projectId)||f.stages.findIndex(x=>x.id===a.stage)-f.stages.findIndex(x=>x.id===b.stage);
const detail=t=>({id:t.id,projectId:t.projectId,projectName:projectFor(t)?.name??projectFor(t)?.organizer??t.projectId,stage:t.stage,title:stageFor(t).title,status:t.status,gate:t.gate,deadline:projectFor(t)?.deadline??null,deadlineVerified:projectFor(t)?.officialDeadlineReverified??false,focus:projectFor(t)?.nextAction??null,deliverable:stageFor(t).deliverable,dependencies:t.dependencies,evidence:t.evidence,blockedReason:t.blockedReason??null});
const [cmd='status',...args]=process.argv.slice(2);
const projectId=args.find(x=>/^CP\d{2}$/.test(x))??null;
const filter=arr=>arr.filter(t=>!projectId||t.projectId===projectId).sort(order);
verify();let result;
if(projectId)check(ids.has(projectId),'unknown project');
if(cmd==='verify')result=verify();
else if(cmd==='status'){
 const counts=Object.fromEntries(f.states.map(state=>[state,w.tasks.filter(t=>t.status===state).length]));
 const unresolved=w.tasks.filter(t=>t.status==='done'&&t.gate!=='PASS');
 result={...verify(),counts,attention:{inProgress:w.tasks.filter(t=>t.status==='in_progress').length,blocked:w.tasks.filter(t=>t.status==='blocked').length,completedAwaitingGate:unresolved.length,rejected:w.tasks.filter(t=>t.status==='rejected').length},projects:p.projects.filter(x=>!projectId||x.id===projectId).map(x=>({id:x.id,name:x.name??x.organizer,track:x.track,deadline:x.deadline,deadlineVerified:x.officialDeadlineReverified,decision:x.decision,submissionStatus:x.submissionStatus,nextAction:x.nextAction,completed:w.tasks.filter(t=>t.projectId===x.id&&t.status==='done').length,inProgress:w.tasks.filter(t=>t.projectId===x.id&&t.status==='in_progress').map(t=>t.id),ready:w.tasks.filter(t=>t.projectId===x.id&&ready(t)).map(t=>t.id)}))};
}
else if(cmd==='triage'){
 const rest=args.filter(x=>x!==projectId);
 check(rest.length===0||(rest.length===2&&rest[0]==='--as-of'),'usage: triage [CP01] [--as-of ISO timestamp]');
 result=buildTriage(p.projects.filter(x=>!projectId||x.id===projectId),w.tasks,rest[1]);
}
else if(cmd==='next'){
 result={scope:'research_only',executionAuthorized:false,rule:'Continue in-progress tasks before starting new tasks. A completed task with UNKNOWN gate is not a passed dependency.',continue:filter(w.tasks.filter(t=>t.status==='in_progress')).map(detail),start:filter(w.tasks.filter(ready)).map(detail),blocked:filter(w.tasks.filter(t=>t.status==='blocked')).map(detail)};
}
else if(cmd==='resume'){
 result={scope:'research_only',executionAuthorized:false,inProgress:filter(w.tasks.filter(t=>t.status==='in_progress')).map(detail),blocked:filter(w.tasks.filter(t=>t.status==='blocked')).map(detail),completedAwaitingGate:filter(w.tasks.filter(t=>t.status==='done'&&t.gate!=='PASS')).map(detail)};
}
else if(cmd==='attention'){
 result={scope:'research_only',executionAuthorized:false,blocked:filter(w.tasks.filter(t=>t.status==='blocked')).map(detail),completedAwaitingGate:filter(w.tasks.filter(t=>t.status==='done'&&t.gate!=='PASS')).map(detail),rejected:filter(w.tasks.filter(t=>t.status==='rejected')).map(detail)};
}
else if(cmd==='packet'){
 check(projectId,'usage: desk.mjs packet CP01');const project=p.projects.find(x=>x.id===projectId);check(project,'unknown project');
 const work=filter(w.tasks.filter(t=>t.projectId===projectId));
 result={scope:'research_only',executionAuthorized:false,project,work:work.map(t=>({...detail(t),sourceRefs:t.sourceRefs})),sources:Object.fromEntries([...new Set(work.flatMap(t=>t.sourceRefs))].map(k=>[k,s.sources[k]])),limits:f.limits};
}
else if(cmd==='help')result={commands:['status [CP01]','next [CP01]','resume [CP01]','attention [CP01]','triage [CP01] [--as-of ISO timestamp]','packet CP01','verify'],note:'Read-only research desk. No CLI agent execution, product writes, external submission, or spend.'};
else throw Error('allowed: status, next, resume, attention, triage, packet CP01, verify, help');
console.log(JSON.stringify(result,null,2));
