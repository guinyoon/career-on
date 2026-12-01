import {DatabaseSync} from 'node:sqlite';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createSnapshot} from '../src/recovery.mjs';
import {Store,ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema} from '../src/schema-migration.mjs';
import {checkV1Staging,readV1StagingManagementStatus,readV1CompanyNextActions} from '../src/v1-staging.mjs';

const assert=(ok,message)=>{if(!ok)throw Error(message);};
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const root=join(repo,'.enterprise-staging'),dbRoot=join(root,'db'),dbPath=join(dbRoot,'enterprise.sqlite');
assert(process.argv.length===3&&process.argv[2]==='--apply','explicit --apply required');
for(const [path,marker,value] of [
 [root,'GUINYOON-V1-STAGING','guinyoon-v1-staging-v1'],
 [dbRoot,'ENTERPRISE','careeron-enterprise-v1']
]){
 const s=lstatSync(path),m=join(path,marker);
 assert(s.isDirectory()&&!s.isSymbolicLink()&&realpathSync(path)===path,'ordinary fixed staging directory required');
 const ms=lstatSync(m);
 assert(ms.isFile()&&!ms.isSymbolicLink()&&readFileSync(m,'utf8').trim()===value,'fixed staging marker required');
}
assert(lstatSync(dbPath).isFile()&&!lstatSync(dbPath).isSymbolicLink(),'ordinary staging database required');

const beforeDb=new DatabaseSync(dbPath,{readOnly:true});
let before;
try{
 before=inspectSchema(beforeDb,ENTERPRISE_SCHEMAS);
 assert(before.version===8&&before.targetVersion===9&&before.missingObjects===2,'only exact V8 to V9 migration is permitted');
 assert(beforeDb.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok'),'pre-migration integrity check failed');
 assert(!beforeDb.prepare('PRAGMA foreign_key_check').get(),'pre-migration foreign key check failed');
}finally{beforeDb.close();}

const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const backupPath=join(root,'backup-v8-before-v9-'+stamp+'-'+randomUUID().slice(0,8));
const backup=await createSnapshot(dbRoot,backupPath);

let migration;
const store=new Store(dbRoot,{allowLegacyMigration:true});
try{
 migration=store.migration;
 assert(migration.from===8&&migration.to===9&&migration.addedObjects===2,'unexpected migration result');
 assert(store.db.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok'),'post-migration integrity check failed');
 assert(!store.db.prepare('PRAGMA foreign_key_check').get(),'post-migration foreign key check failed');
 assert(store.db.prepare("SELECT count(*) AS n FROM service_worker").get().n===0,'migration must not provision workers');
}finally{store.close();}

const staging=checkV1Staging(root);
const status=readV1StagingManagementStatus(root,'v1-rehearsal');
console.log(JSON.stringify({
 status:'migrated_and_verified',
 backup:{path:backupPath,sha256:backup.sha256,bytes:backup.bytes,counts:backup.counts},
 migration,
 before:{version:before.version,existingObjects:before.existingObjects,missingObjects:before.missingObjects},
 after:{version:staging.schema.version,existingObjects:staging.schema.existingObjects,missingObjects:staging.schema.missingObjects,integrity:staging.integrity},
 workspace:status.workspace,counts:status.counts,activeManager:status.activeManager,
 modelEnabled:status.modelEnabled,externalAuthorized:status.externalAuthorized,productionAuthorized:status.productionAuthorized,
 serviceWorkers:readV1CompanyNextActions(root,'v1-rehearsal').serviceWorkers,serviceWorkerProvisioned:false
},null,2));
