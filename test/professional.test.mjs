import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {Professional,roleContract,practiceContract} from '../src/professional.mjs';
import {Academy} from '../src/academy.mjs';
import {People} from '../src/people.mjs';
const p=(store,id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
test('all 163 original professional contracts and 42 manuals linked exactly; permissions and capability not inferred',t=>{
 const root=mkdtempSync(join(tmpdir(),'professional-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const reader=p(store,'reader',['work:read']),worker=p(store,'worker',['runtime:worker']);
 const prof=new Professional(store),idx=prof.index(reader);
 assert.equal(idx.roles.length,163);assert.equal(idx.manuals.length,42);
 assert.equal(new Set(idx.manuals.map(x=>x.id)).size,42);
 assert.equal(new Set(idx.roles.map(x=>x.id)).size,163);
 for(const role of idx.roles){
  const r=roleContract(role.id);assert.ok(r.knowledge&&r.judgment&&r.deliverable);assert.equal(r.practiceCandidates.length,3);assert.equal(r.verifiedCompetence,false);assert.equal(r.toolAuthority,false);
 }
 for(const m of idx.manuals){const manual=prof.practice(reader,m.id);assert.ok(manual.contractText&&manual.acceptanceTest);assert.ok(roleContract(m.owner).practiceCandidates.some(x=>x.id===m.id&&x.owned));assert.equal(manual.verifiedPractice,false);}
 assert.equal(practiceContract('A-P99'),null);assert.throws(()=>prof.index(worker),{status:403});
 assert.throws(()=>prof.role(reader,'A-R999'),{status:404});
});
test('academy provides scoped department practice only after common stages',t=>{
 const root=mkdtempSync(join(tmpdir(),'professional-academy-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const manager=p(store,'manager',['people:manage']),assessor=p(store,'assessor',['people:assess']),worker=p(store,'worker',['runtime:worker']);
 const people=new People(store),a=new Academy(store),e=people.register(manager,{roleSlot:'I-R006',principalId:worker.id});a.enroll(manager,e.id);
 assert.ok(a.packet(worker).stageBrief);assert.equal(a.packet(worker).professionalContract,null);
 assert.throws(()=>a.practice(worker,'I-P01'),{status:404});
 const rubric={accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory={security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'};
 for(let stage=1;stage<=4;stage++){const x=a.submit(worker,{stage,body:'Synthetic stage '+stage});a.review(assessor,x.id,{digest:x.digest,rubric,mandatory,evidence:'Synthetic assessment only'});}
 const packet=a.packet(worker);assert.equal(packet.nextStage,5);assert.equal(packet.professionalContract.id,'I-R006');assert.ok(packet.professionalContract.knowledge);
 assert.ok(a.practice(worker,'I-P01').procedure);assert.throws(()=>a.practice(worker,'A-P01'),{status:404});
});

test('role-specific tool discovery shares admission policy across all 163 roles without authorizing work',async()=>{
 const {roleSlots}=await import('../src/roster.mjs'),{LOCAL_TOOLS,roleMayConfigureTool,toolCandidatesForRole}=await import('../src/tool-catalog.mjs');
 for(const r of roleSlots()){
  const contract=roleContract(r.id),tools=contract.toolCandidates;
  assert.deepEqual(tools,toolCandidatesForRole(r.id));
  for(const tool of Object.keys(LOCAL_TOOLS))assert.equal(tools.some(x=>x.tool===tool),roleMayConfigureTool(tool,{department:r.department,roleSlot:r.id}));
  assert.ok(tools.every(x=>x.executionAuthorized===false&&x.competenceVerified===false&&x.requiresCurrentGrant&&x.requiresApprovedPlan));
  assert.equal(tools.some(x=>x.tool==='project-schedule'),r.department==='B');
  assert.equal(tools.some(x=>x.tool==='cashflow-forecast'),r.department==='I');
  assert.equal(tools.some(x=>x.tool==='conversion-analysis'),['C','E','F','K'].includes(r.department));
  assert.equal(tools.some(x=>x.optionalProject),r.id==='I-R006');
 }
 assert.deepEqual(toolCandidatesForRole('Z-R001'),[]);
 assert.equal(roleMayConfigureTool('sample-summary',{department:'B',roleSlot:'I-R006'}),false);
 assert.equal(roleMayConfigureTool('unknown',{department:'I',roleSlot:'I-R006'}),false);
});
