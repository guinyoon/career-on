import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {Evidence} from '../src/evidence.mjs';
import {Management} from '../src/management.mjs';
import {ResearchExecution} from '../src/research-execution.mjs';
import {makeServer} from '../src/server.mjs';
import {executeResearchOnce} from '../src/research-worker.mjs';
const checks={provenance:'PASS',usageRights:'PASS',privacy:'PASS'};
const response=()=>new Response(JSON.stringify([{page:1,sourceid:'2',lastupdated:'2026-10-01'},[{countryiso3code:'KOR',indicator:{id:'SP.POP.TOTL'},date:'2025',value:123}]]),{headers:{'Content-Type':'application/json'}});
function fixture(t,{fetcher}={}){
 const root=mkdtempSync(join(tmpdir(),'research-execution-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 let now=Date.parse('2026-11-26T00:00:00Z'),clock=()=>now,calls=0;
 const p=(id,scopes,workspace='A')=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const planner=p('planner',['work:read','work:write','research:plan','research:approve','research:read','evidence:review']),approver=p('approver',['research:approve','evidence:review']),executor=p('executor',['research:execute']),reader=p('reader',['research:read']),adopter=p('adopter',['evidence:record','evidence:read']),reviewer=p('reviewer',['evidence:review']),manager=p('manager',['management:operate']),other=p('other',['research:read','research:approve','evidence:record'],'B');
 const work=new WorkStore(store),project=work.createProject(planner.p,{requestKey:'p',project:{title:'Synthetic economic research',kind:'research',department:'C',status:'active'}});
 const transport=async(...args)=>{calls++;return fetcher?fetcher(...args):response();};
 const r=new ResearchExecution(store,{clock,fetcher:transport}),evidence=new Evidence(store,{clock}),input={projectId:project.id,projectVersion:1,sourceKey:'kr-population',purpose:'Synthetic macro context only',expiresAt:now+3600000};
 const plan=()=>r.plan(planner.p,input);
 return {root,store,clock,advance:ms=>now+=ms,calls:()=>calls,planner,approver,executor,reader,adopter,reviewer,manager,other,work,project,r,evidence,input,plan,transport};
}
test('approved read-only research executes once, raw capture revalidates, adoption stays unverified and reviewer independent',async t=>{
 const f=fixture(t),j=f.plan();
 assert.equal((await f.r.executeNext(f.executor.p)).status,'idle');assert.equal(f.calls(),0);
 assert.throws(()=>f.r.approve(f.planner.p,j.id,{digest:j.digest}),{status:403});
 assert.throws(()=>f.r.approve(f.other.p,j.id,{digest:j.digest}),{status:404});
 assert.throws(()=>f.r.plan(f.planner.p,{...f.input,sourceKey:['kr-population']}),{status:400});
 f.r.approve(f.approver.p,j.id,{digest:j.digest});
 assert.equal((await f.r.executeNext(f.executor.p)).status,'complete');
 assert.equal(f.calls(),1);assert.equal((await f.r.executeNext(f.executor.p)).status,'idle');
 const c=f.r.inspect(f.reader.p,j.id);assert.equal(c.candidate.series[0].value,123);assert.equal(c.candidate.marketValidated,false);
 assert.throws(()=>f.r.inspect(f.other.p,j.id),{status:404});
 const adoption=f.r.adopt(f.adopter.p,j.id);assert.equal(adoption.verifiedClaim,false);assert.equal(f.r.adopt(f.adopter.p,j.id).sourceId,adoption.sourceId);
 const s=f.evidence.list(f.adopter.p,f.project.id)[0];
 assert.equal(s.review_decision,null);assert.throws(()=>f.evidence.review(f.planner.p,s.id,{digest:s.digest,checks,reason:'Synthetic'}),{status:403});
 assert.throws(()=>f.evidence.review(f.approver.p,s.id,{digest:s.digest,checks,reason:'Synthetic'}),{status:403});
 assert.equal(f.evidence.review(f.reviewer.p,s.id,{digest:s.digest,checks,reason:'Synthetic assertion only'}).decision,'PASS');
 const second=f.plan();f.r.approve(f.approver.p,second.id,{digest:second.digest});
 assert.equal((await f.r.executeNext(f.executor.p)).status,'idle');assert.equal(f.calls(),1);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM research_capture').get().n,1);
});
test('unavailable or revoked in-flight collection consumes reservation and routes unknown issue, no retry',async t=>{
 let resolve;
 const f=fixture(t,{fetcher:()=>new Promise(ok=>resolve=ok)}),j=f.plan();f.r.approve(f.approver.p,j.id,{digest:j.digest});
 const running=f.r.executeNext(f.executor.p);
 assert.equal((await f.r.executeNext(f.executor.p)).status,'idle');assert.equal(f.calls(),1);
 f.store.revoke(f.approver.p.id);resolve(response());assert.equal((await running).status,'blocked_unknown');
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM research_capture').get().n,0);
 assert.equal((await f.r.executeNext(f.executor.p)).status,'idle');
 const m=new Management(f.store,{clock:f.clock});m.tick(f.manager.p);
 assert.ok(m.dashboard(f.planner.p).issues.some(i=>i.kind==='research_unknown'));
});
test('abandoned research lease is fenced; late result cannot resurrect it',async t=>{
 let resolve;
 const f=fixture(t,{fetcher:()=>new Promise(ok=>resolve=ok)}),j=f.plan();f.r.approve(f.approver.p,j.id,{digest:j.digest});
 const running=f.r.executeNext(f.executor.p);f.advance(20001);
 const m=new Management(f.store,{clock:f.clock});assert.equal(m.tick(f.manager.p).research.recovered,1);
 resolve(response());assert.equal((await running).status,'blocked_unknown');
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM research_capture').get().n,0);
});
test('dedicated loopback research worker triggers only approved fixed GET and capture through HTTP',async t=>{
 const f=fixture(t),j=f.plan();f.r.approve(f.approver.p,j.id,{digest:j.digest});
 const server=makeServer(f.store,{clock:f.clock,researchFetcher:f.transport});await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  await assert.rejects(executeResearchOnce({origin,token:f.reader.token}),/rejected/);
  assert.equal((await executeResearchOnce({origin,token:f.executor.token})).status,'complete');
  assert.equal((await executeResearchOnce({origin,token:f.executor.token})).status,'idle');
  assert.equal(f.calls(),1);
 }finally{await new Promise(ok=>server.close(ok));}
});

test('adopted raw capture corruption invalidates evidence reuse and business signal lineage',async t=>{
 const {Business}=await import('../src/business.mjs'),f=fixture(t),j=f.plan();f.r.approve(f.approver.p,j.id,{digest:j.digest});
 assert.equal((await f.r.executeNext(f.executor.p)).status,'complete');
 const adoption=f.r.adopt(f.adopter.p,j.id),s=f.evidence.list(f.adopter.p,f.project.id)[0];
 f.evidence.review(f.reviewer.p,s.id,{digest:s.digest,checks,reason:'Synthetic source review'});
 const token=f.store.provision({id:'business-adopter',workspace:'A',scopes:['business:research','evidence:read','business:read']});
 const actor=f.store.authenticate(token),biz=new Business(f.store,{clock:f.clock}),sig=biz.signalFromEvidence(actor,{sourceId:adoption.sourceId,digest:s.digest,sourceKind:'official'});
 assert.equal(biz.signals(actor).find(x=>x.id===sig.id).lineageCurrent,true);
 const raw=Buffer.from(JSON.stringify([{page:1,sourceid:'2',lastupdated:'2026-10-01'},[{countryiso3code:'KOR',indicator:{id:'SP.POP.TOTL'},date:'2025',value:999}]]));
 f.store.db.prepare('UPDATE research_capture SET raw=? WHERE workspace=? AND job_id=?').run(raw,'A',j.id);
 assert.throws(()=>f.r.inspect(f.reader.p,j.id),{status:409});
 assert.throws(()=>f.r.adopt(f.adopter.p,j.id),{status:409});
 assert.throws(()=>f.evidence.inspect(f.reviewer.p,s.id),{status:409});
 assert.throws(()=>biz.signalFromEvidence(actor,{sourceId:s.id,digest:s.digest,sourceKind:'official'}),{status:409});
 const blocked=biz.signals(actor).find(x=>x.id===sig.id);
 assert.equal(blocked.lineageCurrent,false);assert.equal(blocked.claim,null);
});

test('unknown research disposition preserves consumed daily reservation and refuses late adoption',async t=>{
 const {Reconciliation}=await import('../src/reconciliation.mjs'),f=fixture(t,{fetcher:async()=>{throw Error('Synthetic transport failure');}});
 const j=f.plan();f.r.approve(f.approver.p,j.id,{digest:j.digest});
 assert.equal((await f.r.executeNext(f.executor.p)).status,'blocked_unknown');
 const principal=(id,scopes)=>f.store.authenticate(f.store.provision({id,workspace:'A',scopes}));
 const reviewer=principal('research-incident-reviewer',['work:review','work:approve']),final=principal('research-incident-final',['work:approve']),rec=new Reconciliation(f.store,{clock:f.clock});
 const a=rec.propose(reviewer,'research',j.id,{reason:'Synthetic collection failed; do not infer source values'});
 const d=rec.approve(final,'research',j.id,{digest:a.digest,reason:'Abandon request and retain reservation'});
 assert.equal(d.outcomeVerified,false);assert.equal(d.retryAuthorized,false);
 assert.deepEqual(rec.list(f.planner.p).research,{total:1,reviewed:1,unresolved:0});
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM research_execution').get().n,1);
 assert.throws(()=>f.r.adopt(f.adopter.p,j.id),{status:409});
 const second=f.plan();f.r.approve(f.approver.p,second.id,{digest:second.digest});
 assert.equal((await f.r.executeNext(f.executor.p)).status,'idle');assert.equal(f.calls(),1);
 const m=new Management(f.store,{clock:f.clock});m.tick(f.manager.p);assert.ok(!m.dashboard(f.planner.p).issues.some(i=>i.kind==='research_unknown'));
 f.store.db.prepare('UPDATE research_execution SET finished_at=finished_at+1 WHERE workspace=? AND job_id=?').run('A',j.id);
 assert.equal(rec.list(f.planner.p).research.unresolved,1);
});
