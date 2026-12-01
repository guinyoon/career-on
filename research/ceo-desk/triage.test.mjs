import test from 'node:test';
import assert from 'node:assert/strict';
import {deadlineState,buildTriage} from './triage.mjs';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const now='2026-12-01T13:39:00+09:00';
const p={id:'CP01',track:'submission_candidate',officialDeadlineReverified:true,deadline:'2026-12-01T18:00:00+09:00'};
test('verified timed deadline and KST offset',()=>{
  assert.deepEqual(deadlineState(p,now),{lane:'due_today',precision:'instant',kstDate:'2026-12-01',verified:true,remainingMinutes:261});
  assert.equal(deadlineState(p,'2026-12-01T09:00:00Z').lane,'expired');
});
test('date-only deadline never invents closing time',()=>{
  const q={...p,deadline:'2026-12-01'};
  assert.equal(deadlineState(q,'2026-12-01T23:59:00+09:00').lane,'due_today');
  assert.equal(deadlineState(q,now).remainingMinutes,null);
  assert.equal(deadlineState(q,'2026-12-02T00:00:00+09:00').lane,'expired');
});
test('unverified, invalid and retrospective are separate',()=>{
  assert.equal(deadlineState({...p,officialDeadlineReverified:false},now).lane,'verify_deadline');
  assert.equal(deadlineState({...p,deadline:'2026-02-30'},now).lane,'verify_deadline');
  assert.equal(deadlineState({...p,track:'retrospective'},now).lane,'retrospective');
  assert.throws(()=>deadlineState(p,'2026-12-01'));
});
test('UNKNOWN is a root blocker rather than a passed dependency',()=>{
  const task=(stage,status,gate,dependencies=[])=>({id:'CP01-'+stage,projectId:'CP01',status,gate,dependencies});
  const tasks=[task('R1','done','UNKNOWN'),task('R2','done','PASS'),task('R3','pending','UNKNOWN',['CP01-R1','CP01-R2']),task('P1','pending','UNKNOWN',['CP01-R3'])];
  const r=buildTriage([p],tasks,now).lanes.due_today[0];
  assert.deepEqual(r.awaitingGate,['CP01-R1']);
  assert.deepEqual(r.start,[]);
  assert.equal(r.bottlenecks[0].downstreamWaiting,2);
  assert.deepEqual(r.waiting[1].rootBlockers,['CP01-R1']);
  assert.equal(r.submissionAuthorized,false);
});
test('current portfolio reconciles without changing research records',()=>{
  const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
  const snapshots=['portfolio.json','work.json','workflow.json'].map(read);
  const r=buildTriage(JSON.parse(snapshots[0]).projects,JSON.parse(snapshots[1]).tasks,now);
  assert.equal(Object.values(r.lanes).flat().length,10);
  assert.equal(r.lanes.due_today[0].id,'CP01');
  assert.equal(r.lanes.retrospective.length,3);
  assert.equal(r.executionAuthorized,false);
  assert.equal(r.additionalSpendKrw,0);
  assert.deepEqual(['portfolio.json','work.json','workflow.json'].map(read),snapshots);
});
test('CLI exposes triage and rejects invalid dates or project filters',()=>{
  const entry=fileURLToPath(new URL('desk.mjs',import.meta.url));
  const run=(...args)=>spawnSync(process.execPath,[entry,...args],{encoding:'utf8'});
  const r=run('triage','CP01','--as-of',now);
  assert.equal(r.status,0,r.stderr);
  assert.equal(Object.values(JSON.parse(r.stdout).lanes).flat().length,1);
  assert.notEqual(run('triage','CP99').status,0);
  assert.notEqual(run('triage','--as-of','2026-12-01').status,0);
});
