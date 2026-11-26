import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {Academy} from '../src/academy.mjs';
import {People} from '../src/people.mjs';
import {Professional,roleContract} from '../src/professional.mjs';
import {departmentExpertise,expertiseIndex,consultationGuide} from '../src/department-expertise.mjs';
import {makeServer} from '../src/server.mjs';
import {roleSlots} from '../src/roster.mjs';
const p=(store,id,scopes,workspace='A')=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
test('all departments have distinct learning objectives and practical acceptance criteria; every original role receives its own department curriculum',()=>{
 const idx=expertiseIndex();
 assert.equal(idx.departments.length,14);assert.equal(idx.departments.reduce((n,d)=>n+d.unitCount,0),70);
 assert.equal(idx.verifiedCompetence,false);
 const units=new Set();
 for(const d of idx.departments){
  const c=departmentExpertise(d.department);assert.equal(c.digest,idx.digest);assert.ok(c.capstone.acceptance&&c.capstone.deliverable);
  for(const u of c.units){assert.ok(u.knowledge&&u.application&&u.criticalFailure);units.add(u.id);}
  for(const a of c.consultations){const guide=consultationGuide(d.department,a.department);assert.equal(guide.suggestedRoute,true);assert.equal(guide.expected,a.expected);assert.equal(guide.toolAuthority,false);}
 }
 assert.equal(units.size,70);
 for(const role of roleSlots()){const c=roleContract(role.id);assert.equal(c.departmentStudy.department,role.department);assert.equal(c.departmentStudy.verifiedCompetence,false);assert.equal(c.toolAuthority,false);}
 const before=departmentExpertise('I');before.units[0].title='modified';assert.notEqual(departmentExpertise('I').units[0].title,'modified');
 assert.equal(departmentExpertise('Z'),null);assert.equal(consultationGuide('I','I'),null);assert.equal(consultationGuide('Z','C'),null);
 for(const a of idx.departments)for(const b of idx.departments)if(a.department!==b.department){const g=consultationGuide(a.department,b.department);assert.ok(g.handoff.requestFields.includes('sourceRefs'));assert.ok(g.handoff.responseFields.includes('limitations'));assert.equal(g.externalAuthorized,false);}
 assert.equal(consultationGuide('I','C').suggestedRoute,true);
 assert.equal(consultationGuide('I','G').suggestedRoute,false);
});
test('candidate collaboration is educational only and exposed after common training; no new work scope or qualification',async t=>{
 const root=mkdtempSync(join(tmpdir(),'department-study-')),store=new Store(join(root,'db'),{initialize:true});
 const manager=p(store,'manager',['people:manage']),assessor=p(store,'assessor',['people:assess']),worker=p(store,'worker',['runtime:worker']),reader=p(store,'reader',['work:read']);
 const a=new Academy(store),people=new People(store),professional=new Professional(store);
 people.register(manager.p,{roleSlot:'I-R006',principalId:worker.p.id});
 assert.throws(()=>a.consultation(worker.p,'C'),{status:404});
 assert.throws(()=>professional.expertise(worker.p,'I'),{status:403});
 const rubric={accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory={security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'};
 for(let stage=1;stage<=2;stage++){const x=a.submit(worker.p,{stage,body:'Explicit synthetic exercise '+stage});a.review(assessor.p,x.id,{digest:x.digest,rubric,mandatory,evidence:'Synthetic only'});}
 assert.equal(a.packet(worker.p).nextStage,3);assert.ok(a.packet(worker.p).collaborationStudy.rules.length);
 assert.equal(a.consultation(worker.p,'C').from,'I');assert.throws(()=>a.consultation(worker.p,'I'),{status:404});
 assert.throws(()=>a.practice(worker.p,'C-P01'),{status:404});
 const server=makeServer(store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{await new Promise(ok=>server.close(ok));store.close();rmSync(root,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 const req=(actor,path)=>fetch(base+path,{headers:{Authorization:'Bearer '+actor.token}});
 const index=await req(reader,'/api/professional/expertise');assert.equal(index.status,200);assert.equal((await index.json()).departments.length,14);
 const finance=await req(reader,'/api/professional/expertise?department=I');assert.equal((await finance.json()).units.length,5);
 assert.equal((await req(worker,'/api/professional/expertise?department=I')).status,403);
 const guide=await req(worker,'/api/academy/consultation?to=C');assert.equal(guide.status,200);assert.equal((await guide.json()).toolAuthority,false);
 assert.equal((await req(worker,'/api/professional/consultation?from=I&to=C')).status,403);
 assert.equal((await req(reader,'/api/professional/expertise?department=Z')).status,404);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM task_grant').get().n,0);
});
