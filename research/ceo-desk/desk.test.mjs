import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=dirname(fileURLToPath(import.meta.url));
function run(...args){const r=spawnSync(process.execPath,[join(root,'desk.mjs'),...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
test('verify remains read-only',()=>{const x=run('verify');assert.equal(x.ok,true);assert.equal(x.executionAuthorized,false);});
test('next separates active work from startable work',()=>{const x=run('next');assert.ok(x.continue.length>0);assert.ok(Array.isArray(x.start));assert.ok(x.continue.every(t=>t.status==='in_progress'));assert.ok(x.start.every(t=>t.status==='pending'));});
test('next can filter one project',()=>{const x=run('next','CP06');assert.ok(x.continue.every(t=>t.projectId==='CP06'));assert.ok(x.start.every(t=>t.projectId==='CP06'));});
test('resume includes active blocked and unresolved work',()=>{const x=run('resume');assert.ok(x.inProgress.length>0);assert.ok(x.blocked.length>0);assert.ok(x.completedAwaitingGate.length>0);});
test('attention never treats UNKNOWN as passed',()=>{const x=run('attention');assert.ok(x.completedAwaitingGate.every(t=>t.gate!=='PASS'));});
test('status counters reconcile to task total',()=>{const x=run('status');assert.equal(Object.values(x.counts).reduce((a,b)=>a+b,0),100);assert.equal(x.executionAuthorized,false);});
test('packet returns source-backed project work',()=>{const x=run('packet','CP04');assert.equal(x.project.id,'CP04');assert.ok(x.work.length>0);assert.ok(Object.keys(x.sources).length>0);});
test('help lists recovery commands',()=>{const x=run('help');assert.ok(x.commands.includes('resume [CP01]'));});
