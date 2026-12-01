import test from 'node:test';
import assert from 'node:assert/strict';
import {architectureBlueprints} from '../src/architecture-blueprints.mjs';
import {inspectArchitecture} from '../src/architecture-inspection.mjs';

test('founder blueprints expose complete, connected, truth-labelled architecture views',()=>{
 const data=architectureBlueprints();
 assert.equal(data.version,'blueprint-v1');
 assert.deepEqual(data.views.map(v=>v.id),['overview','business','data','governance','organization']);
 const statuses=new Set(['observed','partial','proposed','blocked','approval']);
 for(const view of data.views){
  assert.ok(view.groups.length>0,view.id);
  assert.ok(view.nodes.length>0,view.id);
  const ids=new Set(view.nodes.map(n=>n.id));
  assert.equal(ids.size,view.nodes.length,view.id+' duplicate node');
  for(const n of view.nodes){assert.ok(statuses.has(n.status),view.id+':'+n.id);assert.ok(n.description.length>10);}
  for(const e of view.edges){assert.ok(ids.has(e.from),view.id+':'+e.from);assert.ok(ids.has(e.to),view.id+':'+e.to);}
 }
 const org=data.views.find(v=>v.id==='organization');
 assert.equal(org.nodes.filter(n=>n.id.startsWith('department-')&&n.id!=='department-founder').length,14);
 assert.equal(data.organization.departmentCount,14);
 assert.equal(data.organization.plannedRoleSlots,163);
 assert.equal(org.nodes.filter(n=>n.status==='proposed').reduce((sum,n)=>sum+n.capacity,0),163);
 const business=data.views.find(v=>v.id==='business');
 assert.equal(business.nodes.find(n=>n.id==='provider-dispatch').status,'blocked');
 assert.equal(business.nodes.find(n=>n.id==='external-release').status,'approval');
 assert.ok(data.limitations.length>0);
});

test('repeated blueprint reads do not accumulate duplicate views',()=>{const a=architectureBlueprints(),b=architectureBlueprints();assert.deepEqual(b.views.map(v=>v.id),a.views.map(v=>v.id));assert.equal(new Set(b.views.map(v=>v.id)).size,b.views.length);});

test('architecture API projection retains static scan and adds blueprints without runtime claims',()=>{
 const result=inspectArchitecture();
 assert.ok(result.moduleCount>100);
 assert.ok(result.blueprints.views.some(v=>v.id==='overview'));
 assert.equal(result.modelCalled,false);
 assert.equal(result.productionVerified,false);
});

