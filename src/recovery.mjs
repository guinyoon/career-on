import {DatabaseSync,backup} from 'node:sqlite';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,realpathSync,readFileSync,writeFileSync,mkdirSync,renameSync,rmSync,copyFileSync,constants} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {ENTERPRISE_SCHEMAS} from './store.mjs';
import {migrateSchema} from './schema-migration.mjs';
const MARKER='careeron-enterprise-v1',SCHEMA='guinyoon-snapshot-v1';
// Since schema V14 the candidate ledger is inside enterprise.sqlite and every snapshot covers it. A P1-D standalone
// ledger file that was never imported (scripts/migrate-enterprise-data-v15.mjs --import-ledger) is NOT in the
// snapshot; the manifest names it so an operator never mistakes the snapshot for a complete copy.
const UNCOVERED_LEGACY_FILES=['candidate-ledger.db'];
const canonical=p=>{const r=resolve(p);if(realpathSync(r).toLowerCase()!==r.toLowerCase()||lstatSync(r).isSymbolicLink())throw Error('linked path rejected');return r;};
const file=p=>{const r=canonical(p);if(!lstatSync(r).isFile())throw Error('regular file required');return r;};
const hash=p=>createHash('sha256').update(readFileSync(file(p))).digest('hex');
function noSidecars(p){for(const suffix of ['-wal','-shm','-journal']){try{lstatSync(p+suffix);}catch(e){if(e.code==='ENOENT')continue;throw e;}throw Error('snapshot sidecar rejected');}}
function dbPath(root){
 const r=canonical(root);if(!lstatSync(r).isDirectory()||readFileSync(file(join(r,'ENTERPRISE')),'utf8').trim()!==MARKER)throw Error('enterprise marker required');
 for(const n of ['enterprise.sqlite-wal','enterprise.sqlite-shm'])if(existsSync(join(r,n)))file(join(r,n));
 return file(join(r,'enterprise.sqlite'));
}
function newDirectory(target){
 const out=resolve(target);canonical(dirname(out));if(existsSync(out))throw Error('destination exists');
 const tmp=join(dirname(out),'.recovery-'+randomUUID());mkdirSync(tmp,{mode:0o700});return {out,tmp};
}
function check(db){
 if(!db.prepare('PRAGMA integrity_check').all().every(r=>Object.values(r)[0]==='ok')||db.prepare('PRAGMA foreign_key_check').get())throw Error('database integrity failed');
 const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
 for(const t of ['principal','project','task','run','run_log'])if(!tables.has(t))throw Error('enterprise schema incomplete');
 return tables;
}
function counts(db){return Object.fromEntries(['project','task','run'].map(t=>[t,db.prepare('SELECT count(*) AS n FROM '+t).get().n]));}
// Local operator only; destination must be a new sibling or separate directory. Contains confidential DB data.
export async function createSnapshot(root,target){
 const src=dbPath(root),{out,tmp}=newDirectory(target);
 try{
  const dest=join(tmp,'snapshot.sqlite'),source=new DatabaseSync(src,{readOnly:true});
  try{await backup(source,dest);}finally{source.close();}
  const verify=new DatabaseSync(dest);let observed;
  try{verify.exec('PRAGMA journal_mode=DELETE');check(verify);observed=counts(verify);}finally{verify.close();}
  noSidecars(dest);
  const uncovered=UNCOVERED_LEGACY_FILES.filter(n=>existsSync(join(dirname(src),n)));
  const manifest={schema:SCHEMA,createdAt:new Date().toISOString(),sha256:hash(dest),bytes:lstatSync(dest).size,counts:observed,...(uncovered.length?{uncoveredLegacyFiles:uncovered}:{})};
  writeFileSync(join(tmp,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
  renameSync(tmp,out);return manifest;
 }catch(e){rmSync(tmp,{recursive:true,force:true});throw e;}
}
// A restored copy is inert, not a production replacement. All pre-existing credentials revoked.
export async function restoreIsolated(snapshot,target,{clock=Date.now}={}){
 const base=canonical(snapshot),src=file(join(base,'snapshot.sqlite')),m=JSON.parse(readFileSync(file(join(base,'manifest.json')),'utf8'));
 noSidecars(src);
 if(m.schema!==SCHEMA||typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256)||m.sha256!==hash(src)||m.bytes!==lstatSync(src).size)throw Error('snapshot digest mismatch');
 const {out,tmp}=newDirectory(target);
 try{
  const dest=join(tmp,'enterprise.sqlite');
  // Copy only the exact verified standalone bytes; never interpret source sidecars.
  copyFileSync(src,dest,constants.COPYFILE_EXCL);
  noSidecars(src);noSidecars(dest);
  if(hash(dest)!==m.sha256||lstatSync(dest).size!==m.bytes)throw Error('copied snapshot digest mismatch');
  const db=new DatabaseSync(dest);let report;
  try{
   check(db);
   const observed=counts(db);
   if(!m.counts||Object.keys(m.counts).sort().join(',')!=='project,run,task'||Object.keys(observed).some(k=>m.counts[k]!==observed[k]))throw Error('snapshot count mismatch');
   const schemaMigration=migrateSchema(db,ENTERPRISE_SCHEMAS);
   const tables=check(db),now=clock();db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
   try{
    const revoked=db.prepare('UPDATE principal SET active=0 WHERE active=1').run().changes;
    for(const t of ['task_grant','evidence_grant','issue_delegation'])if(tables.has(t)){
     const cols=db.prepare('PRAGMA table_info('+t+')').all().map(x=>x.name);
     if(cols.includes('revoked_at'))db.prepare('UPDATE '+t+' SET revoked_at=? WHERE revoked_at IS NULL').run(now);
    }
    if(tables.has('research_job')){db.prepare("UPDATE research_job SET status='blocked_unknown' WHERE status='fetching'").run();db.prepare("UPDATE research_job SET status='stale' WHERE status IN ('proposed','approved')").run();db.prepare('UPDATE research_execution SET finished_at=? WHERE finished_at IS NULL').run(now);}
    if(tables.has('provider_readiness'))db.prepare('UPDATE provider_readiness SET expires_at=MIN(expires_at,?)').run(now);
    const pending=db.prepare("SELECT * FROM run WHERE status IN ('queued','retry_wait','running')").all();
    let unknown=0;
    for(const r of pending){
     const reserved=tables.has('provider_reservation')&&db.prepare("SELECT 1 FROM provider_reservation WHERE workspace=? AND run_id=? AND state='reserved'").get(r.workspace,r.id);
     const status=r.status==='running'||reserved?'blocked_unknown':'stale';if(status==='blocked_unknown')unknown++;
     db.prepare('UPDATE run SET status=?,lease_actor=NULL,lease_until=NULL,updated_at=?,last_error=? WHERE workspace=? AND id=?').run(status,now,'isolated restore; new authorization required',r.workspace,r.id);
     const seq=db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS n FROM run_log WHERE workspace=? AND run_id=?').get(r.workspace,r.id).n;
     db.prepare('INSERT INTO run_log VALUES(?,?,?,?,?,?,?)').run(r.workspace,r.id,seq,'isolated-recovery','restore_fenced',now,status);
    }
    if(tables.has('provider_reservation'))db.prepare("UPDATE provider_reservation SET state='unknown',settled_at=? WHERE state='reserved'").run(now);
    // Schema V15 event feed: a restored copy must never continue cursors issued by the original database
    // (its sequence counter is behind), so it gets a new epoch and old cursors answer 409 cursor_expired.
    let eventFeed=null;
    if(tables.has('collection_event_feed')){
     for(const row of db.prepare('SELECT workspace FROM collection_event_feed').all()){
      db.prepare('UPDATE collection_event_feed SET epoch=? WHERE workspace=?').run(randomBytes(8).toString('hex'),row.workspace);
     }
    }
    if(tables.has('v1_event_feed')){
     const epoch=randomBytes(8).toString('hex');
     const rotated=db.prepare('UPDATE v1_event_feed SET epoch=? WHERE id=1').run(epoch).changes;
     if(!rotated)db.prepare('INSERT INTO v1_event_feed(id,epoch,purged_through) VALUES(1,?,0)').run(epoch);
     const seq=db.prepare("SELECT seq FROM sqlite_sequence WHERE name='v1_event'").get()?.seq??0;
     eventFeed={epochRotated:true,lastIssued:seq};
    }
    db.exec('COMMIT');check(db);
    report={schemaMigration,eventFeed,sourceDigest:m.sha256,restoredAt:new Date(now).toISOString(),revokedPrincipals:revoked,fencedRuns:pending.length,unknownRuns:unknown,counts:counts(db),productionAuthorized:false};
   }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}
  }finally{db.close();}
  // Deliberately omit ENTERPRISE marker; normal Store and production server cannot open this directory.
  writeFileSync(join(tmp,'ISOLATED_RESTORE'),JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
  renameSync(tmp,out);return report;
 }catch(e){rmSync(tmp,{recursive:true,force:true});throw e;}
}
