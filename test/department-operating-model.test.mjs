import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {departmentOperatingModel,renderDepartmentOperatingModel} from '../src/department-operating-model.mjs';

test('department operating model covers all 14 departments and 163 planned roles without implying staffing',()=>{
 const model=departmentOperatingModel();
 assert.equal(model.status,'proposed_not_approved');
 assert.equal(model.departmentCount,14);
 assert.equal(model.roleSlotCount,163);
 assert.equal(model.departments.reduce((n,d)=>n+d.capacity,0),163);
 for(const d of model.departments){
  assert.ok(d.name&&d.mission&&d.outputs.length&&d.metrics.length&&d.boundaries.length&&d.partners.length);
  assert.equal(d.roles.length,d.capacity);
  assert.ok(d.roles.every(r=>r.id.startsWith(d.id+'-R')&&r.targetRank.startsWith('L')));
 }
 const contest=model.departments.find(d=>d.id==='D');
 const eligibility=contest.roles.find(r=>r.id==='D-R004');
 assert.equal(eligibility.role,'참가 적격성 담당');
 assert.match(eligibility.exercise,/모집 대상/);
 assert.ok(contest.boundaries.some(x=>x.includes('HOLD')));
 const audit=model.departments.find(d=>d.id==='J');
 assert.ok(audit.boundaries.some(x=>x.includes('이해충돌')));
});

test('generated department handbook is deterministic and labels all capacity/KPI data as proposed',()=>{
 const generated=renderDepartmentOperatingModel();
 const stored=readFileSync(new URL('../docs/department-operating-model.md',import.meta.url),'utf8').trimEnd();
 assert.equal(stored,generated.trimEnd());
 assert.match(generated,/not a staffing roster/);
 assert.match(generated,/Proposed KPIs \(not measured\)/);
 assert.match(generated,/D-R004/);
 assert.match(generated,/163 positions are planned capacity/);
});
