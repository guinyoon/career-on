import {DatabaseSync,backup} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtempSync,rmSync,lstatSync,realpathSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {createSnapshot} from '../src/recovery.mjs';
import {inspectSchema,migrateSchema} from '../src/schema-migration.mjs';
const must=(x,m)=>{if(!x)throw Error(m);};
const plain=(p,dir)=>{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&realpathSync(p).toLowerCase()===p.toLowerCase();};
const integrity=db=>db.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok')&&!db.prepare('PRAGMA foreign_key_check').get();
function rows(db,tables){
 return tables.map(t=>{
  must(/^[a-z_]+$/.test(t),'invalid table name');
  const h=createHash('sha256');let n=0;
  for(const row of db.prepare('SELECT * FROM '+t+' ORDER BY rowid').iterate()){h.update(JSON.stringify(row)+'\n');n++;}
  return {table:t,count:n,digest:h.digest('hex')};
 });
}
let temp,source,copy;
try{
 const [arg,...extra]=process.argv.slice(2),root=resolve(arg??'.'),apply=extra.length===1&&extra[0]==='--apply-development';
 must(arg&&(!extra.length||apply)&&root.toLowerCase()===resolve('.enterprise-staging').toLowerCase(),'exact company staging root required');
 const dir=join(root,'db'),path=join(dir,'enterprise.sqlite');
 must(plain(root,true)&&plain(dir,true)&&plain(join(root,'GUINYOON-V1-STAGING'),false)&&readFileSync(join(root,'GUINYOON-V1-STAGING'),'utf8').trim()==='guinyoon-v1-staging-v1'&&plain(join(dir,'ENTERPRISE'),false)&&readFileSync(join(dir,'ENTERPRISE'),'utf8').trim()==='careeron-enterprise-v1'&&plain(path,false),'staging markers required');
 for(const suffix of ['-wal','-shm','-journal'])try{must(plain(path+suffix,false),'linked sidecar');}catch(e){if(e.code!=='ENOENT')throw e;}
 source=new DatabaseSync(path,{readOnly:true});source.exec('PRAGMA query_only=ON; BEGIN');
 const before=inspectSchema(source,ENTERPRISE_SCHEMAS);
 if(before.version===before.targetVersion&&before.missingObjects===0){
  must(!apply,'schema is already at target; refusing a second migration');
  must(integrity(source),'target schema integrity failed');
  const tables=source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
  const original=rows(source,tables);
  must(!source.prepare("SELECT 1 FROM run WHERE status IN ('queued','running','retry_wait')").get(),'active jobs');
  console.log(JSON.stringify({status:'already_at_target',sourceVersion:before.version,targetVersion:before.targetVersion,missingObjects:before.missingObjects,tablesVerified:tables.length,rowsVerified:original.reduce((n,t)=>n+t.count,0),integrity:true,sourceMigrationPerformed:false,modelCalled:false,executionAuthorized:false}));
 }else{
 must(before.version===7&&before.missingObjects===1&&integrity(source),'unexpected baseline');
 must(!source.prepare("SELECT 1 FROM run WHERE status IN ('queued','running','retry_wait')").get(),'active jobs');
 const tables=source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
 const original=rows(source,tables);
 temp=mkdtempSync(join(root,'migration-rehearsal-'));
 const destination=join(temp,'copy.sqlite');
 await backup(source,destination);
 copy=new DatabaseSync(destination);
 must(JSON.stringify(rows(copy,tables))===JSON.stringify(original),'snapshot row mismatch');
 const migration=migrateSchema(copy,ENTERPRISE_SCHEMAS);
 must(integrity(copy)&&JSON.stringify(rows(copy,tables))===JSON.stringify(original),'migration row mismatch');
 must(copy.prepare('SELECT count(*) AS n FROM academy_remediation').get().n===0,'unexpected new records');
 const state=copy.prepare('SELECT state,count(*) AS n FROM employee GROUP BY state').all();
 must(inspectSchema(source,ENTERPRISE_SCHEMAS).version===7&&JSON.stringify(rows(source,tables))===JSON.stringify(original),'source snapshot changed');
 if(apply){
  // Explicit local development migration only. Keep a verified confidential backup.
  source.exec('ROLLBACK');source.close();source=null;
  const backupDir=join(root,'v7-development-backup-'+randomUUID());
  const manifest=await createSnapshot(dir,backupDir);
  const saved=new DatabaseSync(join(backupDir,'snapshot.sqlite'),{readOnly:true});
  try{must(inspectSchema(saved,ENTERPRISE_SCHEMAS).version===7&&integrity(saved)&&JSON.stringify(rows(saved,tables))===JSON.stringify(original),'backup does not match rehearsed data');}finally{saved.close();}
  const live=new DatabaseSync(path);
  try{
   const applied=migrateSchema(live,ENTERPRISE_SCHEMAS,{allowLegacyMigration:true,verifyBeforeCommit:(db,baseline)=>{
    must(baseline.version===7&&JSON.stringify(rows(db,tables))===JSON.stringify(original)&&integrity(db),'source changed; rollback required');
    must(db.prepare('SELECT count(*) AS n FROM academy_remediation').get().n===0,'unexpected new records');
   }});
   console.log(JSON.stringify({applied,backupDirectory:backupDir,backupBytes:manifest.bytes,backupSha256:manifest.sha256,tablesVerified:tables.length,rowsVerified:original.reduce((n,t)=>n+t.count,0),integrity:integrity(live),sourceVersion:inspectSchema(live,ENTERPRISE_SCHEMAS).version,sourceMigrationPerformed:true,modelCalled:false,executionAuthorized:false}));
  }finally{live.close();}
 }else console.log(JSON.stringify({migration,tablesVerified:tables.length,rowsVerified:original.reduce((n,t)=>n+t.count,0),employeeStates:state,sourceVersion:7,copyVersion:8,integrity:true,sourceMigrationPerformed:false,modelCalled:false,executionAuthorized:false}));
 }
}finally{copy?.close();if(source?.isTransaction)source.exec('ROLLBACK');source?.close();if(temp)rmSync(temp,{recursive:true,force:true});}
