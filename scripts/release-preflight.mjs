import {DatabaseSync} from 'node:sqlite';
import {resolve,join} from 'node:path';
import {existsSync,readFileSync,lstatSync,realpathSync} from 'node:fs';
import {inspectSchema} from '../src/schema-migration.mjs';
import {ENTERPRISE_SCHEMAS} from '../src/store.mjs';
const regular=p=>lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&realpathSync(p).toLowerCase()===p.toLowerCase();
try{
 const [rootArg,...rest]=process.argv.slice(2);if(rest.length||!rootArg)throw Error('explicit root required');
 const root=resolve(rootArg);
 if(!lstatSync(root).isDirectory()||lstatSync(root).isSymbolicLink()||realpathSync(root).toLowerCase()!==root.toLowerCase())throw Error('linked directory rejected');
 const marker=join(root,'ENTERPRISE'),path=join(root,'enterprise.sqlite');
 if(!regular(marker)||readFileSync(marker,'utf8').trim()!=='careeron-enterprise-v1'||!regular(path))throw Error('enterprise marker/database required');
 for(const suffix of ['-wal','-shm'])if(existsSync(path+suffix)&&!regular(path+suffix))throw Error('linked database sidecar rejected');
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  db.exec('PRAGMA query_only=ON; BEGIN');
  const schema=inspectSchema(db,ENTERPRISE_SCHEMAS);
  const integrity=db.prepare('PRAGMA quick_check').all().every(x=>Object.values(x)[0]==='ok')&&!db.prepare('PRAGMA foreign_key_check').get();
  const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name));
  const counts=Object.fromEntries(['project','task','run','employee','management_cycle'].map(t=>[t,tables.has(t)?db.prepare('SELECT count(*) AS n FROM '+t).get().n:null]));
  const states=tables.has('run')?db.prepare('SELECT status,count(*) AS n FROM run GROUP BY status ORDER BY status').all():[];
  db.exec('COMMIT');
  console.log(JSON.stringify({schema,integrity,counts,runStates:states,readOnly:true,productionAuthorized:false,actualMigrationPerformed:false}));
  if(!integrity)process.exitCode=1;
 }finally{db.close();}
}catch(e){console.error('Read-only release preflight rejected: '+e.message);process.exitCode=1;}
