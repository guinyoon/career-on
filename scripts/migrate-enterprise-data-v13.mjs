// P1-A2: explicit, reviewed V12 -> V13 migration of the enterprise database (.enterprise-data in the current directory).
// V13 adds one object: intake_receipt_digest (P1-A). Legacy intake receipts are NOT given a digest; the original payload
// is unknown, so importIntake keeps answering 409 for them until an operator reconciles them manually
// (docs/DEV-v1-staging-schema-v13-migration-2026-12-02.md).
//
// Usage (exactly one argument):
//   --plan                    read-only inspection; prints what --apply would do. No backup, no write.
//   --apply                   snapshot backup, then one transaction that adds the table and verifies every row before COMMIT.
//   --list-legacy-receipts    read-only; lists intake receipts that have no payload digest (V12 or V13 database; may run while the server is up).
// Exit codes: 0 planned / migrated and verified / already at V13 (no-op) / listed
//             1 refused before any change, or migration rolled back (database unchanged)
//             2 usage error
//             3 migration committed but post-commit verification failed: stop, restore from the printed backup
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {createSnapshot} from '../src/recovery.mjs';
import {ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema,migrateSchema} from '../src/schema-migration.mjs';

const MODES=['--plan','--apply','--list-legacy-receipts'],NEW_TABLE='intake_receipt_digest';
const fail=(code,status,reason,extra={})=>{console.error(JSON.stringify({status,reason,...extra},null,2));process.exit(code);};
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(path,dir)=>{try{const s=lstatSync(path);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile())&&same(realpathSync(path),path);}catch{return false;}};
const digest=value=>createHash('sha256').update(value).digest('hex');
const ok=db=>db.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok')&&db.prepare('PRAGMA foreign_key_check').all().length===0;
const canonicalRows=db=>{
 const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name),out={};
 for(const name of names){
  const rows=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').all();
  out[name]={count:rows.length,digest:digest(rows.map(x=>JSON.stringify(x)).sort().join('\n'))};
 }
 return out;
};
const legacyReceipts=(db,version)=>db.prepare(version>=13
 ?'SELECT r.workspace,r.batch_id AS batchId,r.imported_at AS importedAt FROM intake_receipt r LEFT JOIN intake_receipt_digest d ON d.workspace=r.workspace AND d.batch_id=r.batch_id WHERE d.batch_id IS NULL ORDER BY r.workspace,r.imported_at,r.batch_id'
 :'SELECT workspace,batch_id AS batchId,imported_at AS importedAt FROM intake_receipt ORDER BY workspace,imported_at,batch_id').all().map(x=>({...x}));
const summary=x=>({version:x.version,existingObjects:x.existingObjects,expectedObjects:x.expectedObjects,missingObjects:x.missingObjects});
const unchanged=(before,after)=>{
 const added=Object.keys(after).filter(n=>!(n in before));
 assert(added.length===1&&added[0]===NEW_TABLE&&after[NEW_TABLE].count===0,'migration must add exactly one empty '+NEW_TABLE+' table');
 for(const [name,prior] of Object.entries(before))assert(after[name]?.count===prior.count&&after[name]?.digest===prior.digest,'existing table changed during migration: '+name);
};

if(process.argv.length!==3||!MODES.includes(process.argv[2]))fail(2,'usage_error','exactly one argument required: '+MODES.join(' | '));
const mode=process.argv[2];
const root=resolve('.enterprise-data'),dbPath=join(root,'enterprise.sqlite'),backupRoot=join(root,'backups');

let before,rows,legacy;
try{
 assert(ordinary(root,true),'ordinary enterprise data directory required');
 assert(ordinary(join(root,'ENTERPRISE'),false)&&readFileSync(join(root,'ENTERPRISE'),'utf8').trim()==='careeron-enterprise-v1','enterprise marker required');
 assert(ordinary(dbPath,false),'ordinary enterprise database required');
 // A hot rollback journal or a non-empty WAL means an open writer or a crash: stop the server cleanly first.
 // Empty -wal/-shm files are left behind by any read-only open of a WAL database and carry no data.
 // The read-only legacy receipt listing may run against a live (WAL) database, so it skips the WAL checks.
 assert(!existsSync(dbPath+'-journal'),'database must be closed: stop the server, -journal sidecar present');
 if(mode!=='--list-legacy-receipts'){
  assert(!existsSync(dbPath+'-wal')||ordinary(dbPath+'-wal',false)&&lstatSync(dbPath+'-wal').size===0,'database must be closed: stop the server, non-empty -wal sidecar present');
  assert(!existsSync(dbPath+'-shm')||ordinary(dbPath+'-shm',false),'database must be closed: unexpected -shm sidecar');
  assert(ordinary(backupRoot,true),'ordinary existing backup directory required');
 }
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{
  before=inspectSchema(db,ENTERPRISE_SCHEMAS);
  assert(before.targetVersion===13,'this script only targets schema V13; code is at V'+before.targetVersion);
  assert(before.compatible&&(before.version===12&&before.missingObjects===1||before.version===13&&before.missingObjects===0),'only a compatible V12 (or already migrated V13) database is permitted; found V'+before.version);
  assert(ok(db),'pre-migration integrity or foreign key check failed');
  legacy=legacyReceipts(db,before.version);
  rows=canonicalRows(db);
 }finally{db.close();}
}catch(e){fail(1,'refused',e.message,{mode,database:dbPath,changed:false});}

const tables=Object.keys(rows).length,totalRows=Object.values(rows).reduce((n,x)=>n+x.count,0);
const common={database:dbPath,modelCalled:false,externalAuthorized:false,additionalSpendKrw:0};
if(mode==='--list-legacy-receipts'){
 console.log(JSON.stringify({status:'legacy_receipts_listed',schemaVersion:before.version,count:legacy.length,receipts:legacy,changed:false,...common},null,2));
 process.exit(0);
}
if(before.version===13){
 console.log(JSON.stringify({status:'already_current',mode,before:summary(before),legacyReceipts:legacy.length,tables,rows:totalRows,backup:null,changed:false,...common},null,2));
 process.exit(0);
}
if(mode==='--plan'){
 console.log(JSON.stringify({status:'planned',mode,before:summary(before),plan:{from:12,to:13,addObjects:[NEW_TABLE],backupDirectory:backupRoot,preservedTables:tables,preservedRows:totalRows,legacyReceiptsWithoutDigest:legacy.length,legacyReceiptsBackfilled:0},changed:false,...common},null,2));
 process.exit(0);
}

// --apply
const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const backupPath=join(backupRoot,'before-v13-intake-digest-'+stamp+'-'+randomUUID().slice(0,8));
let backup,migration;
try{backup=await createSnapshot(root,backupPath);}catch(e){fail(1,'refused','backup failed: '+e.message,{changed:false,...common});}
const db=new DatabaseSync(dbPath);
try{
 migration=migrateSchema(db,ENTERPRISE_SCHEMAS,{allowLegacyMigration:true,verifyBeforeCommit:(tx,inTx)=>{
  // Re-check inside the write lock: nothing may have changed since the read-only inspection.
  assert(inTx.version===12&&inTx.missingObjects===1,'database changed after inspection');
  assert(ok(tx),'in-transaction integrity or foreign key check failed');
  unchanged(rows,canonicalRows(tx));
 }});
}catch(e){db.close();fail(1,'rolled_back',e.message,{backup:{path:backupPath,sha256:backup.sha256},changed:false,...common});}
db.close();
try{
 assert(migration.from===12&&migration.to===13&&migration.addedObjects===1,'unexpected schema migration result');
 const check=new DatabaseSync(dbPath,{readOnly:true});
 try{
  const after=inspectSchema(check,ENTERPRISE_SCHEMAS);
  assert(after.version===13&&after.missingObjects===0,'V13 schema verification failed');
  assert(ok(check),'post-migration integrity or foreign key check failed');
  unchanged(rows,canonicalRows(check));
  const stillLegacy=legacyReceipts(check,13).length;
  assert(stillLegacy===legacy.length,'legacy receipts must not be given a digest');
  console.log(JSON.stringify({status:'migrated_and_verified',backup:{path:backupPath,sha256:backup.sha256,bytes:backup.bytes,counts:backup.counts},migration,before:summary(before),after:{...summary(after),integrity:'ok',foreignKeyViolations:0},preservedTables:tables,preservedRows:totalRows,legacyReceiptsWithoutDigest:stillLegacy,legacyReceiptsBackfilled:0,changed:true,...common},null,2));
 }finally{check.close();}
}catch(e){fail(3,'post_verification_failed',e.message+'; stop and restore from backup',{backup:{path:backupPath,sha256:backup.sha256},changed:true,...common});}
