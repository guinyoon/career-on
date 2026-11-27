import {DatabaseSync,backup} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,lstatSync,realpathSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ENTERPRISE_SCHEMAS} from '../src/store.mjs';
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
 const [arg,...extra]=process.argv.slice(2),root=resolve(arg??'.');
 must(arg&&!extra.length&&root.toLowerCase()===resolve('.enterprise-staging').toLowerCase(),'exact company staging root required');
 const dir=join(root,'db'),path=join(dir,'enterprise.sqlite');
 must(plain(root,true)&&plain(dir,true)&&plain(join(root,'GUINYOON-V1-STAGING'),false)&&readFileSync(join(root,'GUINYOON-V1-STAGING'),'utf8').trim()==='guinyoon-v1-staging-v1'&&plain(join(dir,'ENTERPRISE'),false)&&readFileSync(join(dir,'ENTERPRISE'),'utf8').trim()==='careeron-enterprise-v1'&&plain(path,false),'staging markers required');
 for(const suffix of ['-wal','-shm','-journal'])try{must(plain(path+suffix,false),'linked sidecar');}catch(e){if(e.code!=='ENOENT')throw e;}
 source=new DatabaseSync(path,{readOnly:true});source.exec('PRAGMA query_only=ON; BEGIN');
 const before=inspectSchema(source,ENTERPRISE_SCHEMAS);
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
 console.log(JSON.stringify({migration,tablesVerified:tables.length,rowsVerified:original.reduce((n,t)=>n+t.count,0),employeeStates:state,sourceVersion:7,copyVersion:8,integrity:true,sourceMigrationPerformed:false,modelCalled:false,executionAuthorized:false}));
}finally{copy?.close();if(source?.isTransaction)source.exec('ROLLBACK');source?.close();if(temp)rmSync(temp,{recursive:true,force:true});}
