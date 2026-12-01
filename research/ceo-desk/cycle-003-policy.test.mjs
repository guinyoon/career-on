import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluate,ready} from './cycle-003-policy.mjs';
const names=['eligibility','problem','novelty','feasibility','value','safety','spec','review'];
const base=()=>({gates:Object.fromEntries(names.map(k=>[k,'PASS'])),overlap:'no_core_duplicate_in_scope',score:95,evidence:Object.fromEntries(names.map(k=>[k,['fixture:'+k]]))});
for(const k of names){
 test('FAIL '+k+' cannot be offset by score',()=>{let x=base();x.gates[k]='FAIL';assert.equal(evaluate(x).decision,'REWORK')});
 test('UNKNOWN '+k+' blocks acceptance',()=>{let x=base();x.gates[k]='UNKNOWN';assert.equal(evaluate(x).decision,'HOLD')});
}
test('evidenced core duplicate rejected',()=>assert.equal(evaluate({...base(),overlap:'confirmed_core_duplicate'}).decision,'REJECT'));
test('unevidenced core duplicate held',()=>assert.equal(evaluate({...base(),overlap:'confirmed_core_duplicate',evidence:{}}).decision,'HOLD'));
test('partial feature similarity held',()=>assert.equal(evaluate({...base(),overlap:'similar_feature'}).decision,'HOLD'));
test('unknown overlap held',()=>assert.equal(evaluate({...base(),overlap:'unknown'}).decision,'HOLD'));
test('missing evidence held',()=>assert.equal(evaluate({...base(),evidence:{}}).decision,'HOLD'));
test('score below target held',()=>assert.equal(evaluate({...base(),score:89}).decision,'HOLD'));
test('unscored candidate held',()=>assert.equal(evaluate({...base(),score:null}).decision,'HOLD'));
test('acceptance is not execution authorization',()=>assert.equal(evaluate(base()).executionAuthorized,false));
test('acceptance category',()=>assert.equal(evaluate(base()).decision,'RESEARCH_ACCEPTANCE_CANDIDATE'));
test('bad score invalid',()=>assert.throws(()=>evaluate({...base(),score:101})));
test('missing gate invalid',()=>{const x=base();delete x.gates.review;assert.throws(()=>evaluate(x))});
test('confirmed fatal infeasibility rejected',()=>{const x=base();x.fatalReason='infeasible_core';x.evidence.fatal=['fixture'];assert.equal(evaluate(x).decision,'REJECT')});
test('fatal assertion without evidence held',()=>assert.equal(evaluate({...base(),fatalReason:'ineligible'}).decision,'HOLD'));
const t={status:'pending',dependencies:['A']};
const dep={id:'A',status:'done',gate:'PASS',evidence:['fixture'],finishedAt:'2026-12-01'};
test('done UNKNOWN not ready',()=>assert.equal(ready(t,[{...dep,gate:'UNKNOWN'}]),false));
test('no evidence not ready',()=>assert.equal(ready(t,[{...dep,evidence:[]}]),false));
test('missing dependency not ready',()=>assert.equal(ready(t,[]),false));
test('PASS evidence permits next research task',()=>assert.equal(ready(t,[dep]),true));
