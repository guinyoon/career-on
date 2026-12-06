import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createSnapshot,restoreIsolated} from '../src/recovery.mjs';
import {Store,ENTERPRISE_SCHEMAS,hash} from '../src/store.mjs';
import {BASE_SCHEMA,inspectSchema,migrateSchema,SCHEMA_VERSION} from '../src/schema-migration.mjs';
import {WORK_SCHEMA} from '../src/work-schema.mjs';
import {OPS_SCHEMA} from '../src/ops-schema.mjs';
import {WorkStore} from '../src/work.mjs';
import {Ops} from '../src/ops.mjs';
import {CompanyReadiness} from '../src/company-readiness.mjs';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'release-migration-')),root=join(dir,'legacy'),path=join(root,'enterprise.sqlite');
 mkdirSync(root);writeFileSync(join(root,'ENTERPRISE'),'careeron-enterprise-v1\n');
 const db=new DatabaseSync(path);db.exec(BASE_SCHEMA);db.exec(WORK_SCHEMA);db.exec(OPS_SCHEMA);
 const token='A'.repeat(43);db.prepare('INSERT INTO principal VALUES(?,?,?,?,1)').run('legacy-founder','legacy',hash(token),JSON.stringify(['work:read','work:write','calendar:read','calendar:write','work:review']));
 const fakeStore={db,require(p,scope){if(!JSON.parse(p.scopes).includes(scope))throw Error('scope');return p;}};
 const actor={id:'legacy-founder',workspace:'legacy',scopes:JSON.stringify(['work:read','work:write','calendar:read','calendar:write','work:review'])};
 const work=new WorkStore(fakeStore);
 const project=work.createProject(actor,{requestKey:'p',project:{title:'Legacy synthetic contest',sourceUrl:'https://example.invalid/contest',kind:'contest',department:'D',status:'active'}});
 const task=work.createTask(actor,project.id,{requestKey:'t',task:{title:'Legacy synthetic research',department:'D',roleSlot:'D-R004',acceptance:'Official source required'}});
 const now=Date.now();db.prepare("INSERT INTO run(workspace,id,task_id,task_version,status,priority,available_at,created_at,updated_at) VALUES(?,?,?,?, 'queued',50,?,?,?)").run('legacy','legacy-run',task.id,1,now,now,now);
 const baseline=()=>Object.fromEntries(['principal','project','task','run','work_history','work_outbox','work_request'].map(name=>[name,db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));
 const before=baseline();db.close();
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return {dir,root,path,token,before,project,task};
}
test('legacy calendar/work/queue schema migrates atomically without altering old rows or creating authority',t=>{
 const f=fixture(t),read=new DatabaseSync(f.path,{readOnly:true});
 try{const r=inspectSchema(read,ENTERPRISE_SCHEMAS);assert.equal(r.version,0);assert.ok(r.missingObjects>0);}finally{read.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const stillLegacy=new DatabaseSync(f.path,{readOnly:true});try{assert.equal(inspectSchema(stillLegacy,ENTERPRISE_SCHEMAS).version,0);}finally{stillLegacy.close();}
 const s=new Store(f.root,{allowLegacyMigration:true});
 try{
  assert.equal(s.migration.from,0);assert.equal(s.migration.to,SCHEMA_VERSION);assert.ok(s.migration.addedObjects>0);
  for(const [table,rows] of Object.entries(f.before))assert.deepEqual(s.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all(),rows);
  const p=s.authenticate(f.token),r=new CompanyReadiness(s).report(p);
  assert.equal(r.organization.active,0);assert.equal(r.operations.queued,1);assert.equal(r.productionReady,false);
  assert.throws(()=>s.require(p,'management:operate'),{status:403});
  const worker=s.authenticate(s.provision({id:'untrained',workspace:'legacy',scopes:['runtime:worker']}));
  assert.throws(()=>new Ops(s).claim(worker),/active employee required/);
 }finally{s.close();}
 const again=new Store(f.root);try{assert.equal(again.migration.from,SCHEMA_VERSION);assert.equal(again.migration.addedObjects,0);}finally{again.close();}
});
test('incompatible schema and future version fail without partial mutation',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 db.exec('ALTER TABLE run ADD COLUMN rogue TEXT');
 const before=db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all();
 assert.throws(()=>migrateSchema(db,ENTERPRISE_SCHEMAS),/incompatible/);
 assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all(),before);
 assert.equal(db.prepare('PRAGMA user_version').get().user_version,0);
 db.exec('PRAGMA user_version=999');db.close();
 assert.throws(()=>new Store(f.root),/unsupported database version/);
});
test('current version missing schema object cannot be silently repaired',t=>{
 const f=fixture(t),s=new Store(f.root,{allowLegacyMigration:true});s.db.exec('DROP TABLE improvement_review');s.close();
 assert.throws(()=>new Store(f.root),/schema objects missing/);
 const db=new DatabaseSync(f.path,{readOnly:true});try{assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='improvement_review'").get().n,0);}finally{db.close();}
});

test('legacy online snapshot restores as migrated but inert isolated copy; original rows and schema unchanged',async t=>{
 const f=fixture(t),snapshot=join(f.dir,'snapshot'),target=join(f.dir,'isolated');
 await createSnapshot(f.root,snapshot);
 const r=await restoreIsolated(snapshot,target);assert.equal(r.schemaMigration.from,0);assert.equal(r.schemaMigration.to,SCHEMA_VERSION);assert.ok(r.schemaMigration.addedObjects>0);assert.equal(r.fencedRuns,1);assert.equal(r.unknownRuns,0);assert.equal(r.revokedPrincipals,1);assert.equal(r.productionAuthorized,false);
 assert.throws(()=>new Store(target));
 const source=new DatabaseSync(f.path,{readOnly:true}),restored=new DatabaseSync(join(target,'enterprise.sqlite'),{readOnly:true});
 try{
  assert.equal(inspectSchema(source,ENTERPRISE_SCHEMAS).version,0);assert.equal(inspectSchema(restored,ENTERPRISE_SCHEMAS).version,SCHEMA_VERSION);
  for(const [table,rows] of Object.entries(f.before))assert.deepEqual(source.prepare('SELECT * FROM '+table+' ORDER BY rowid').all(),rows);
  assert.deepEqual(restored.prepare('SELECT * FROM project').all(),f.before.project);assert.deepEqual(restored.prepare('SELECT * FROM task').all(),f.before.task);
  assert.equal(restored.prepare('SELECT active FROM principal').get().active,0);assert.equal(restored.prepare('SELECT status FROM run').get().status,'stale');
 }finally{source.close();restored.close();}
});

test('pinned version 1 schema migrates only with explicit authorization and preserves records',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{
  for(const schema of ENTERPRISE_SCHEMAS.slice(0,-16))db.exec(schema);
  db.exec('PRAGMA user_version=1');
  assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).version,1);
  assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,68);
 }finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});try{
  assert.equal(s.migration.from,1);assert.equal(s.migration.to,SCHEMA_VERSION);
  assert.deepEqual(s.db.prepare('SELECT * FROM project').all(),f.before.project);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM business_signal_source').get().n,0);
 }finally{s.close();}
});

test('pinned version 2 schema migrates explicitly to incident review schema without authorizing execution',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{for(const schema of ENTERPRISE_SCHEMAS.slice(0,-15))db.exec(schema);db.exec('PRAGMA user_version=2');assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,67);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});try{assert.equal(s.migration.from,2);assert.equal(s.migration.to,SCHEMA_VERSION);assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);assert.equal(s.db.prepare('SELECT count(*) AS n FROM unknown_review').get().n,0);}finally{s.close();}
});

test('pinned version 3 migrates explicitly to contest workflow schema',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{for(const schema of ENTERPRISE_SCHEMAS.slice(0,-14))db.exec(schema);db.exec('PRAGMA user_version=3');assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,65);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});try{assert.equal(s.migration.from,3);assert.equal(s.migration.to,SCHEMA_VERSION);assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);}finally{s.close();}
});

test('pinned version 4 migrates explicitly to development workflow schema',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{for(const schema of ENTERPRISE_SCHEMAS.slice(0,-13))db.exec(schema);db.exec('PRAGMA user_version=4');assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,61);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});try{assert.equal(s.migration.from,4);assert.equal(s.migration.to,SCHEMA_VERSION);assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);}finally{s.close();}
});

test('pinned version 5 migrates explicitly to package inspection schema',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{for(const schema of ENTERPRISE_SCHEMAS.slice(0,-12))db.exec(schema);db.exec('PRAGMA user_version=5');assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,58);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});try{assert.equal(s.migration.from,5);assert.equal(s.migration.to,SCHEMA_VERSION);assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);assert.equal(s.db.prepare('SELECT count(*) AS n FROM package_inspection').get().n,0);}finally{s.close();}
});

test('pinned version 6 migrates explicitly to repository inspection schema',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{for(const schema of ENTERPRISE_SCHEMAS.slice(0,-11))db.exec(schema);db.exec('PRAGMA user_version=6');assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,57);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});try{assert.equal(s.migration.from,6);assert.equal(s.migration.to,SCHEMA_VERSION);assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);assert.equal(s.db.prepare('SELECT count(*) AS n FROM repository_inspection').get().n,0);}finally{s.close();}
});

test('pinned version 7 migrates explicitly through remediation, service-worker, communication and AI schemas',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{for(const schema of ENTERPRISE_SCHEMAS.slice(0,-10))db.exec(schema);db.exec('PRAGMA user_version=7');assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,56);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});
 try{assert.equal(s.migration.from,7);assert.equal(s.migration.to,SCHEMA_VERSION);assert.equal(s.migration.addedObjects,56);assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);assert.equal(s.db.prepare('SELECT count(*) AS n FROM academy_remediation').get().n,0);assert.equal(s.db.prepare('SELECT count(*) AS n FROM service_worker').get().n,0);}finally{s.close();}
});

test('pinned version 8 migrates explicitly through service-worker, communication and AI schemas',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{for(const schema of ENTERPRISE_SCHEMAS.slice(0,-9))db.exec(schema);db.exec('PRAGMA user_version=8');assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,55);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});
 try{
  assert.equal(s.migration.from,8);assert.equal(s.migration.to,SCHEMA_VERSION);assert.equal(s.migration.addedObjects,55);
  assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM service_worker').get().n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM company_channel').get().n,0);
 }finally{s.close();}
});

test('pinned version 9 migrates explicitly through communication, provider-account and AI schemas',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{for(const schema of ENTERPRISE_SCHEMAS.slice(0,-8))db.exec(schema);db.exec('PRAGMA user_version=9');assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,53);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});
 try{
  assert.equal(s.migration.from,9);assert.equal(s.migration.to,SCHEMA_VERSION);assert.equal(s.migration.addedObjects,53);
  assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM company_channel').get().n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM agent_provider_account').get().n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM provider_activity').get().n,0);
 }finally{s.close();}
});

test('pinned version 10 migrates explicitly to GPT employee-assignment and handoff schema',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{
  for(const schema of ENTERPRISE_SCHEMAS.slice(0,-7))db.exec(schema);
  db.exec('PRAGMA user_version=10');
  assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,38);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('employee_ai_assignment','gpt_handoff')").get().n,0);
 }finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});
 try{
  assert.equal(s.migration.from,10);assert.equal(s.migration.to,17);assert.equal(s.migration.addedObjects,38);
  assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM employee_ai_assignment').get().n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM gpt_handoff').get().n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM gpt_handoff_audit').get().n,0);
  assert.equal(s.db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{s.close();}
});
test('pinned version 11 migrates explicitly to special-instruction work-order schema',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{
  for(const schema of ENTERPRISE_SCHEMAS.slice(0,-6))db.exec(schema);
  db.exec('PRAGMA user_version=11');
  assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,30);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('special_instruction','special_instruction_audit')").get().n,0);
 }finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});
 try{
  assert.equal(s.migration.from,11);assert.equal(s.migration.to,17);assert.equal(s.migration.addedObjects,30);
  assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM special_instruction').get().n,0);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM special_instruction_audit').get().n,0);
  assert.equal(s.db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{s.close();}
});
test('pinned version 12 migrates explicitly to intake payload-digest schema; legacy receipts stay digest-less',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{
  for(const schema of ENTERPRISE_SCHEMAS.slice(0,-5))db.exec(schema);
  db.exec('PRAGMA user_version=12');
  db.prepare('INSERT INTO intake_receipt VALUES(?,?,?)').run('legacy','legacy-batch','2026-11-01T00:00:00.000Z');
  assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,26);
 }finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});
 try{
  assert.equal(s.migration.from,12);assert.equal(s.migration.to,17);assert.equal(s.migration.addedObjects,26);
  assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM intake_receipt').get().n,1);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM intake_receipt_digest').get().n,0);
  assert.equal(s.db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{s.close();}
});
test('pre-commit verifier failure rolls schema and version back atomically',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(BASE_SCHEMA);for(const schema of ENTERPRISE_SCHEMAS.slice(0,-9))db.exec(schema);db.exec('PRAGMA user_version=8');
  assert.throws(()=>migrateSchema(db,ENTERPRISE_SCHEMAS,{verifyBeforeCommit:(tx,baseline)=>{assert.equal(baseline.version,8);assert.equal(tx.isTransaction,true);assert.equal(tx.prepare('SELECT count(*) AS n FROM service_worker').get().n,0);assert.equal(tx.prepare('SELECT count(*) AS n FROM company_channel').get().n,0);throw Error('synthetic verifier rejection');}}),/synthetic verifier rejection/);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,8);
  assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,55);
  const applied=migrateSchema(db,ENTERPRISE_SCHEMAS,{verifyBeforeCommit:(tx,baseline)=>{assert.equal(baseline.version,8);assert.equal(tx.isTransaction,true);assert.equal(tx.prepare('SELECT count(*) AS n FROM service_worker').get().n,0);assert.equal(tx.prepare('SELECT count(*) AS n FROM company_channel').get().n,0);}});
  assert.deepEqual({from:applied.from,to:applied.to,addedObjects:applied.addedObjects},{from:8,to:17,addedObjects:55});
  assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,0);
 }finally{db.close();}
});
test('pinned version 14 migrates explicitly to the /v1 durability schema (idempotency ledger and event feed)',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{
  for(const schema of ENTERPRISE_SCHEMAS.slice(0,-3))db.exec(schema);
  db.exec('PRAGMA user_version=14');
  assert.equal(inspectSchema(db,ENTERPRISE_SCHEMAS).missingObjects,21);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name LIKE 'v1_%'").get().n,0);
 }finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 const s=new Store(f.root,{allowLegacyMigration:true});
 try{
  assert.equal(s.migration.from,14);assert.equal(s.migration.to,17);assert.equal(s.migration.addedObjects,21);
  assert.deepEqual(s.db.prepare('SELECT * FROM run').all(),f.before.run);
  for(const table of ['v1_idempotency','v1_event','v1_event_feed'])assert.equal(s.db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
  assert.equal(s.db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{s.close();}
});
test('a V14 database whose pinned objects were altered is refused (V14 digest is pinned)',t=>{
 const f=fixture(t),db=new DatabaseSync(f.path);
 try{
  for(const schema of ENTERPRISE_SCHEMAS.slice(0,-3))db.exec(schema);
  db.exec('DROP INDEX candidate_observation_listing; PRAGMA user_version=14');
  assert.throws(()=>inspectSchema(db,ENTERPRISE_SCHEMAS),/schema objects missing/);
 }finally{db.close();}
});
