import { DatabaseSync,backup } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve,join } from 'node:path';
const root=resolve('.enterprise-data');
if(readFileSync(join(root,'ENTERPRISE'),'utf8').trim()!=='careeron-enterprise-v1')throw Error('not enterprise');
const dir=join(root,'backups');mkdirSync(dir,{recursive:true});
const target=join(dir,'pre-ops-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite');
if(existsSync(target))throw Error('backup exists');
const db=new DatabaseSync(join(root,'enterprise.sqlite'),{readOnly:true});
try{await backup(db,target);}finally{db.close();}
const check=new DatabaseSync(target,{readOnly:true});
try{const result=check.prepare('PRAGMA integrity_check').get();if(Object.values(result)[0]!=='ok')throw Error('backup integrity');console.log(JSON.stringify({backup:'ok',projects:check.prepare('SELECT count(*) AS n FROM project').get().n}));}finally{check.close();}
