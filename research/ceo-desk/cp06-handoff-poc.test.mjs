import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluate,compare} from './cp06-handoff-poc.mjs';
const cases=JSON.parse(readFileSync(new URL('cp06-handoff-cases.json',import.meta.url),'utf8'));
for(const s of cases)test(s.id,()=>{
 const out=evaluate(s);
 assert.equal(out.decision,s.expected);
 assert.equal(out.currentOwner,'sending_team');
 assert.equal(out.transferAuthorized,false);
 assert.equal(out.physicalControl,false);
});
test('reservation alone does not prove safe handoff',()=>{
 const r=compare(cases);
 assert.equal(r.filter(x=>x.baseline===x.expected).length,2);
 assert.equal(r.filter(x=>x.proposed===x.expected).length,10);
});
