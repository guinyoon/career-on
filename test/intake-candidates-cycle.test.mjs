// P1-D2: scripts/candidate-ledger-cycle.mjs (collect -> record -> export, one run per scheduler start). Every run uses
// --batches-file with synthetic batches, so the network collector is never started.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {hostname,tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {acquireLock,parseArgs} from '../scripts/candidate-ledger-cycle.mjs';

const script=fileURLToPath(new URL('../scripts/candidate-ledger-cycle.mjs',import.meta.url));
const fixture=name=>JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/candidate/'+name+'.json',import.meta.url),'utf8'));
const failed={schemaVersion:1,batchId:'B-run1-detizen',producer:'iseol.collector.detizen',observedAt:'2026-12-02T09:00:00+09:00',sourceHealth:'failed',candidates:[]};

function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'candidate-cycle-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const root=join(dir,'enterprise');
 const store=new Store(root,{initialize:true});
 writeFileSync(join(root,'founder.token'),store.provision({id:'collector',workspace:'W',scopes:['work:read','work:write']}));
 store.close();
 const batches=(name,value)=>{const file=join(dir,name);writeFileSync(file,typeof value==='string'?value:JSON.stringify(value));return file;};
 const out=join(dir,'export.json');
 const run=(...args)=>{
  const r=spawnSync(process.execPath,[script,'--root',root,...args],{encoding:'utf8',windowsHide:true});
  let json=null;try{json=JSON.parse(r.stdout.trim());}catch{}
  return {code:r.status,json,err:r.stderr};
 };
 const receipts=()=>{const db=new DatabaseSync(join(root,'enterprise.sqlite'),{readOnly:true});try{return db.prepare('SELECT count(*) AS n FROM candidate_batch_receipt').get().n;}finally{db.close();}};
 return {dir,root,out,run,batches,receipts};
}

test('a cycle records the batches, writes the export atomically and releases the lock; a resend replays',t=>{
 const f=setup(t),input=f.batches('run1.json',[fixture('batch'),failed]);
 const first=f.run('--batches-file',input,'--out',f.out);
 assert.equal(first.code,0,first.err);
 assert.deepEqual([first.json.status,first.json.created,first.json.replayed],['completed',2,0]);
 const view=JSON.parse(readFileSync(f.out,'utf8'));
 assert.equal(view.kind,'candidate-ledger-export');assert.equal(view.candidates.length,1);
 assert.deepEqual(view.incompleteSources,['iseol.collector.detizen','iseol.contest-feed@2.0.0']);
 assert.equal(existsSync(join(f.root,'candidate-ledger-cycle.lock')),false);
 const again=f.run('--batches-file',input);
 assert.equal(again.code,0,again.err);
 assert.deepEqual([again.json.created,again.json.replayed,again.json.export],[0,2,null]);
 assert.equal(f.receipts(),2);
});

test('a conflicting batch exits 3 but the other batches are recorded and the export is refreshed',t=>{
 const f=setup(t);
 assert.equal(f.run('--batches-file',f.batches('a.json',fixture('batch'))).code,0);
 const r=f.run('--batches-file',f.batches('b.json',[fixture('batch-collision-same-id-different-payload'),failed]),'--out',f.out);
 assert.equal(r.code,3,r.err);
 assert.deepEqual([r.json.created,r.json.conflicts],[1,1]);
 assert.equal(r.json.results[0].error,'idempotency_conflict');
 assert.equal(JSON.parse(readFileSync(f.out,'utf8')).candidates[0].title,fixture('batch').candidates[0].title);
});

test('a failed collection records nothing and leaves the previous export untouched so it goes stale',t=>{
 const f=setup(t);
 writeFileSync(f.out,'previous export');
 const r=f.run('--batches-file',f.batches('broken.json','{not json'),'--out',f.out);
 assert.equal(r.code,1);assert.equal(r.json.status,'failed');assert.match(r.json.reason,/not valid JSON/);
 assert.equal(readFileSync(f.out,'utf8'),'previous export');
 assert.equal(f.receipts(),0);
 assert.equal(existsSync(join(f.root,'candidate-ledger-cycle.lock')),false);
});

test('overlapping cycles: a live lock holder makes the next start exit 4 without work; a dead holder is cleared',t=>{
 const f=setup(t),lock=join(f.root,'candidate-ledger-cycle.lock'),input=f.batches('run.json',fixture('batch'));
 writeFileSync(lock,JSON.stringify({pid:process.pid,host:hostname(),startedAt:new Date().toISOString()}));
 const held=f.run('--batches-file',input,'--out',f.out);
 assert.equal(held.code,4,held.err);assert.equal(held.json.status,'locked');
 assert.equal(f.receipts(),0);assert.equal(existsSync(f.out),false);assert.equal(existsSync(lock),true);

 // Another host's lock is never broken automatically.
 writeFileSync(lock,JSON.stringify({pid:1,host:'other-host.invalid',startedAt:new Date().toISOString()}));
 assert.equal(f.run('--batches-file',input).code,4);

 const gone=spawnSync(process.execPath,['-e','process.exit(0)']).pid;
 writeFileSync(lock,JSON.stringify({pid:gone,host:hostname(),startedAt:'2026-12-01T00:00:00.000Z'}));
 const resumed=f.run('--batches-file',input);
 assert.equal(resumed.code,0,resumed.err);assert.equal(f.receipts(),1);assert.equal(existsSync(lock),false);
});

test('lock helper and arguments fail closed',t=>{
 const dir=mkdtempSync(join(tmpdir(),'candidate-cycle-lock-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'x.lock'),release=acquireLock(file);
 assert.equal(typeof release,'function');
 assert.equal(acquireLock(file),null);
 release();assert.equal(existsSync(file),false);
 writeFileSync(file,'garbage');assert.equal(acquireLock(file),null,'an unreadable lock is never removed');
 assert.throws(()=>parseArgs(['--root']),/Usage/);
 assert.throws(()=>parseArgs(['--collect-timeout-minutes','0']),/Usage/);
 assert.throws(()=>parseArgs(['--out','a','--out','b']),/Usage/);
 assert.equal(parseArgs([]).root,'.enterprise-data');
});

test('a V13 database is refused (exit 1) before anything is recorded',t=>{
 const f=setup(t),db=new DatabaseSync(join(f.root,'enterprise.sqlite'));
 db.exec('DROP TABLE discord_state_migration_row; DROP TABLE discord_state_migration; DROP TABLE source_cursor; DROP TABLE integration_source; DROP TABLE integration_hook; DROP TABLE external_link; DROP TABLE team_vote_ballot; DROP TABLE team_vote; DROP TABLE scrum_entry; DROP TABLE review_run; DROP TABLE calendar_sync; DROP TABLE collection_event; DROP TABLE collection_failure_receipt; DROP TABLE collection_event_feed; DROP TABLE v1_idempotency; DROP TABLE v1_event; DROP TABLE v1_event_feed; DROP TABLE candidate_observation; DROP TABLE candidate_batch_receipt; PRAGMA user_version=13');db.close();
 const r=f.run('--batches-file',f.batches('run.json',fixture('batch')),'--out',f.out);
 assert.equal(r.code,1);assert.match(r.json.reason,/explicit reviewed migration required/);
 assert.equal(existsSync(f.out),false);
});
