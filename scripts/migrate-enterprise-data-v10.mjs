import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createSnapshot} from '../src/recovery.mjs';
import {Store,ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema} from '../src/schema-migration.mjs';

const assert=(ok,message)=>{if(!ok)throw Error(message);};
const root=resolve('.enterprise-data'),dbPath=join(root,'enterprise.sqlite'),backupRoot=join(root,'backups');
assert(process.argv.length===3&&process.argv[2]==='--apply','explicit --apply required');
const dir=lstatSync(root),marker=lstatSync(join(root,'ENTERPRISE')),dbInfo=lstatSync(dbPath),backupInfo=lstatSync(backupRoot);
assert(dir.isDirectory()&&!dir.isSymbolicLink()&&realpathSync(root)===root,'ordinary enterprise data directory required');
assert(marker.isFile()&&!marker.isSymbolicLink()&&readFileSync(join(root,'ENTERPRISE'),'utf8').trim()==='careeron-enterprise-v1','enterprise marker required');
assert(dbInfo.isFile()&&!dbInfo.isSymbolicLink(),'ordinary enterprise database required');
assert(backupInfo.isDirectory()&&!backupInfo.isSymbolicLink(),'ordinary existing backup directory required');
assert(!existsSync(dbPath+'-journal'),'database journal must be clean before migration');

const beforeDb=new DatabaseSync(dbPath,{readOnly:true});
let before,counts;
try{
 before=inspectSchema(beforeDb,ENTERPRISE_SCHEMAS);
 assert(before.version===0&&before.targetVersion===10&&before.compatible,'only compatible unversioned V0 to V10 migration is permitted');
 assert(beforeDb.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok'),'pre-migration integrity check failed');
 assert(beforeDb.prepare('PRAGMA foreign_key_check').all().length===0,'pre-migration foreign key check failed');
 counts=Object.fromEntries(['principal','calendar','project','task','run'].map(t=>[t,beforeDb.prepare('SELECT count(*) AS n FROM '+t).get().n]));
}finally{beforeDb.close();}

const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const backupPath=join(backupRoot,'before-v10-'+stamp+'-'+randomUUID().slice(0,8));
const backup=await createSnapshot(root,backupPath);
let migration;
const store=new Store(root,{allowLegacyMigration:true});
try{
 migration=store.migration;
 assert(migration.from===0&&migration.to===10,'unexpected schema migration result');
 assert(store.db.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok'),'post-migration integrity check failed');
 assert(store.db.prepare('PRAGMA foreign_key_check').all().length===0,'post-migration foreign key check failed');
 const after=Object.fromEntries(['principal','calendar','project','task','run'].map(t=>[t,store.db.prepare('SELECT count(*) AS n FROM '+t).get().n]));
 assert(JSON.stringify(after)===JSON.stringify(counts),'existing records changed during migration');
 assert(store.db.prepare('SELECT count(*) AS n FROM employee').get().n===0,'unexpected employee rows in main data');
 assert(store.db.prepare('SELECT count(*) AS n FROM service_worker').get().n===0,'migration must not provision service workers');
 assert(store.db.prepare('SELECT count(*) AS n FROM company_channel').get().n===0,'migration must not create channels');
 const schema=inspectSchema(store.db,ENTERPRISE_SCHEMAS);
 assert(schema.version===10&&schema.missingObjects===0,'V10 schema verification failed');
 console.log(JSON.stringify({status:'migrated_and_verified',backup:{path:backupPath,sha256:backup.sha256,bytes:backup.bytes,counts:backup.counts},migration,before:{version:before.version,existingObjects:before.existingObjects,missingObjects:before.missingObjects},after:{version:schema.version,existingObjects:schema.existingObjects,missingObjects:schema.missingObjects,integrity:'ok',foreignKeyViolations:0},preservedCounts:after,serviceWorkers:0,employees:0,externalAuthorized:false,additionalSpendKrw:0},null,2));
}finally{store.close();}
