import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {Management} from '../src/management.mjs';
import {Business} from '../src/business.mjs';
import {Evidence} from '../src/evidence.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-business-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 let now=Date.now();const clock=()=>now;
 const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const researcher=p('researcher',['business:research','business:review','evidence:read']),proposer=p('proposer',['business:propose','business:approve']),reviewer=p('reviewer',['business:review','business:approve']),approver=p('approver',['business:approve']),reader=p('reader',['business:read','work:read']),manager=p('manager',['management:operate']),other=p('other',['business:read','business:propose'],'B');
 const biz=new Business(store,{clock}),m=new Management(store,{clock}),work=new WorkStore(store);
 const recorder=p('recorder',['evidence:record','work:write','business:research','evidence:read']),sourceReviewer=p('source-reviewer',['evidence:review','business:review','business:approve']);
 const evidence=new Evidence(store,{clock}),sourceProject=work.createProject(recorder,{requestKey:'research',project:{title:'Synthetic sources',kind:'research',department:'C',status:'active'}});
 const signal=(host,n=1)=>{const s=evidence.record(recorder,{projectId:sourceProject.id,sourceUrl:'https://'+host+'/fixture',title:'Synthetic source',excerpt:'Synthetic claim '+n,observedAt:clock(),limitations:'Synthetic example; no factual claim'});evidence.review(sourceReviewer,s.id,{digest:s.digest,checks:{provenance:'PASS',usageRights:'PASS',privacy:'PASS'},reason:'Synthetic assertion'});return {...biz.signalFromEvidence(researcher,{sourceId:s.id,digest:s.digest,sourceKind:'research'}),sourceId:s.id,sourceDigest:s.digest};};
 const a=signal('example.com'),b=signal('example.org');
 const packet=(n=1)=>({title:'Synthetic experiment '+n,problem:'Synthetic problem '+n,customer:'Synthetic user',existingAlternative:'Synthetic alternative',hypothesis:'Unverified idea',experiment:'Desk research',successCriterion:'Find supporting evidence',stopCriterion:'No evidence',signalIds:[a.id,b.id],additionalSpendKrw:0});
 return {store,clock,advance:ms=>now+=ms,researcher,proposer,reviewer,approver,reader,manager,other,biz,m,work,signal,packet,recorder,sourceReviewer,evidence,sourceProject,a,b};
}
const checks={problemEvidence:'PASS',competition:'PASS',customerValue:'PASS',feasibility:'PASS',zeroAdditionalSpend:'PASS',legalSafety:'PASS'};
const review=(h,patch={})=>({digest:h.digest,checks:{...checks,...patch},evidence:'Synthetic reviewer evidence'});
const approval=(h,decision='experiment')=>({digest:h.digest,decision,reason:'Synthetic portfolio decision'});
function approved(f,n){const h=f.biz.propose(f.proposer,f.packet(n));f.biz.review(f.reviewer,h.id,review(h));f.biz.approve(f.approver,h.id,approval(h));return h;}
test('business intake requires independent research review and approval, then auto creates only draft validation tasks',t=>{
 const f=fixture(t),h=f.biz.propose(f.proposer,f.packet());
 assert.throws(()=>f.biz.approve(f.approver,h.id,approval(h)),{status:409});
 assert.throws(()=>f.biz.review(f.researcher,h.id,review(h)),{status:403});
 assert.throws(()=>f.biz.review(f.reviewer,h.id,{...review(h),digest:'wrong'}),{status:409});
 assert.equal(f.m.tick(f.manager).business.created,0);
 f.biz.review(f.reviewer,h.id,review(h));
 assert.throws(()=>f.biz.approve(f.reviewer,h.id,approval(h)),{status:403});
 assert.throws(()=>f.biz.approve(f.proposer,h.id,approval(h)),{status:403});
 f.biz.approve(f.approver,h.id,approval(h));
 f.advance(300001);const result=f.m.tick(f.manager).business;
 assert.equal(result.created,1);assert.equal(result.externalAuthorized,false);
 const project=f.work.getProject(f.reader,result.projectId);assert.equal(project.kind,'business');assert.equal(project.status,'intake');
 const tasks=f.work.listTasks(f.reader,project.id);assert.equal(tasks.length,3);assert.deepEqual(tasks.map(t=>t.roleSlot).sort(),['C-R004','F-R002','I-R006']);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
 assert.equal(f.biz.list(f.reader)[0].marketValidated,false);
 f.advance(300001);assert.equal(f.m.tick(f.manager).business.created,0);
 assert.equal(f.biz.list(f.reader)[0].projectId,result.projectId);
});
test('business gates reject cost, repeated problem, same-host evidence, cross-tenant access and mandatory unknown',t=>{
 const f=fixture(t);
 assert.throws(()=>f.biz.propose(f.proposer,{...f.packet(),additionalSpendKrw:1}),{status:400});
 const c=f.signal('www.example.com',2);
 assert.throws(()=>f.biz.propose(f.proposer,{...f.packet(),signalIds:[f.packet().signalIds[0],c.id]}),{status:409});
 assert.throws(()=>f.biz.propose(f.other,f.packet()),{status:409});
 const h=f.biz.propose(f.proposer,f.packet());
 assert.throws(()=>f.biz.propose(f.proposer,{...f.packet(),problem:'  SYNTHETIC   problem 1 '}),{status:409});
 assert.equal(f.biz.review(f.reviewer,h.id,review(h,{legalSafety:'UNVERIFIED'})).decision,'BLOCKED');
 assert.throws(()=>f.biz.approve(f.approver,h.id,approval(h)),{status:409});
 assert.equal(f.biz.approve(f.approver,h.id,approval(h,'hold')).decision,'hold');
 assert.equal(f.biz.list(f.other).length,0);assert.equal(f.biz.signals(f.other).length,0);
 assert.equal(f.m.tick(f.manager).business.created,0);
});
test('business WIP cap and one project per cycle, with durable duplicate prevention',t=>{
 const f=fixture(t);approved(f,1);approved(f,2);approved(f,3);
 assert.equal(f.m.tick(f.manager).business.created,1);
 f.advance(300001);assert.equal(f.m.tick(f.manager).business.created,1);
 f.advance(300001);assert.equal(f.m.tick(f.manager).business.reason,'business_wip_limit');
 assert.equal(f.work.listProjects(f.reader).filter(p=>p.kind==='business').length,2);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM business_intake').get().n,2);
});
test('stale research or revoked decision-maker blocks automated intake',t=>{
 const f=fixture(t);approved(f,1);f.store.revoke(f.approver.id);
 assert.equal(f.m.tick(f.manager).business.created,0);
 const g=fixture(t);approved(g,1);g.advance(15*86400000);
 assert.equal(g.m.tick(g.manager).business.created,0);
 assert.throws(()=>g.biz.propose(g.proposer,g.packet(2)),{status:409});
});

test('manual market claims cannot pass independently reviewed lineage gate or automatically create a business',t=>{
 const f=fixture(t);
 const manual=f.biz.signal(f.researcher,{sourceUrl:'https://example.net/manual',sourceKind:'community',observedAt:f.clock(),claim:'Unverified synthetic claim',limitations:'No raw source'});
 const h=f.biz.propose(f.proposer,{...f.packet(),signalIds:[f.a.id,manual.id]});
 assert.equal(f.biz.review(f.reviewer,h.id,review(h)).decision,'BLOCKED');
 assert.throws(()=>f.biz.approve(f.approver,h.id,approval(h)),{status:409});
 assert.equal(f.m.tick(f.manager).business.created,0);
});
test('evidence lineage enforces separate actors and detects quarantine before intake',t=>{
 const f=fixture(t);
 assert.throws(()=>f.biz.signalFromEvidence(f.recorder,{sourceId:f.a.sourceId,digest:f.a.sourceDigest,sourceKind:'research'}),{status:403});
 assert.throws(()=>f.biz.signalFromEvidence(f.researcher,{sourceId:f.a.sourceId,digest:'wrong',sourceKind:'research'}),{status:409});
 assert.equal(f.biz.signalFromEvidence(f.researcher,{sourceId:f.a.sourceId,digest:f.a.sourceDigest,sourceKind:'research'}).replayed,true);
 const h=f.biz.propose(f.proposer,f.packet());
 assert.throws(()=>f.biz.review(f.sourceReviewer,h.id,review(h)),{status:403});
 f.biz.review(f.reviewer,h.id,review(h));
 assert.throws(()=>f.biz.approve(f.sourceReviewer,h.id,approval(h)),{status:403});
 f.biz.approve(f.approver,h.id,approval(h));
 f.evidence.quarantine(f.sourceReviewer,f.a.sourceId,{reason:'Synthetic source correction'});
 assert.equal(f.biz.signals(f.reader).find(x=>x.id===f.a.id).lineageCurrent,false);
 assert.equal(f.biz.signals(f.reader).find(x=>x.id===f.a.id).claim,null);
 assert.equal(f.m.tick(f.manager).business.created,0);
});
test('source digest mismatch and revoked source reviewer block new business approval',t=>{
 const f=fixture(t),h=f.biz.propose(f.proposer,f.packet());f.biz.review(f.reviewer,h.id,review(h));
 f.store.db.prepare('UPDATE evidence_source SET excerpt=? WHERE workspace=? AND id=?').run('Synthetic tamper','A',f.a.sourceId);
 assert.throws(()=>f.biz.approve(f.approver,h.id,approval(h)),{status:409});
 const g=fixture(t),k=g.biz.propose(g.proposer,g.packet());g.biz.review(g.reviewer,k.id,review(k));g.store.revoke(g.sourceReviewer.id);
 assert.throws(()=>g.biz.approve(g.approver,k.id,approval(k)),{status:409});
});
