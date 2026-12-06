// P1-K2: once-per-installation migration of the iseol (apps/discord) data/*.json state into an Enterprise V17 database,
// with a dry-run report, a receipt and an exact rollback. See src/discord-state.mjs for the placement (erd/iseol.md §2).
// Running it against real data is a risk:data-migration step that needs founder approval each time.
//
// Usage:
//   node scripts/migrate-discord-state.mjs <mode> --root <enterprise data dir> --workspace <id> --installation <id>
//        [--source <iseol data dir>] [--department <A-N>, default H]
//   --plan      read-only dry run (needs --source): validation, collisions, in-memory rehearsal. No backup, no write.
//   --apply     (needs --source) snapshot backup, then one verified transaction and a receipt. Re-run is a no-op.
//   --verify    read-only: re-reads the migrated rows and compares them with the receipt (and with --source if given).
//   --rollback  snapshot backup, then deletes exactly the receipt's rows (refuses if any changed) and the receipt.
// The source JSON files are only read; they are never written, moved or deleted. Google OAuth files are never read.
// Output is JSON with counts, digests and field locations only, never field values.
// Exit codes: 0 done / no-op, 1 refused or rolled back (database unchanged), 2 usage error,
//             3 committed but post-commit verification failed: stop and restore from the printed backup.
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createSnapshot} from '../src/recovery.mjs';
import {ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema} from '../src/schema-migration.mjs';
import {applyDiscordStateMigration,planDiscordStateMigration,readDiscordStateSource,rollbackDiscordStateMigration,verifyDiscordStateMigration} from '../src/discord-state.mjs';

const MODES=['--plan','--apply','--verify','--rollback'],OPTIONS=['--root','--source','--workspace','--installation','--department'];
const fail=(code,status,reason,extra={})=>{console.error(JSON.stringify({status,reason,...extra},null,2));process.exit(code);};
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(path,dir)=>{try{const s=lstatSync(path);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile())&&same(realpathSync(path),path);}catch{return false;}};
const ok=db=>db.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok')&&db.prepare('PRAGMA foreign_key_check').all().length===0;

const args=process.argv.slice(2),mode=args[0],opts={};
if(!MODES.includes(mode))fail(2,'usage_error','first argument must be one of '+MODES.join(' | '));
for(let i=1;i<args.length;i+=2){
 if(!OPTIONS.includes(args[i])||args[i+1]===undefined||args[i+1].startsWith('--')||args[i] in opts)fail(2,'usage_error','options: '+OPTIONS.join(' <value> ')+' <value>');
 opts[args[i]]=args[i+1];
}
for(const k of ['--root','--workspace','--installation'])if(!opts[k])fail(2,'usage_error',k+' is required');
if((mode==='--plan'||mode==='--apply')&&!opts['--source'])fail(2,'usage_error','--source is required for '+mode);
const root=resolve(opts['--root']),dbPath=join(root,'enterprise.sqlite'),backupRoot=join(root,'backups');
const target={workspace:opts['--workspace'],installationId:opts['--installation']},department=opts['--department']??'H';
const common={database:dbPath,mode,workspace:target.workspace,installationId:target.installationId,modelCalled:false,externalAuthorized:false};
const writes=mode==='--apply'||mode==='--rollback';

let source=null,sourceDir=null;
try{
 assert(ordinary(root,true),'ordinary enterprise data directory required');
 assert(ordinary(join(root,'ENTERPRISE'),false)&&readFileSync(join(root,'ENTERPRISE'),'utf8').trim()==='careeron-enterprise-v1','enterprise marker required');
 assert(ordinary(dbPath,false),'ordinary enterprise database required');
 assert(!existsSync(dbPath+'-journal'),'database must be closed: stop the server, -journal sidecar present');
 if(writes){
  assert(!existsSync(dbPath+'-wal')||ordinary(dbPath+'-wal',false)&&lstatSync(dbPath+'-wal').size===0,'database must be closed: stop the server, non-empty -wal sidecar present');
  assert(ordinary(backupRoot,true),'ordinary existing backup directory required');
 }
 if(opts['--source']){
  const dir=sourceDir=resolve(opts['--source']);
  assert(ordinary(dir,true),'ordinary source data directory required');
  assert(!same(dir,root),'source must not be the enterprise data directory');
  source=readDiscordStateSource(dir);
 }
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{
  const s=inspectSchema(db,ENTERPRISE_SCHEMAS);
  assert(s.targetVersion===17,'this script targets schema V17; code is at V'+s.targetVersion);
  assert(s.version===17&&s.missingObjects===0,'a V17 database is required (found V'+s.version+'): run scripts/migrate-enterprise-data-v17.mjs first');
  assert(ok(db),'integrity or foreign key check failed');
  if(mode==='--plan'){
   const plan=planDiscordStateMigration(db,source,{...target,department});
   console.log(JSON.stringify({...plan,changed:false,...common},null,2));
   process.exit(0);
  }
  if(mode==='--verify'){
   const v=verifyDiscordStateMigration(db,target,source);
   console.log(JSON.stringify({...v,changed:false,...common},null,2));
   process.exit(v.status==='drift'?1:0);
  }
 }finally{try{db.close();}catch{}}
}catch(e){fail(1,'refused',e.message,{changed:false,...common});}

// --apply / --rollback: no-op checks first so a re-run makes no backup.
{
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{
  const v=verifyDiscordStateMigration(db,target);
  if(mode==='--rollback'&&v.status==='not_migrated'){console.log(JSON.stringify({status:'not_migrated',backup:null,changed:false,...common},null,2));process.exit(0);}
  if(mode==='--apply'&&v.status!=='not_migrated'){
   const r=db.prepare('SELECT source_digest FROM discord_state_migration WHERE workspace=? AND installation_id=?').get(target.workspace,target.installationId);
   if(r.source_digest!==source.digest)fail(1,'refused','installation already migrated from a different source; roll back first',{changed:false,...common});
   console.log(JSON.stringify({status:'already_migrated',migrationId:v.migrationId,verification:v.status,backup:null,changed:false,...common},null,2));process.exit(0);
  }
  if(mode==='--apply'){
   const plan=planDiscordStateMigration(db,source,{...target,department});
   if(plan.status!=='ready')fail(1,'refused','dry run is not ready: '+plan.status,{plan,changed:false,...common});
  }
 }finally{db.close();}
}
const stamp=new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8);
const backupPath=join(backupRoot,(mode==='--apply'?'before-discord-state-migration-':'before-discord-state-rollback-')+stamp);
let backup,result;
try{backup=await createSnapshot(root,backupPath);}catch(e){fail(1,'refused','backup failed: '+e.message,{changed:false,...common});}
const db=new DatabaseSync(dbPath);
try{
 db.exec('PRAGMA busy_timeout=3000');
 result=mode==='--apply'?applyDiscordStateMigration(db,source,{...target,department}):rollbackDiscordStateMigration(db,target);
}catch(e){db.close();fail(1,'rolled_back',e.message,{backup:{path:backupPath,sha256:backup.sha256},changed:false,...common});}
db.close();
try{
 const check=new DatabaseSync(dbPath,{readOnly:true});
 try{
  assert(ok(check),'post-commit integrity or foreign key check failed');
  const v=verifyDiscordStateMigration(check,target,mode==='--apply'?source:null);
  if(mode==='--apply')assert(v.status==='verified'&&v.sourceMatches===true,'post-commit verification failed');
  else assert(v.status==='not_migrated','receipt still present after rollback');
  const sourceFilesUnchanged=sourceDir?readDiscordStateSource(sourceDir).digest===source.digest:null;
  if(sourceDir)assert(sourceFilesUnchanged,'source files changed during the run');
  console.log(JSON.stringify({...result,backup:{path:backupPath,sha256:backup.sha256,bytes:backup.bytes},sourceFilesUnchanged,...common},null,2));
 }finally{check.close();}
}catch(e){fail(3,'post_verification_failed',e.message+'; stop and restore from backup',{backup:{path:backupPath,sha256:backup.sha256},changed:true,...common});}
