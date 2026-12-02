// P1-A2 rehearsal: scripts/migrate-enterprise-data-v13.mjs against synthetic V12 databases in temp directories only.
// The script resolves .enterprise-data from its working directory, so every run uses cwd=<temp dir>; real data is never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,readdirSync,realpathSync,writeFileSync,existsSync,truncateSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Store,ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {BASE_SCHEMA,inspectSchema} from '../src/schema-migration.mjs';
import {WorkStore} from '../src/work.mjs';
import {INITIAL_INTAKE} from '../src/intake.mjs';

const script=join(dirname(fileURLToPath(import.meta.url)),'..','scripts','migrate-enterprise-data-v13.mjs');
const scopes=['work:read','work:write','work:review','calendar:read','calendar:write'];
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const run=(cwd,...args)=>{
 const r=spawnSync(process.execPath,[script,...args],{cwd,encoding:'utf8'});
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

// A realistic V12 database: built by the real code (V13), populated through the real intake path, then the single
// V13 object is removed and user_version pinned to 12. inspectSchema verifies it against the pinned V12 digest.
function fixture(t,{schemaVersion=12}={}){
 const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'p1a2-v13-migration-')));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const root=join(dir,'.enterprise-data'),db=join(root,'enterprise.sqlite');
 const store=new Store(root,{initialize:true}),work=new WorkStore(store);
 const token=store.provision({id:'synthetic-founder',workspace:'A',scopes});
 const p=store.authenticate(token);
 work.importIntake(p,INITIAL_INTAKE);
 work.createProject(p,{requestKey:'manual',project:{title:'Synthetic manual project',kind:'contest',department:'D',sourceUrl:'https://example.invalid/manual',status:'intake'}});
 store.db.prepare('INSERT INTO intake_receipt VALUES(?,?,?)').run('B','SYNTHETIC-OLD-BATCH','2026-11-01T00:00:00.000Z');
 store.close();
 const raw=new DatabaseSync(db);
 try{
  raw.exec('DROP TABLE intake_receipt_digest; PRAGMA user_version=12');
  if(schemaVersion===11){raw.exec('DROP TABLE special_instruction_audit; DROP TABLE special_instruction; PRAGMA user_version=11');}
 }finally{raw.close();}
 mkdirSync(join(root,'backups'));
 for(const s of ['-wal','-shm','-journal'])assert.equal(existsSync(db+s),false,'fixture must be closed cleanly');
 return {dir,root,db,token};
}

test('V12 fixture is the pinned V12 schema and normal startup refuses it',t=>{
 const f=fixture(t);
 const db=new DatabaseSync(f.db,{readOnly:true});
 try{const s=inspectSchema(db,ENTERPRISE_SCHEMAS);assert.equal(s.version,12);assert.equal(s.targetVersion,13);assert.equal(s.missingObjects,1);}finally{db.close();}
 assert.throws(()=>new Store(f.root),/explicit reviewed migration required/);
});

test('plan is read-only: reports one added table and legacy receipts, writes nothing and makes no backup',t=>{
 const f=fixture(t),hash=sha(f.db);
 const r=run(f.dir,'--plan');
 assert.equal(r.code,0,r.stderr);
 assert.equal(r.json.status,'planned');assert.equal(r.json.changed,false);
 assert.deepEqual(r.json.plan.addObjects,['intake_receipt_digest']);
 assert.equal(r.json.plan.legacyReceiptsWithoutDigest,2);assert.equal(r.json.plan.legacyReceiptsBackfilled,0);
 assert.equal(sha(f.db),hash);assert.equal(version(f.db),12);
 assert.deepEqual(readdirSync(join(f.root,'backups')),[]);
});

test('apply backs up first, migrates to V13, preserves every row, keeps legacy receipts fail-closed; re-run is a no-op',t=>{
 const f=fixture(t),before=dump(f.db);
 const r=run(f.dir,'--apply');
 assert.equal(r.code,0,r.stderr);
 assert.equal(r.json.status,'migrated_and_verified');
 assert.deepEqual(r.json.migration.from,12);assert.equal(r.json.migration.to,13);assert.equal(r.json.migration.addedObjects,1);
 assert.equal(r.json.after.version,13);assert.equal(r.json.after.missingObjects,0);
 assert.equal(r.json.legacyReceiptsWithoutDigest,2);assert.equal(r.json.legacyReceiptsBackfilled,0);

 // Schema and data: every pre-existing table row-for-row identical; only the new, empty table added.
 assert.equal(version(f.db),13);
 const after=dump(f.db);
 assert.deepEqual(Object.keys(after).filter(n=>!(n in before)),['intake_receipt_digest']);
 assert.deepEqual(after.intake_receipt_digest,[]);
 for(const [name,rows] of Object.entries(before))assert.deepEqual(after[name],rows,'table changed: '+name);
 assert.ok(before.project.length>=11&&before.task.length>=10&&before.intake_receipt.length===2&&before.calendar.length>0);

 // Backup exists, is the untouched V12 database, and matches its manifest.
 const backups=readdirSync(join(f.root,'backups'));
 assert.equal(backups.length,1);assert.match(backups[0],/^before-v13-intake-digest-/);
 const snap=join(f.root,'backups',backups[0]),manifest=JSON.parse(readFileSync(join(snap,'manifest.json'),'utf8'));
 assert.equal(r.json.backup.path,snap);assert.equal(manifest.sha256,sha(join(snap,'snapshot.sqlite')));assert.equal(r.json.backup.sha256,manifest.sha256);
 assert.equal(version(join(snap,'snapshot.sqlite')),12);
 assert.deepEqual(dump(join(snap,'snapshot.sqlite')),before);

 // Normal startup now works; the legacy batch still fails closed, a fresh batch gets a digest and stays idempotent.
 const store=new Store(f.root);
 try{
  const work=new WorkStore(store),p=store.authenticate(f.token);
  assert.equal(store.migration.from,13);assert.equal(store.migration.addedObjects,0);
  assert.throws(()=>work.importIntake(p,INITIAL_INTAKE),e=>e.status===409&&/no payload digest/.test(e.message));
  const fresh={id:'SYNTHETIC-NEW-BATCH',items:[{id:'SYN-NEW',project:{title:'Synthetic new',kind:'contest',department:'D',sourceUrl:'https://example.invalid/new',status:'intake'},task:{title:'Verify',department:'D',acceptance:'Evidence'}}]};
  assert.equal(work.importIntake(p,fresh).alreadyImported,false);
  assert.equal(work.importIntake(p,fresh).alreadyImported,true);
 }finally{store.close();}

 // Idempotent re-run: no-op, no new backup, database bytes unchanged.
 const hash=sha(f.db),again=run(f.dir,'--apply');
 assert.equal(again.code,0,again.stderr);
 assert.equal(again.json.status,'already_current');assert.equal(again.json.changed,false);assert.equal(again.json.backup,null);
 assert.equal(again.json.legacyReceipts,2);
 assert.equal(sha(f.db),hash);assert.equal(readdirSync(join(f.root,'backups')).length,1);
 const plan=run(f.dir,'--plan');assert.equal(plan.code,0);assert.equal(plan.json.status,'already_current');
});

test('list-legacy-receipts is read-only and lists receipts without a digest on V12 and V13',t=>{
 const f=fixture(t),hash=sha(f.db);
 const v12=run(f.dir,'--list-legacy-receipts');
 assert.equal(v12.code,0,v12.stderr);assert.equal(v12.json.schemaVersion,12);assert.equal(v12.json.count,2);
 assert.deepEqual(v12.json.receipts.map(x=>[x.workspace,x.batchId]).sort(),[['A',INITIAL_INTAKE.id],['B','SYNTHETIC-OLD-BATCH']].sort());
 assert.equal(sha(f.db),hash);
 assert.equal(run(f.dir,'--apply').code,0);
 const v13=run(f.dir,'--list-legacy-receipts');
 assert.equal(v13.code,0);assert.equal(v13.json.schemaVersion,13);assert.deepEqual(v13.json.receipts,v12.json.receipts);
 // While the server holds the database open with uncheckpointed WAL frames: listing works, plan/apply refuse.
 const store=new Store(f.root);
 try{
  const p=store.authenticate(f.token);
  new WorkStore(store).importIntake(p,{id:'SYNTHETIC-LIVE',items:[{id:'SYN-LIVE',project:{title:'Synthetic live',kind:'contest',department:'D',sourceUrl:'https://example.invalid/live',status:'intake'},task:{title:'Verify',department:'D',acceptance:'Evidence'}}]});
  assert.ok(statSync(f.db+'-wal').size>0);
  const live=run(f.dir,'--list-legacy-receipts');
  assert.equal(live.code,0,live.stderr);assert.deepEqual(live.json.receipts,v12.json.receipts);
  const plan=run(f.dir,'--plan');assert.equal(plan.code,1);assert.match(plan.json.reason,/non-empty -wal/);
 }finally{store.close();}
});

test('wrong versions, corrupted and unsafe inputs are refused with exit 1 and no change; usage errors exit 2',async t=>{
 const refused=(f,pattern,mode='--apply')=>{
  const hash=existsSync(f.db)?sha(f.db):null,r=run(f.dir,mode);
  assert.equal(r.code,1,r.stdout+r.stderr);assert.equal(r.json?.status,'refused');assert.equal(r.json.changed,false);
  assert.match(r.json.reason,pattern);
  if(hash)assert.equal(sha(f.db),hash);
  if(existsSync(join(f.root,'backups')))assert.deepEqual(readdirSync(join(f.root,'backups')),[]);
 };
 await t.test('V11 database',t=>{const f=fixture(t,{schemaVersion:11});refused(f,/only a compatible V12/);refused(f,/only a compatible V12/,'--plan');});
 await t.test('future version',t=>{const f=fixture(t),db=new DatabaseSync(f.db);db.exec('PRAGMA user_version=999');db.close();refused(f,/unsupported database version/);});
 await t.test('incompatible V12 schema',t=>{const f=fixture(t),db=new DatabaseSync(f.db);db.exec('ALTER TABLE run ADD COLUMN rogue TEXT');db.close();refused(f,/incompatible schema object/);});
 await t.test('V12 with the V13 table already present but unversioned',t=>{const f=fixture(t),db=new DatabaseSync(f.db);db.exec(ENTERPRISE_SCHEMAS.at(-1));db.close();refused(f,/incompatible|only a compatible V12/);});
 await t.test('not a database',t=>{const f=fixture(t);writeFileSync(f.db,'synthetic corrupted bytes, not sqlite '.repeat(200));refused(f,/not a database|malformed/);});
 await t.test('truncated database',t=>{const f=fixture(t);truncateSync(f.db,Math.floor(statSync(f.db).size/2));refused(f,/malformed|integrity|not a database|disk image/);});
 await t.test('foreign key violation',t=>{const f=fixture(t),db=new DatabaseSync(f.db);db.exec('PRAGMA foreign_keys=OFF');db.prepare("INSERT INTO task(workspace,id,project_id,version,data,status,updated_at) VALUES('A','ORPHAN','MISSING',1,'{}','open','2026-12-02T00:00:00Z')").run();db.close();refused(f,/foreign key/);});
 await t.test('open database (non-empty WAL)',t=>{const f=fixture(t);writeFileSync(f.db+'-wal','synthetic uncheckpointed frames');refused(f,/database must be closed/);});
 await t.test('hot rollback journal',t=>{const f=fixture(t);writeFileSync(f.db+'-journal','');refused(f,/database must be closed/);});
 await t.test('missing marker',t=>{const f=fixture(t);rmSync(join(f.root,'ENTERPRISE'));refused(f,/enterprise marker required/);});
 await t.test('missing backup directory',t=>{const f=fixture(t);rmSync(join(f.root,'backups'),{recursive:true});refused(f,/backup directory required/);});
 await t.test('no data directory',t=>{const dir=mkdtempSync(join(tmpdir(),'p1a2-empty-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));refused({dir,root:join(dir,'.enterprise-data'),db:join(dir,'.enterprise-data','enterprise.sqlite')},/data directory required/);});
 await t.test('usage',t=>{
  const f=fixture(t),hash=sha(f.db);
  for(const args of [[],['--force'],['--apply','--plan'],['apply']]){const r=run(f.dir,...args);assert.equal(r.code,2);assert.equal(r.json.status,'usage_error');}
  assert.equal(sha(f.db),hash);assert.equal(version(f.db),12);
 });
});
