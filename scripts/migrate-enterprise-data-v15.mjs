// P0-12/P0-11: explicit, reviewed migration of the enterprise database (.enterprise-data in the current directory) to V15.
// V15 adds the /v1 durability objects (src/v1-api-schema.mjs: v1_idempotency, v1_event, v1_event_feed + 3 indexes): durable
// Idempotency-Key replay and the event feed. All three tables start empty; nothing existing is rewritten.
// It supersedes migrate-enterprise-data-v14.mjs (which refuses by itself once the code targets V15) and keeps its coverage:
// V12 and V13 databases are migrated in the same single transaction (adding intake_receipt_digest and the candidate ledger
// tables as V14 did); legacy intake receipts are NOT given a digest. --import-ledger and --list-legacy-receipts moved here.
// A P1-D standalone ledger file (.enterprise-data/candidate-ledger.db) is never touched by --apply; --import-ledger copies
// its rows into the ledger tables as a separate reviewed step. The file itself is left in place for the operator to archive.
//
// Usage (exactly one argument):
//   --plan                    read-only inspection of the schema step and of a legacy ledger file. No backup, no write.
//   --apply                   snapshot backup, then one transaction that adds the missing objects and verifies every row before COMMIT.
//   --import-ledger           V15 only: snapshot backup, then one transaction that copies the legacy ledger rows and re-reads
//                             every one of them before COMMIT. Conflicting rows refuse the whole import. Re-run is a no-op.
//   --list-legacy-receipts    read-only; lists intake receipts that have no payload digest (V12-V15; may run while the server is up).
// Exit codes: 0 planned / migrated and verified / imported and verified / already current (no-op) / listed
//             1 refused before any change, or rolled back (database unchanged)
//             2 usage error
//             3 committed but post-commit verification failed: stop, restore from the printed backup
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {createSnapshot} from '../src/recovery.mjs';
import {ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema,migrateSchema,schemaManifest} from '../src/schema-migration.mjs';
import {CANDIDATE_LEDGER_FILE,importCandidateLedgerRows,planCandidateLedgerImport,readLegacyCandidateLedger} from '../src/intake/candidate-ledger.mjs';

const MODES=['--plan','--apply','--import-ledger','--list-legacy-receipts'];
const fail=(code,status,reason,extra={})=>{console.error(JSON.stringify({status,reason,...extra},null,2));process.exit(code);};
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(path,dir)=>{try{const s=lstatSync(path);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile())&&same(realpathSync(path),path);}catch{return false;}};
const digest=value=>createHash('sha256').update(value).digest('hex');
const ok=db=>db.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok')&&db.prepare('PRAGMA foreign_key_check').all().length===0;
const tableNames=db=>db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
const canonicalRows=db=>{
 const out={};
 for(const name of tableNames(db)){
  const rows=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').all();
  out[name]={count:rows.length,digest:digest(rows.map(x=>JSON.stringify(x)).sort().join('\n'))};
 }
 return out;
};
const legacyReceipts=(db,version)=>db.prepare(version>=13
 ?'SELECT r.workspace,r.batch_id AS batchId,r.imported_at AS importedAt FROM intake_receipt r LEFT JOIN intake_receipt_digest d ON d.workspace=r.workspace AND d.batch_id=r.batch_id WHERE d.batch_id IS NULL ORDER BY r.workspace,r.imported_at,r.batch_id'
 :'SELECT workspace,batch_id AS batchId,imported_at AS importedAt FROM intake_receipt ORDER BY workspace,imported_at,batch_id').all().map(x=>({...x}));
const summary=x=>({version:x.version,existingObjects:x.existingObjects,expectedObjects:x.expectedObjects,missingObjects:x.missingObjects});
// Tables V15 code expects that the database lacks: exactly what this migration adds (all must be new and empty).
const expectedTables=new Set(schemaManifest(ENTERPRISE_SCHEMAS).expected.filter(x=>x.type==='table').map(x=>x.name));
const unchanged=(before,after,added)=>{
 const actual=Object.keys(after).filter(n=>!(n in before)).sort();
 assert(JSON.stringify(actual)===JSON.stringify(added),'migration must add exactly '+added.join(', '));
 for(const name of added)assert(after[name].count===0,'new table not empty: '+name);
 for(const [name,prior] of Object.entries(before))assert(after[name]?.count===prior.count&&after[name]?.digest===prior.digest,'existing table changed during migration: '+name);
};
const closed=path=>{
 assert(!existsSync(path+'-journal'),'database must be closed: stop the server, -journal sidecar present');
 assert(!existsSync(path+'-wal')||ordinary(path+'-wal',false)&&lstatSync(path+'-wal').size===0,'database must be closed: stop the server, non-empty -wal sidecar present');
 assert(!existsSync(path+'-shm')||ordinary(path+'-shm',false),'database must be closed: unexpected -shm sidecar');
};

if(process.argv.length!==3||!MODES.includes(process.argv[2]))fail(2,'usage_error','exactly one argument required: '+MODES.join(' | '));
const mode=process.argv[2];
const root=resolve('.enterprise-data'),dbPath=join(root,'enterprise.sqlite'),backupRoot=join(root,'backups'),ledgerPath=join(root,CANDIDATE_LEDGER_FILE);
const common={database:dbPath,modelCalled:false,externalAuthorized:false,additionalSpendKrw:0};

let before,rows,legacy,addTables,ledgerFile=null,ledgerRows=null;
try{
 assert(ordinary(root,true),'ordinary enterprise data directory required');
 assert(ordinary(join(root,'ENTERPRISE'),false)&&readFileSync(join(root,'ENTERPRISE'),'utf8').trim()==='careeron-enterprise-v1','enterprise marker required');
 assert(ordinary(dbPath,false),'ordinary enterprise database required');
 // The read-only receipt listing may run against a live (WAL) database; every other mode needs a closed database.
 assert(!existsSync(dbPath+'-journal'),'database must be closed: stop the server, -journal sidecar present');
 if(mode!=='--list-legacy-receipts'){closed(dbPath);assert(ordinary(backupRoot,true),'ordinary existing backup directory required');}
 if(mode==='--plan'||mode==='--import-ledger'){
  if(existsSync(ledgerPath)){
   assert(ordinary(ledgerPath,false),'ordinary legacy ledger file required');
   closed(ledgerPath);
   ledgerRows=readLegacyCandidateLedger(ledgerPath);
   ledgerFile={path:ledgerPath,receipts:ledgerRows.receipts.length,observations:ledgerRows.observations.length};
  }else assert(mode!=='--import-ledger','no legacy ledger file to import: '+ledgerPath);
 }
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{
  before=inspectSchema(db,ENTERPRISE_SCHEMAS);
  assert(before.targetVersion===15,'this script only targets schema V15; code is at V'+before.targetVersion);
  assert(before.compatible&&[12,13,14,15].includes(before.version),'only a compatible V12, V13 or V14 (or already migrated V15) database is permitted; found V'+before.version);
  assert(mode!=='--import-ledger'||before.version===15,'--import-ledger requires a V15 database: run --apply first');
  if(before.version<15)assert(ok(db),'pre-migration integrity or foreign key check failed');
  legacy=legacyReceipts(db,before.version);
  rows=canonicalRows(db);
  addTables=[...expectedTables].filter(n=>!(n in rows)).sort();
  if(ledgerRows&&before.version===15)ledgerFile.plan=planCandidateLedgerImport(db,ledgerRows);
 }finally{db.close();}
}catch(e){fail(1,'refused',e.message,{mode,changed:false,...common});}

const tables=Object.keys(rows).length,totalRows=Object.values(rows).reduce((n,x)=>n+x.count,0);
if(mode==='--list-legacy-receipts'){
 console.log(JSON.stringify({status:'legacy_receipts_listed',schemaVersion:before.version,count:legacy.length,receipts:legacy,changed:false,...common},null,2));
 process.exit(0);
}
const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8);

if(mode==='--import-ledger'){
 const {plan}=ledgerFile;
 if(plan.conflicts.length)fail(1,'refused','legacy ledger rows conflict with rows already in the database',{conflicts:plan.conflicts,changed:false,...common});
 if(plan.receipts.add===0&&plan.observations.add===0){
  console.log(JSON.stringify({status:'already_imported',ledgerFile:{path:ledgerFile.path,receipts:ledgerFile.receipts,observations:ledgerFile.observations},backup:null,changed:false,...common},null,2));
  process.exit(0);
 }
 const backupPath=join(backupRoot,'before-v15-ledger-import-'+stamp());
 let backup,result;
 try{backup=await createSnapshot(root,backupPath);}catch(e){fail(1,'refused','backup failed: '+e.message,{changed:false,...common});}
 const db=new DatabaseSync(dbPath);
 try{db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000');result=importCandidateLedgerRows(db,ledgerRows);}
 catch(e){db.close();fail(1,'rolled_back',e.message,{backup:{path:backupPath,sha256:backup.sha256},changed:false,...common});}
 db.close();
 try{
  const check=new DatabaseSync(dbPath,{readOnly:true});
  try{
   assert(inspectSchema(check,ENTERPRISE_SCHEMAS).version===15,'V15 schema verification failed');
   assert(ok(check),'post-import integrity or foreign key check failed');
   const after=planCandidateLedgerImport(check,ledgerRows);
   assert(after.conflicts.length===0&&after.receipts.add===0&&after.observations.add===0,'imported rows not found after commit');
   const now=canonicalRows(check);
   for(const [name,prior] of Object.entries(rows))if(!name.startsWith('candidate_'))assert(now[name]?.count===prior.count&&now[name]?.digest===prior.digest,'non-ledger table changed during import: '+name);
   console.log(JSON.stringify({status:'imported_and_verified',backup:{path:backupPath,sha256:backup.sha256,bytes:backup.bytes},imported:result,ledgerFile:{path:ledgerFile.path,receipts:ledgerFile.receipts,observations:ledgerFile.observations,keptInPlace:true},changed:true,...common},null,2));
  }finally{check.close();}
 }catch(e){fail(3,'post_verification_failed',e.message+'; stop and restore from backup',{backup:{path:backupPath,sha256:backup.sha256},changed:true,...common});}
 process.exit(0);
}

if(before.version===15){
 console.log(JSON.stringify({status:'already_current',mode,before:summary(before),legacyReceipts:legacy.length,ledgerFile,tables,rows:totalRows,backup:null,changed:false,...common},null,2));
 process.exit(0);
}
if(mode==='--plan'){
 console.log(JSON.stringify({status:'planned',mode,before:summary(before),plan:{from:before.version,to:15,addObjects:before.missingObjects,addTables,backupDirectory:backupRoot,preservedTables:tables,preservedRows:totalRows,legacyReceiptsWithoutDigest:legacy.length,legacyReceiptsBackfilled:0,legacyLedgerFile:ledgerFile,ledgerImport:ledgerFile?'separate step after --apply: --import-ledger':null},changed:false,...common},null,2));
 process.exit(0);
}

// --apply
const backupPath=join(backupRoot,'before-v15-v1-durability-'+stamp());
let backup,migration;
try{backup=await createSnapshot(root,backupPath);}catch(e){fail(1,'refused','backup failed: '+e.message,{changed:false,...common});}
const db=new DatabaseSync(dbPath);
try{
 migration=migrateSchema(db,ENTERPRISE_SCHEMAS,{allowLegacyMigration:true,verifyBeforeCommit:(tx,inTx)=>{
  // Re-check inside the write lock: nothing may have changed since the read-only inspection.
  assert(inTx.version===before.version&&inTx.missingObjects===before.missingObjects,'database changed after inspection');
  assert(ok(tx),'in-transaction integrity or foreign key check failed');
  unchanged(rows,canonicalRows(tx),addTables);
 }});
}catch(e){db.close();fail(1,'rolled_back',e.message,{backup:{path:backupPath,sha256:backup.sha256},changed:false,...common});}
db.close();
try{
 assert(migration.from===before.version&&migration.to===15&&migration.addedObjects===before.missingObjects,'unexpected schema migration result');
 const check=new DatabaseSync(dbPath,{readOnly:true});
 try{
  const after=inspectSchema(check,ENTERPRISE_SCHEMAS);
  assert(after.version===15&&after.missingObjects===0,'V15 schema verification failed');
  assert(ok(check),'post-migration integrity or foreign key check failed');
  unchanged(rows,canonicalRows(check),addTables);
  const stillLegacy=legacyReceipts(check,15).length;
  assert(stillLegacy===legacy.length,'legacy receipts must not be given a digest');
  console.log(JSON.stringify({status:'migrated_and_verified',backup:{path:backupPath,sha256:backup.sha256,bytes:backup.bytes,counts:backup.counts},migration,before:summary(before),after:{...summary(after),integrity:'ok',foreignKeyViolations:0},addedTables:addTables,preservedTables:tables,preservedRows:totalRows,legacyReceiptsWithoutDigest:stillLegacy,legacyReceiptsBackfilled:0,legacyLedgerFile:existsSync(ledgerPath)?{path:ledgerPath,next:'--import-ledger'}:null,changed:true,...common},null,2));
 }finally{check.close();}
}catch(e){fail(3,'post_verification_failed',e.message+'; stop and restore from backup',{backup:{path:backupPath,sha256:backup.sha256},changed:true,...common});}
