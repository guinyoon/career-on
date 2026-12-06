// P0-12 rehearsal (moved to V17 by P1-K2): scripts/migrate-enterprise-data-v17.mjs against synthetic V14/V13/V12 databases and a synthetic P1-D
// ledger file in temp directories only. Coverage moved here from test/migrate-enterprise-data-v14.test.mjs (P1-D2) when the
// V14 script was superseded. The script resolves .enterprise-data from its working directory, so every run
// uses cwd=<temp dir>; real data is never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,readdirSync,realpathSync,writeFileSync,existsSync,statSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Store,ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema} from '../src/schema-migration.mjs';
import {createSnapshot,restoreIsolated} from '../src/recovery.mjs';
import {WorkStore} from '../src/work.mjs';
import {INITIAL_INTAKE} from '../src/intake.mjs';
import {CANDIDATE_LEDGER_SCHEMA} from '../src/candidate-ledger-schema.mjs';
import {V1_API_SCHEMA} from '../src/v1-api-schema.mjs';
import {CANDIDATE_LEDGER_FILE,CandidateLedger} from '../src/intake/candidate-ledger.mjs';
import {SqliteIdempotencyStore} from '../src/api-v1/idempotency.mjs';
import {EventLog} from '../src/events/log.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const script=join(here,'..','scripts','migrate-enterprise-data-v17.mjs');
const fx=name=>JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/candidate/'+name+'.json',import.meta.url),'utf8'));
const scopes=['work:read','work:write','work:review','calendar:read','calendar:write'];
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const clock=()=>Date.parse('2026-12-02T03:00:00Z');
const run=(cwd,...args)=>{
 const r=spawnSync(process.execPath,[script,...args],{cwd,encoding:'utf8',windowsHide:true});
 const text=(r.status===0?r.stdout:r.stderr).trim();
 let json=null;try{json=JSON.parse(text);}catch{}
 return {code:r.status,json,stdout:r.stdout,stderr:r.stderr};
};
const tables=db=>db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
const dump=path=>{
 const db=new DatabaseSync(path,{readOnly:true});
 try{return Object.fromEntries(tables(db).map(n=>[n,db.prepare('SELECT * FROM "'+n+'"').all().map(x=>JSON.stringify(x)).sort()]));}finally{db.close();}
};
const version=path=>{const db=new DatabaseSync(path,{readOnly:true});try{return db.prepare('PRAGMA user_version').get().user_version;}finally{db.close();}};
const LEDGER_DROP='DROP TABLE candidate_observation; DROP TABLE candidate_batch_receipt;';
const V15_DROP='DROP TABLE collection_event; DROP TABLE collection_failure_receipt; DROP TABLE collection_event_feed; DROP TABLE v1_idempotency; DROP TABLE v1_event; DROP TABLE v1_event_feed;';
const V17_TABLES=['calendar_sync','discord_state_migration','discord_state_migration_row','external_link','integration_hook','integration_source','review_run','scrum_entry','source_cursor','team_vote','team_vote_ballot'];
const V17_DROP='DROP TABLE discord_state_migration_row; DROP TABLE discord_state_migration; DROP TABLE source_cursor; DROP TABLE integration_source; DROP TABLE integration_hook; DROP TABLE external_link; DROP TABLE team_vote_ballot; DROP TABLE team_vote; DROP TABLE scrum_entry; DROP TABLE review_run; DROP TABLE calendar_sync;';
const V15_TABLES=['collection_event','collection_event_feed','collection_failure_receipt','v1_event','v1_event_feed','v1_idempotency',...V17_TABLES].sort();

// A realistic V14 (or V13, V12) database: built by the real code (V15), populated through the real intake path, then the
// V15 objects (and for V13 the V14 objects, for V12 also the V13 object) removed and user_version pinned. inspectSchema
// verifies the pinned digest.
function fixture(t,{schemaVersion=14}={}){
 const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'p012-v15-migration-')));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const root=join(dir,'.enterprise-data'),db=join(root,'enterprise.sqlite');
 const store=new Store(root,{initialize:true}),work=new WorkStore(store);
 const token=store.provision({id:'synthetic-founder',workspace:'W',scopes});
 const p=store.authenticate(token);
 work.importIntake(p,INITIAL_INTAKE);
 store.db.prepare('INSERT INTO intake_receipt VALUES(?,?,?)').run('B','SYNTHETIC-OLD-BATCH','2026-11-01T00:00:00.000Z');
 store.close();
 const raw=new DatabaseSync(db);
 try{
  raw.exec(V17_DROP+' PRAGMA user_version=16');
  if(schemaVersion<=15)raw.exec('DROP TABLE collection_event; DROP TABLE collection_failure_receipt; DROP TABLE collection_event_feed; PRAGMA user_version=15');
  if(schemaVersion<=14)raw.exec('DROP TABLE v1_idempotency; DROP TABLE v1_event; DROP TABLE v1_event_feed; PRAGMA user_version=14');
  if(schemaVersion<=13)raw.exec(LEDGER_DROP+' PRAGMA user_version=13');
  if(schemaVersion===12)raw.exec('DROP TABLE intake_receipt_digest; PRAGMA user_version=12');
 }finally{raw.close();}
 mkdirSync(join(root,'backups'));
 for(const s of ['-wal','-shm','-journal'])assert.equal(existsSync(db+s),false,'fixture must be closed cleanly');
 writeFileSync(join(root,'founder.token'),token);
 return {dir,root,db,token};
}

// A P1-D standalone ledger file written the way P1-D wrote it (own schema, WAL, user_version 1), then closed.
function legacyLedger(root,batches,workspace='W'){
 const file=join(root,CANDIDATE_LEDGER_FILE),db=new DatabaseSync(file);
 try{
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');db.exec(CANDIDATE_LEDGER_SCHEMA);db.exec('PRAGMA user_version=1');
  const ledger=new CandidateLedger(db,workspace,{clock});
  for(const b of batches)ledger.record(b);
 }finally{db.close();}
 return file;
}
const detizen={schemaVersion:1,batchId:'B-run1-detizen',producer:'iseol.collector.detizen',observedAt:'2026-12-02T09:00:00+09:00',sourceHealth:'partial',
 candidates:[{listingId:'iseol:d1',title:'합성 공고 D1',sourceUrl:'https://portal.example/d1',organizerUrlHint:null,attachments:[],evidenceRefs:[]}]};

test('V14 and V13 fixtures are the pinned schemas; normal startup refuses them, the V13 ledger too',t=>{
 const f=fixture(t),g=fixture(t,{schemaVersion:13});
 const db=new DatabaseSync(f.db,{readOnly:true}),old=new DatabaseSync(g.db,{readOnly:true});
 try{
  const s=inspectSchema(db,ENTERPRISE_SCHEMAS);assert.equal(s.version,14);assert.equal(s.targetVersion,17);assert.equal(s.missingObjects,21);
  const o=inspectSchema(old,ENTERPRISE_SCHEMAS);assert.equal(o.version,13);assert.equal(o.missingObjects,25);
  assert.throws(()=>new CandidateLedger(old,'W'),/Enterprise schema V15 required/);
 }finally{db.close();old.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
 assert.throws(()=>new Store(g.root),/explicit reviewed migration required/);
});

test('plan is read-only: reports the added tables and a legacy ledger file, writes nothing and makes no backup',t=>{
 const f=fixture(t,{schemaVersion:13}),ledger=legacyLedger(f.root,[fx('batch'),detizen]),hash=sha(f.db),ledgerHash=sha(ledger);
 const r=run(f.dir,'--plan');
 assert.equal(r.code,0,r.stderr);
 assert.equal(r.json.status,'planned');assert.equal(r.json.changed,false);
 assert.deepEqual(r.json.plan.addTables,['candidate_batch_receipt','candidate_observation',...V15_TABLES].sort());
 assert.equal(r.json.plan.addObjects,25);
 assert.deepEqual({receipts:r.json.plan.legacyLedgerFile.receipts,observations:r.json.plan.legacyLedgerFile.observations},{receipts:2,observations:2});
 assert.equal(sha(f.db),hash);assert.equal(sha(ledger),ledgerHash);assert.equal(version(f.db),13);
 assert.deepEqual(readdirSync(join(f.root,'backups')),[]);
});

test('current V16 deployment upgrades explicitly to V17 with empty Discord state tables',t=>{
 const f=fixture(t,{schemaVersion:16});
 const result=run(f.dir,'--apply');
 assert.equal(result.code,0,result.stderr);
 assert.deepEqual([result.json.migration.from,result.json.migration.to,result.json.migration.addedObjects],[16,17,12]);
 assert.deepEqual(result.json.addedTables,V17_TABLES);
 const store=new Store(f.root);
 try{for(const n of V17_TABLES)assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM '+n).get().n,0);}
 finally{store.close();}
});

test('a V15 deployment upgrades explicitly to V17 with empty collection and Discord state tables',t=>{
 const f=fixture(t,{schemaVersion:15});
 const result=run(f.dir,'--apply');
 assert.equal(result.code,0,result.stderr);
 assert.deepEqual([result.json.migration.from,result.json.migration.to,result.json.migration.addedObjects],[15,17,15]);
 assert.deepEqual(result.json.addedTables,['collection_event','collection_event_feed','collection_failure_receipt',...V17_TABLES].sort());
 const store=new Store(f.root);
 try{assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM collection_failure_receipt').get().n,0);}
 finally{store.close();}
});

test('apply backs up first, migrates V14 to V15, preserves every row; replay and feed then work through Store; re-run is a no-op',t=>{
 const f=fixture(t);
 // Synthetic ledger rows exist before the migration and must survive it unchanged.
 {const s=new DatabaseSync(f.db);try{s.exec('PRAGMA foreign_keys=ON');new CandidateLedger(s,'W',{clock}).record(fx('batch'));}finally{s.close();}}
 const before=dump(f.db);
 const r=run(f.dir,'--apply');
 assert.equal(r.code,0,r.stderr);
 assert.equal(r.json.status,'migrated_and_verified');
 assert.deepEqual([r.json.migration.from,r.json.migration.to,r.json.migration.addedObjects],[14,17,21]);
 assert.deepEqual(r.json.addedTables,V15_TABLES);
 assert.equal(r.json.legacyLedgerFile,null);
 assert.equal(version(f.db),17);
 const after=dump(f.db);
 assert.deepEqual(Object.keys(after).filter(n=>!(n in before)).sort(),V15_TABLES);
 for(const n of V15_TABLES)assert.deepEqual(after[n],[]);
 for(const [name,rows] of Object.entries(before))assert.deepEqual(after[name],rows,'table changed: '+name);
 const backups=readdirSync(join(f.root,'backups'));
 assert.equal(backups.length,1);assert.match(backups[0],/^before-v17-discord-state-/);
 assert.equal(version(join(f.root,'backups',backups[0],'snapshot.sqlite')),14);
 assert.deepEqual(dump(join(f.root,'backups',backups[0],'snapshot.sqlite')),before);

 const store=new Store(f.root);
 try{
  assert.equal(store.migration.from,17);
  const ledger=new CandidateLedger(store.db,'W',{clock});
  assert.equal(ledger.record(fx('batch')).status,'replayed');
  const replay=new SqliteIdempotencyStore(store.db,{clock});
  replay.remember(SqliteIdempotencyStore.scope('jebris','POST','/v1/x','synthetic-key-01'),'sha256:'+'0'.repeat(64),{status:201,text:'{}',headers:{}});
  assert.equal(replay.size,1);
  assert.equal(new EventLog(store.db,{clock}).append({type:'decision.recorded',subjectRef:{kind:'decision',id:'DEC-1'}}).event.sequence,1);
 }finally{store.close();}

 const hash=sha(f.db),again=run(f.dir,'--apply');
 assert.equal(again.code,0,again.stderr);
 assert.equal(again.json.status,'already_current');assert.equal(again.json.backup,null);
 assert.equal(sha(f.db),hash);assert.equal(readdirSync(join(f.root,'backups')).length,1);
});

test('apply also migrates a V12 database (V13 and V14 scripts are superseded) and keeps legacy intake receipts digest-less',t=>{
 const f=fixture(t,{schemaVersion:12});
 const listed=run(f.dir,'--list-legacy-receipts');
 assert.equal(listed.code,0,listed.stderr);assert.equal(listed.json.schemaVersion,12);assert.equal(listed.json.count,2);
 const r=run(f.dir,'--apply');
 assert.equal(r.code,0,r.stderr);
 assert.deepEqual([r.json.migration.from,r.json.migration.to,r.json.migration.addedObjects],[12,17,26]);
 assert.deepEqual(r.json.addedTables,['candidate_batch_receipt','candidate_observation','intake_receipt_digest',...V15_TABLES].sort());
 assert.equal(r.json.legacyReceiptsWithoutDigest,2);assert.equal(r.json.legacyReceiptsBackfilled,0);
 const v15=run(f.dir,'--list-legacy-receipts');
 assert.equal(v15.json.schemaVersion,17);assert.deepEqual(v15.json.receipts,listed.json.receipts);
 // Legacy receipts still fail closed (409), a fresh batch gets a digest and stays idempotent.
 const store=new Store(f.root);
 try{
  const work=new WorkStore(store),p=store.authenticate(f.token);
  assert.throws(()=>work.importIntake(p,INITIAL_INTAKE),e=>e.status===409&&/no payload digest/.test(e.message));
  const fresh={id:'SYNTHETIC-NEW-BATCH',items:[{id:'SYN-NEW',project:{title:'Synthetic new',kind:'contest',department:'D',sourceUrl:'https://example.invalid/new',status:'intake'},task:{title:'Verify',department:'D',acceptance:'Evidence'}}]};
  assert.equal(work.importIntake(p,fresh).alreadyImported,false);
  assert.equal(work.importIntake(p,fresh).alreadyImported,true);
  // While the server holds the database open with uncheckpointed WAL frames: listing works, plan/apply refuse.
  assert.ok(statSync(f.db+'-wal').size>0);
  const live=run(f.dir,'--list-legacy-receipts');
  assert.equal(live.code,0,live.stderr);assert.deepEqual(live.json.receipts,listed.json.receipts);
  const plan=run(f.dir,'--plan');assert.equal(plan.code,1);assert.match(plan.json.reason,/non-empty -wal/);
 }finally{store.close();}
 // The reviewed V13 and V14 scripts cannot run against V15 code and refuse without any change.
 for(const old of ['13','14','16']){
  const r=spawnSync(process.execPath,[join(here,'..','scripts','migrate-enterprise-data-v'+old+'.mjs'),'--plan'],{cwd:f.dir,encoding:'utf8',windowsHide:true});
  assert.equal(r.status,1);assert.match(r.stderr,new RegExp('only targets schema V'+old+'; code is at V17'));
 }
});

test('import-ledger copies the P1-D file in one verified transaction; backups then cover ledger data',async t=>{
 const f=fixture(t),ledgerFile=legacyLedger(f.root,[fx('batch'),detizen]),ledgerHash=sha(ledgerFile);
 const early=run(f.dir,'--import-ledger');
 assert.equal(early.code,1);assert.match(early.json.reason,/requires a V17 database/);
 assert.equal(run(f.dir,'--apply').code,0);
 const plan=run(f.dir,'--plan');
 assert.equal(plan.json.status,'already_current');
 assert.deepEqual(plan.json.ledgerFile.plan,{receipts:{add:2,present:0},observations:{add:2,present:0},conflicts:[]});

 const before=dump(f.db);
 const r=run(f.dir,'--import-ledger');
 assert.equal(r.code,0,r.stderr);
 assert.equal(r.json.status,'imported_and_verified');
 assert.deepEqual(r.json.imported,{receipts:{add:2,present:0},observations:{add:2,present:0}});
 assert.equal(r.json.ledgerFile.keptInPlace,true);
 assert.equal(sha(ledgerFile),ledgerHash,'the legacy file is never modified');
 const after=dump(f.db);
 for(const [name,rows] of Object.entries(before))if(!name.startsWith('candidate_'))assert.deepEqual(after[name],rows,'table changed: '+name);
 assert.equal(after.candidate_batch_receipt.length,2);assert.equal(after.candidate_observation.length,2);
 assert.equal(readdirSync(join(f.root,'backups')).filter(n=>n.startsWith('before-v17-ledger-import-')).length,1);

 // Same idempotency as before the move: identical batch replays, changed payload is 409.
 const store=new Store(f.root);
 try{
  const ledger=new CandidateLedger(store.db,'W',{clock});
  assert.equal(ledger.record(fx('batch')).status,'replayed');
  assert.throws(()=>ledger.record(fx('batch-collision-same-id-different-payload')),{status:409});
  assert.equal(ledger.exportView().candidates.length,2);
 }finally{store.close();}

 const again=run(f.dir,'--import-ledger');
 assert.equal(again.code,0,again.stderr);assert.equal(again.json.status,'already_imported');assert.equal(again.json.backup,null);

 // Backup and isolated restore now carry the ledger rows; the manifest still names the un-archived legacy file.
 const snapshot=join(f.dir,'snapshot'),restored=join(f.dir,'restored');
 const manifest=await createSnapshot(f.root,snapshot);
 assert.deepEqual(manifest.uncoveredLegacyFiles,['candidate-ledger.db']);
 assert.equal(dump(join(snapshot,'snapshot.sqlite')).candidate_observation.length,2);
 await restoreIsolated(snapshot,restored);
 assert.deepEqual(dump(join(restored,'enterprise.sqlite')).candidate_observation,after.candidate_observation);
 rmSync(ledgerFile);
 const clean=await createSnapshot(f.root,join(f.dir,'snapshot2'));
 assert.equal(clean.uncoveredLegacyFiles,undefined);
});

test('import-ledger refuses conflicting rows, an open ledger file and a missing file without any change',t=>{
 const f=fixture(t);
 assert.equal(run(f.dir,'--apply').code,0);
 const missing=run(f.dir,'--import-ledger');
 assert.equal(missing.code,1);assert.match(missing.json.reason,/no legacy ledger file/);

 const store=new Store(f.root);
 try{new CandidateLedger(store.db,'W',{clock}).record(fx('batch-collision-same-id-different-payload'));}finally{store.close();}
 legacyLedger(f.root,[fx('batch')]);
 const hash=sha(f.db),backups=readdirSync(join(f.root,'backups')).length;
 const conflict=run(f.dir,'--import-ledger');
 assert.equal(conflict.code,1,conflict.stdout);
 assert.equal(conflict.json.status,'refused');assert.equal(conflict.json.conflicts.length,2);
 assert.equal(sha(f.db),hash);assert.equal(readdirSync(join(f.root,'backups')).length,backups);

 writeFileSync(join(f.root,CANDIDATE_LEDGER_FILE)+'-wal','synthetic uncheckpointed frames');
 const open=run(f.dir,'--import-ledger');
 assert.equal(open.code,1);assert.match(open.json.reason,/database must be closed/);
});

test('wrong versions and unsafe inputs are refused with exit 1 and no change; usage errors exit 2',async t=>{
 const refused=(f,pattern,mode='--apply')=>{
  const hash=existsSync(f.db)?sha(f.db):null,r=run(f.dir,mode);
  assert.equal(r.code,1,r.stdout+r.stderr);assert.equal(r.json?.status,'refused');assert.equal(r.json.changed,false);
  assert.match(r.json.reason,pattern);
  if(hash)assert.equal(sha(f.db),hash);
  if(existsSync(join(f.root,'backups')))assert.deepEqual(readdirSync(join(f.root,'backups')),[]);
 };
 await t.test('V11 database',t=>{const f=fixture(t,{schemaVersion:12}),db=new DatabaseSync(f.db);db.exec('DROP TABLE special_instruction_audit; DROP TABLE special_instruction; PRAGMA user_version=11');db.close();refused(f,/only a compatible V12-V16/);});
 await t.test('future version',t=>{const f=fixture(t),db=new DatabaseSync(f.db);db.exec('PRAGMA user_version=999');db.close();refused(f,/unsupported database version/);});
 await t.test('incompatible V14 schema',t=>{const f=fixture(t),db=new DatabaseSync(f.db);db.exec('ALTER TABLE run ADD COLUMN rogue TEXT');db.close();refused(f,/incompatible schema object/);});
 await t.test('V13 with the V14 tables already present but unversioned',t=>{const f=fixture(t,{schemaVersion:13}),db=new DatabaseSync(f.db);db.exec(CANDIDATE_LEDGER_SCHEMA);db.close();refused(f,/incompatible|only a compatible/);});
 await t.test('V14 with the V15 tables already present but unversioned',t=>{const f=fixture(t),db=new DatabaseSync(f.db);db.exec(V1_API_SCHEMA);db.close();refused(f,/incompatible|only a compatible/);});
 await t.test('open database (non-empty WAL)',t=>{const f=fixture(t);writeFileSync(f.db+'-wal','synthetic uncheckpointed frames');refused(f,/database must be closed/);});
 await t.test('not a database',t=>{const f=fixture(t);writeFileSync(f.db,'synthetic corrupted bytes, not sqlite '.repeat(200));refused(f,/not a database|malformed/);});
 await t.test('truncated database',t=>{const f=fixture(t);truncateSync(f.db,Math.floor(statSync(f.db).size/2));refused(f,/malformed|integrity|not a database|disk image/);});
 await t.test('foreign key violation',t=>{const f=fixture(t),db=new DatabaseSync(f.db);db.exec('PRAGMA foreign_keys=OFF');db.prepare("INSERT INTO task(workspace,id,project_id,version,data,status,updated_at) VALUES('W','ORPHAN','MISSING',1,'{}','open','2026-12-02T00:00:00Z')").run();db.close();refused(f,/foreign key/);});
 await t.test('hot rollback journal',t=>{const f=fixture(t);writeFileSync(f.db+'-journal','');refused(f,/database must be closed/);});
 await t.test('missing marker',t=>{const f=fixture(t);rmSync(join(f.root,'ENTERPRISE'));refused(f,/enterprise marker required/);});
 await t.test('no data directory',t=>{const dir=mkdtempSync(join(tmpdir(),'p1d2-empty-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));refused({dir,root:join(dir,'.enterprise-data'),db:join(dir,'.enterprise-data','enterprise.sqlite')},/data directory required/);});
 await t.test('missing backup directory',t=>{const f=fixture(t);rmSync(join(f.root,'backups'),{recursive:true});refused(f,/backup directory required/);});
 await t.test('legacy ledger file of an unknown version',t=>{const f=fixture(t),file=legacyLedger(f.root,[]),db=new DatabaseSync(file);db.exec('PRAGMA user_version=5');db.close();refused(f,/unsupported candidate ledger file version 5/,'--plan');});
 await t.test('usage',t=>{
  const f=fixture(t),hash=sha(f.db);
  for(const args of [[],['--force'],['--apply','--plan'],['apply']]){const r=run(f.dir,...args);assert.equal(r.code,2);assert.equal(r.json.status,'usage_error');}
  assert.equal(sha(f.db),hash);assert.equal(version(f.db),14);
 });
});
