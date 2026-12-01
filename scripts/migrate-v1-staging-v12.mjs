import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {createSnapshot} from '../src/recovery.mjs';
import {Store,ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema} from '../src/schema-migration.mjs';

const assert=(ok,message)=>{if(!ok)throw Error(message);};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(path,dir)=>{try{const s=lstatSync(path);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(path),path);}catch{return false;}};
const digest=value=>createHash('sha256').update(value).digest('hex');
const canonicalRows=db=>{
 const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name),out={};
 for(const name of names){
  const quoted='"'+name.replaceAll('"','""')+'"',rows=db.prepare('SELECT * FROM '+quoted).all();
  const values=rows.map(x=>JSON.stringify(x)).sort();
  out[name]={count:rows.length,digest:digest(values.join('\n'))};
 }
 return out;
};
assert(process.argv.length===3&&process.argv[2]==='--apply','explicit --apply required');
const stage=resolve('.enterprise-staging'),dbRoot=join(stage,'db'),dbPath=join(dbRoot,'enterprise.sqlite');
assert(ordinary(stage,true)&&ordinary(join(stage,'GUINYOON-V1-STAGING'),false)&&readFileSync(join(stage,'GUINYOON-V1-STAGING'),'utf8').trim()==='guinyoon-v1-staging-v1','explicit V1 staging root required');
assert(ordinary(dbRoot,true)&&ordinary(join(dbRoot,'ENTERPRISE'),false)&&readFileSync(join(dbRoot,'ENTERPRISE'),'utf8').trim()==='careeron-enterprise-v1','staging DB marker required');
assert(ordinary(join(stage,'packages'),true)&&ordinary(join(stage,'repositories'),true),'package and repository staging roots required');
assert(ordinary(dbPath,false),'ordinary staging database required');
assert(!existsSync(dbPath+'-journal'),'staging database journal must be clean');
const automation=join(stage,'automation');
assert(ordinary(automation,true),'ordinary automation directory required');
const backups=join(automation,'backups');
if(!existsSync(backups))mkdirSync(backups,{mode:0o700});
assert(ordinary(backups,true),'ordinary staging backup directory required');

const beforeDb=new DatabaseSync(dbPath,{readOnly:true});
let before,counts;
try{
 before=inspectSchema(beforeDb,ENTERPRISE_SCHEMAS);
 assert(before.version===9&&before.targetVersion===12&&before.existingObjects===102&&before.missingObjects===27&&before.compatible,'only pinned V9 to V12 staging migration is permitted');
 assert(beforeDb.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok'),'pre-migration integrity check failed');
 assert(beforeDb.prepare('PRAGMA foreign_key_check').all().length===0,'pre-migration foreign key check failed');
 counts=canonicalRows(beforeDb);
}finally{beforeDb.close();}

const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const backupPath=join(backups,'v1-staging-before-v12-'+stamp+'-'+randomUUID().slice(0,8));
const backup=await createSnapshot(dbRoot,backupPath);
const store=new Store(dbRoot,{allowLegacyMigration:true});
try{
 const migration=store.migration;
 assert(migration.from===9&&migration.to===12&&migration.addedObjects===27,'unexpected V1 staging migration result');
 assert(store.db.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok'),'post-migration integrity check failed');
 assert(store.db.prepare('PRAGMA foreign_key_check').all().length===0,'post-migration foreign key check failed');
 const after=canonicalRows(store.db);
 assert(JSON.stringify(after)!==undefined,'row snapshot unavailable');
 for(const [name,prior] of Object.entries(counts))assert(after[name]?.count===prior.count&&after[name]?.digest===prior.digest,'existing table changed during migration: '+name);
 assert(store.db.prepare('SELECT count(*) AS n FROM special_instruction').get().n===0,'unexpected founder instructions in staging migration');
 assert(store.db.prepare('SELECT count(*) AS n FROM special_instruction_audit').get().n===0,'unexpected special instruction audit rows in staging migration');
 const schema=inspectSchema(store.db,ENTERPRISE_SCHEMAS);
 assert(schema.version===12&&schema.missingObjects===0,'V12 staging schema verification failed');
 console.log(JSON.stringify({status:'v1_staging_migrated_and_verified',backup:{path:backupPath,sha256:backup.sha256,bytes:backup.bytes,counts:backup.counts},migration,before:{version:before.version,existingObjects:before.existingObjects,missingObjects:before.missingObjects},after:{version:schema.version,existingObjects:schema.existingObjects,missingObjects:schema.missingObjects,integrity:'ok',foreignKeyViolations:0},preservedTables:Object.keys(counts).length,preservedRows:Object.values(counts).reduce((n,x)=>n+x.count,0),newInstructionRows:0,modelCalled:false,externalAuthorized:false,additionalSpendKrw:0},null,2));
}finally{store.close();}
