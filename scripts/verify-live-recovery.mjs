import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createSnapshot,restoreIsolated} from '../src/recovery.mjs';
import {ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema} from '../src/schema-migration.mjs';

const root='.enterprise-data';
assert.equal(readFileSync(join(root,'ENTERPRISE'),'utf8').trim(),'careeron-enterprise-v1');
function summary(path){
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name));
  const count=table=>tables.has(table)?db.prepare('SELECT count(*) AS n FROM '+table).get().n:null;
  const integrity=db.prepare('PRAGMA integrity_check').all();
  const foreignKeys=db.prepare('PRAGMA foreign_key_check').all();
  return {projects:count('project'),tasks:count('task'),runs:count('run'),principals:count('principal'),activePrincipals:tables.has('principal')?db.prepare('SELECT count(*) AS n FROM principal WHERE active=1').get().n:null,integrityOk:integrity.length>0&&integrity.every(x=>Object.values(x)[0]==='ok'),foreignKeyViolations:foreignKeys.length};
 }finally{db.close();}
}
const sourcePath=join(root,'enterprise.sqlite');
const before=summary(sourcePath),parent=mkdtempSync(join(tmpdir(),'guinyoon-live-recovery-'));
try{
 assert.ok(before.integrityOk);assert.equal(before.foreignKeyViolations,0);
 const snapshot=join(parent,'snapshot'),target=join(parent,'restored');
 const manifest=await createSnapshot(root,snapshot);
 const restored=await restoreIsolated(snapshot,target);
 const after=summary(sourcePath),recovered=summary(join(target,'enterprise.sqlite'));
 const db=new DatabaseSync(join(target,'enterprise.sqlite'),{readOnly:true});
 let schema;
 try{schema=inspectSchema(db,ENTERPRISE_SCHEMAS);}finally{db.close();}
 assert.deepEqual(after,before,'live source database changed during rehearsal');
 assert.deepEqual({project:recovered.projects,task:recovered.tasks,run:recovered.runs},manifest.counts);
 assert.ok(recovered.integrityOk);assert.equal(recovered.foreignKeyViolations,0);
 assert.equal(recovered.activePrincipals,0);
 assert.equal(restored.revokedPrincipals,before.activePrincipals);
 assert.equal(restored.productionAuthorized,false);
 assert.equal(existsSync(join(target,'ENTERPRISE')),false);
 assert.equal(existsSync(join(target,'ISOLATED_RESTORE')),true);
 assert.equal(schema.missingObjects,0);
 console.log(JSON.stringify({
  status:'live_backup_restore_rehearsal_passed',
  sourceSchemaVersion:schema.version,
  snapshotBytes:manifest.bytes,
  snapshotSha256:manifest.sha256,
  preservedCounts:manifest.counts,
  activePrincipalsBefore:before.activePrincipals,
  revokedPrincipalsInIsolatedRestore:restored.revokedPrincipals,
  restoredActivePrincipals:recovered.activePrincipals,
  fencedRuns:restored.fencedRuns,
  unknownRuns:restored.unknownRuns,
  restoredIntegrity:'ok',
  restoredForeignKeyViolations:recovered.foreignKeyViolations,
  isolatedRestoreOnly:true,
  sourceDatabaseChanged:false,
  modelCalled:false,
  externalEffects:false
 },null,2));
}finally{rmSync(parent,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
