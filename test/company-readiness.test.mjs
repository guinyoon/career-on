import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {CompanyReadiness} from '../src/company-readiness.mjs';
import {People} from '../src/people.mjs';
import {Academy} from '../src/academy.mjs';
import {Management} from '../src/management.mjs';
import {allCriteria,syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {makeServer} from '../src/server.mjs';
test('readiness distinguishes registered roles, synthetic active records, actual competence and release blockers',async t=>{
 const root=mkdtempSync(join(tmpdir(),'guinyoon-ready-')),store=new Store(join(root,'db'),{initialize:true});
 const p=(id,scopes,workspace='A')=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const reader=p('reader',['work:read']),other=p('other',['work:read'],'B'),worker=p('worker',['runtime:worker']),worker2=p('worker2',['runtime:worker']),manager=p('manager',['management:operate']),registrar=p('registrar',['people:manage']),assessor=p('assessor',['people:assess']),grantor=p('grantor',['people:grant','people:activate']);
 const people=new People(store),a=new Academy(store),readiness=new CompanyReadiness(store);
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 const r=readiness.report(reader.p);assert.equal(r.organization.roles,163);assert.equal(r.organization.manuals,42);assert.equal(r.organization.departments.length,14);assert.equal(r.organization.active,0);assert.equal(r.productionReady,false);
 syntheticEmployee(store,people,worker.p,'I-R006',[]);
 const e=people.register(registrar.p,{roleSlot:'C-R004',principalId:worker2.p.id});a.enroll(registrar.p,e.id);
 for(let stage=1;stage<=7;stage++){const x=a.submit(worker2.p,{stage,body:'Synthetic stage '+stage});a.review(assessor.p,x.id,{digest:x.digest,rubric:{accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory:{security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'},evidence:'Synthetic only'});}
 people.assess(assessor.p,e.id,{criteria:allCriteria,evidence:'Synthetic'});people.activate(grantor.p,e.id);
 new Management(store).tick(manager.p);
 const after=readiness.report(reader.p);assert.equal(after.organization.active,2);assert.equal(after.organization.recordedTrainingComplete,2);assert.equal(after.organization.actualModelCompetenceVerified,null);assert.equal(after.operations.recentCycleObserved,true);assert.equal(after.productionReady,false);
 assert.equal(readiness.report(other.p).organization.active,0);
 assert.throws(()=>readiness.report(worker.p),{status:403});
 const url='http://127.0.0.1:'+server.address().port+'/api/company/readiness';
 assert.equal((await fetch(url,{headers:{Authorization:'Bearer '+worker.token}})).status,403);
 const response=await fetch(url,{headers:{Authorization:'Bearer '+reader.token}});assert.equal(response.status,200);assert.equal((await response.json()).productionReady,false);
});

test('V1 scope report separates intake, approved project stage readiness and V2 deferral, with workspace isolation',async t=>{
 const root=mkdtempSync(join(tmpdir(),'v1-report-')),store=new Store(join(root,'db'),{initialize:true});t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const owner=p('owner-v1',['work:read','work:write']),other=p('other-v1',['work:read'],'B');
 const report=new CompanyReadiness(store);
 const {WorkStore}=await import('../src/work.mjs'),{DevelopmentWorkflow}=await import('../src/development-workflow.mjs');
 const planner=p('v1-planner',['workflow:configure']),approver=p('v1-approver',['development:approve','work:write']),work=new WorkStore(store),flow=new DevelopmentWorkflow(store);
 const contest=work.createProject(owner,{requestKey:'contest',project:{title:'Contest intake',kind:'contest',department:'D',status:'intake',sourceUrl:'https://example.invalid/contest'}});
 const dev=work.createProject(owner,{requestKey:'dev',project:{title:'Development',kind:'development',department:'H',status:'active',sourceUrl:'https://github.com/example/fixture'}});
 work.createProject(owner,{requestKey:'internal',project:{title:'V2 internal',kind:'internal',department:'I',status:'active'}});
 const row=id=>report.report(owner).v1.projects.find(x=>x.id===id);
 assert.equal(report.report(owner).v1.projectCount,2);assert.equal(row(contest.id).next,'verify_intake');assert.equal(row(contest.id).deadlineKst,null);
 assert.equal(row(dev.id).next,'prepare_brief');
 const brief=flow.propose(planner,dev.id,{projectVersion:1,repositories:[{url:dev.sourceUrl,baseCommit:'a'.repeat(40)}],goal:'Fixture',acceptance:'Fixture',constraints:'No remote',areas:['backend'],dueDay:null});
 assert.equal(row(dev.id).next,'independent_scope_approval');
 flow.approve(approver,dev.id,{projectVersion:1,digest:brief.digest,checks:{ownership:'PASS',scope:'PASS',baseline:'PASS',isolation:'PASS'},reason:'Synthetic approval'});
 assert.deepEqual(row(dev.id).readyStages,['baseline']);assert.equal(row(dev.id).next,'assign_or_execute');
 store.revoke(approver.id);assert.equal(row(dev.id).next,'recheck_approved_scope');assert.equal(row(dev.id).counts.ready,0);
 assert.equal(report.report(other).v1.projectCount,0);
 assert.equal(report.report(owner).resources.optimizationTeam.id,'H-resource-optimization');assert.equal(report.report(owner).resources.optimizationTeam.automaticDeletion,false);
 assert.equal(report.report(owner).v1.release,'V1');assert.equal(report.report(owner).v1.v2Deferred,true);
 assert.equal(report.report(owner).gates.find(g=>g.id==='market_and_sales').state,'DEFERRED');
});

test('source candidate attaches only to matching existing project and is not an approved deadline',async t=>{
 const {WorkStore}=await import('../src/work.mjs'),{INITIAL_INTAKE}=await import('../src/intake.mjs');
 const root=mkdtempSync(join(tmpdir(),'v1-candidate-')),store=new Store(join(root,'db'),{initialize:true});t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const p=store.authenticate(store.provision({workspace:'A',id:'reader',scopes:['work:read','work:write','calendar:write']}));
 new WorkStore(store).importIntake(p,INITIAL_INTAKE);
 const r=new CompanyReadiness(store).report(p).v1;
 const seoul=r.projects.find(x=>x.id==='IN-009');
 assert.equal(seoul.deadlineKst,null);assert.equal(seoul.next,'verify_intake');assert.equal(seoul.intakeCandidate.deadlineKst,'2026-11-29T23:59+09:00');assert.equal(seoul.intakeCandidate.productionAuthorized,false);
 const other=store.authenticate(store.provision({workspace:'B',id:'other',scopes:['work:read']}));
 assert.equal(new CompanyReadiness(store).report(other).v1.projectCount,0);
});
