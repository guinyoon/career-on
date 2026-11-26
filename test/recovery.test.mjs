import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Ops} from '../src/ops.mjs';
import {Providers} from '../src/providers.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
import {createSnapshot,restoreIsolated} from '../src/recovery.mjs';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'guinyoon-recovery-')),root=join(dir,'source'),store=new Store(root,{initialize:true});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const owner=store.authenticate(store.provision({id:'owner',workspace:'A',scopes:['work:read','work:write']})),worker=store.authenticate(store.provision({id:'worker',workspace:'A',scopes:['runtime:worker']}));
 const work=new WorkStore(store),ops=new Ops(store),project=work.createProject(owner,{requestKey:'p',project:{title:'SYNTHETIC WORKER PILOT',kind:'internal',department:'H',status:'active'}});
 const task=(key)=>work.createTask(owner,project.id,{requestKey:key,task:{title:'SYNTHETIC PACKET CHECK',department:'H',roleSlot:'H-R002',acceptance:'Synthetic'}});
 const a=task('a'),b=task('b');
 syntheticEmployee(store,new People(store),worker,'H-R002',[a.id,b.id]);
 const r=ops.enqueue(owner,{taskId:a.id,expectedVersion:1,priority:100}),queued=ops.enqueue(owner,{taskId:b.id,expectedVersion:1}),claim=ops.claim(worker);
 new Providers(store).reserve(worker,r.id,{provider:'synthetic',generation:claim.run.generation});
 return {dir,root,store,r,queued,owner,ops};
}
test('online snapshot includes WAL, restore fences all credentials and uncertain work without changing source',async t=>{
 const f=fixture(t),snapshot=join(f.dir,'snapshot'),target=join(f.dir,'restored');
 const m=await createSnapshot(f.root,snapshot);assert.deepEqual(m.counts,{project:1,task:2,run:2});
 const r=await restoreIsolated(snapshot,target);assert.equal(r.fencedRuns,2);assert.equal(r.unknownRuns,1);assert.ok(r.revokedPrincipals>=5);
 assert.equal(r.productionAuthorized,false);assert.equal(existsSync(join(target,'ENTERPRISE')),false);assert.throws(()=>new Store(target));
 const db=new DatabaseSync(join(target,'enterprise.sqlite'),{readOnly:true});
 try{assert.equal(db.prepare('SELECT count(*) AS n FROM principal WHERE active=1').get().n,0);assert.equal(db.prepare('SELECT count(*) AS n FROM task_grant WHERE revoked_at IS NULL').get().n,0);assert.equal(db.prepare('SELECT status FROM run WHERE id=?').get(f.r.id).status,'blocked_unknown');assert.equal(db.prepare('SELECT status FROM run WHERE id=?').get(f.queued.id).status,'stale');assert.equal(db.prepare('SELECT state FROM provider_reservation').get().state,'unknown');assert.equal(db.prepare('SELECT count(*) AS n FROM run_log WHERE action=?').get('restore_fenced').n,2);}finally{db.close();}
 assert.equal(f.ops.listRuns(f.owner).find(x=>x.id===f.r.id).status,'running');assert.equal(f.store.db.prepare('SELECT state FROM provider_reservation').get().state,'reserved');
 await assert.rejects(restoreIsolated(snapshot,target),/destination exists/);
});
test('digest tampering and non-enterprise paths rejected without restoring',async t=>{
 const f=fixture(t),snapshot=join(f.dir,'snapshot'),target=join(f.dir,'restored');
 await assert.rejects(createSnapshot(f.dir,snapshot));
 await createSnapshot(f.root,snapshot);appendFileSync(join(snapshot,'snapshot.sqlite'),'tampered');
 await assert.rejects(restoreIsolated(snapshot,target),/digest mismatch/);assert.equal(existsSync(target),false);
});

test('standalone snapshot rejects unexpected sidecars rather than interpreting unverified WAL bytes',async t=>{
 const f=fixture(t),snapshot=join(f.dir,'snapshot'),target=join(f.dir,'restored');
 await createSnapshot(f.root,snapshot);
 for(const suffix of ['-wal','-shm','-journal']){
  const sidecar=join(snapshot,'snapshot.sqlite'+suffix);
  appendFileSync(sidecar,'unverified bytes');
  await assert.rejects(restoreIsolated(snapshot,target),/sidecar rejected/);
  assert.equal(existsSync(target),false);rmSync(sidecar);
 }
 const r=await restoreIsolated(snapshot,target);assert.equal(r.productionAuthorized,false);
});
