import {createHash} from 'node:crypto';
import {V1Error} from './api-v1/errors.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {SqliteIdempotencyStore,bodyDigest,readIdempotencyKey} from './api-v1/idempotency.mjs';
import {acceptedStage} from './contest-workflow.mjs';

const hash=value=>createHash('sha256').update(value,'utf8').digest('hex');
const identifier=/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const digest=/^sha256:[a-f0-9]{64}$/u;
const error=(code,message)=>{throw new V1Error(code,message);};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function fields(value,keys){if(!object(value)||Object.keys(value).sort().join(',')!==[...keys].sort().join(','))error('invalid_field','invalid AI evidence metadata fields');}
function ref(value){fields(value,['artifactId','digest']);if(typeof value.artifactId!=='string'||!/^ART-[A-Za-z0-9_-]{1,76}$/u.test(value.artifactId)||(typeof value.digest!=='string'||!digest.test(value.digest)))error('invalid_field','invalid artifact reference');}
export function validateArtifactDeclaration(body){
 fields(body,['schemaVersion','artifactId','digest','aiAssisted']);assertNoPersonalData(body);ref({artifactId:body.artifactId,digest:body.digest});
 if(body.schemaVersion!==1||![true,false,'unknown'].includes(body.aiAssisted))error('invalid_field','invalid AI declaration');
}
export function validateSubmission(body){
 fields(body,['schemaVersion','submissionId','projectVersion','files']);assertNoPersonalData(body);
 if(body.schemaVersion!==1||(typeof body.submissionId!=='string'||!/^SUB-[A-Za-z0-9_-]{4,76}$/u.test(body.submissionId))||!Number.isSafeInteger(body.projectVersion)||body.projectVersion<1||!Array.isArray(body.files)||!body.files.length||body.files.length>20)error('invalid_field','invalid draft submission metadata');
 const files=new Set();
 for(const file of body.files){
  fields(file,['fileId','digest','artifacts','activityIds']);
  if(typeof file.fileId!=='string'||!/^FILE-[A-Za-z0-9_-]{1,75}$/u.test(file.fileId)||files.has(file.fileId)||(typeof file.digest!=='string'||!digest.test(file.digest))||!Array.isArray(file.artifacts)||!Array.isArray(file.activityIds)||file.artifacts.length>20||file.activityIds.length>100||file.artifacts.length+file.activityIds.length<1)error('invalid_field','invalid submission file binding');
  files.add(file.fileId);const refs=new Set();
  for(const artifact of file.artifacts){ref(artifact);if(refs.has(artifact.artifactId))error('invalid_field','duplicate artifact');refs.add(artifact.artifactId);}
  if(file.activityIds.some(id=>typeof id!=='string'||!identifier.test(id))||new Set(file.activityIds).size!==file.activityIds.length)error('invalid_field','invalid activity references');
 }
}
export function initializeAiEvidenceMetadata(db){db.exec(`
 CREATE TABLE IF NOT EXISTS ai_artifact_declaration (
  workspace TEXT NOT NULL,project_id TEXT NOT NULL,artifact_id TEXT NOT NULL,
  body TEXT NOT NULL,digest TEXT NOT NULL,declared_by TEXT NOT NULL,declared_ms INTEGER NOT NULL,
  PRIMARY KEY(workspace,project_id,artifact_id)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS ai_submission_manifest (
  workspace TEXT NOT NULL,project_id TEXT NOT NULL,submission_id TEXT NOT NULL,
  body TEXT NOT NULL,digest TEXT NOT NULL,declared_by TEXT NOT NULL,declared_ms INTEGER NOT NULL,
  PRIMARY KEY(workspace,project_id,submission_id)
 ) STRICT;
`);}
function readStored(row,validate){
 if(!row)return null;
 try{const value=JSON.parse(row.body);assertNoPersonalData(value);validate(value);if(bodyDigest(value)!==row.digest)throw Error();return value;}
 catch{error('contract_violation','stored AI evidence metadata is invalid');}
}
function nativeCurrent(row){return row.bound_project_version===row.project_version&&JSON.parse(row.project_data).status==='active'&&(row.current_task_version===row.task_version||row.task_status==='completed'&&row.current_task_version===row.task_version+1);}
export function nativeArtifact(db,workspace,projectId,id,{accepted=false,current=true}={}){
 const row=db.prepare(`SELECT a.*,t.project_id,t.version AS current_task_version,t.status AS task_status,p.version AS project_version,p.data AS project_data,c.project_version AS bound_project_version
  FROM draft_artifact a JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id
  JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id
  LEFT JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id
  WHERE a.workspace=? AND t.project_id=? AND a.id=?`).get(workspace,projectId,id);
 if(!row)error('not_found','artifact not found');
 if(hash(row.body)!==row.digest)error('contract_violation','stored artifact digest is invalid');
 if(current&&!nativeCurrent(row))error('version_conflict','artifact project context is stale');
 if(accepted){
  const checked=acceptedStage(db,workspace,projectId,row.project_version,row.task_id);
  const activeAuthor=db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(workspace,row.created_by);
  if(!checked||checked.artifact_id!==id||!activeAuthor)error('version_conflict','current independently accepted artifact required');
 }
 return row;
}
function totals(values){const result={records:0,assisted:0,unassisted:0,unknown:0};for(const value of values){result.records++;result[value===true?'assisted':value===false?'unassisted':'unknown']++;}return result;}
const ratio=t=>({numerator:t.unknown,denominator:t.records,value:t.records?t.unknown/t.records:null});
export function createAiEvidenceMetadata(db,{clock=Date.now}={}){
 const replay=new SqliteIdempotencyStore(db,{clock});
 function write(table,idColumn,{workspace,projectId,principalId,path,key,input,stored=input,id}){
  readIdempotencyKey(key);const scope=SqliteIdempotencyStore.scope(principalId,'POST',path,key),requestDigest=bodyDigest({workspace,projectId,input});
  db.exec('BEGIN IMMEDIATE');
  try{
   const receipt=replay.lookup(scope,requestDigest);
   if(receipt){db.exec('COMMIT');return {status:receipt.status,body:receipt.text,headers:{...receipt.headers,'Idempotent-Replayed':'true'}};}
   const old=db.prepare(`SELECT * FROM ${table} WHERE workspace=? AND project_id=? AND ${idColumn}=?`).get(workspace,projectId,id);
   const serialized=JSON.stringify(stored),storedDigest=bodyDigest(stored);
   if(old&&(old.digest!==storedDigest||bodyDigest(JSON.parse(old.body))!==old.digest))error('idempotency_conflict','immutable evidence metadata differs');
   if(!old)db.prepare(`INSERT INTO ${table} VALUES(?,?,?,?,?,?,?)`).run(workspace,projectId,id,serialized,storedDigest,principalId,clock());
   const body={schemaVersion:1,projectId,recordId:id,digest:storedDigest,submissionAuthorized:false,declarationVerifiedBySystem:false};
   const headers={'Cache-Control':'no-store'};replay.remember(scope,requestDigest,{status:201,text:JSON.stringify(body),headers});
   db.exec('COMMIT');return {status:201,body,headers};
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 return {
  declare(context){return write('ai_artifact_declaration','artifact_id',{...context,id:context.input.artifactId});},
  bind(context){return write('ai_submission_manifest','submission_id',{...context,id:context.input.submissionId});},
  declaration(workspace,projectId,id){
   const value=readStored(db.prepare('SELECT * FROM ai_artifact_declaration WHERE workspace=? AND project_id=? AND artifact_id=?').get(workspace,projectId,id),validateArtifactDeclaration);
   if(value&&value.artifactId!==id)error('contract_violation','stored artifact identifier differs');
   return value;
  },
  manifest(workspace,projectId,id){
   const value=readStored(db.prepare('SELECT * FROM ai_submission_manifest WHERE workspace=? AND project_id=? AND submission_id=?').get(workspace,projectId,id),stored=>{fields(stored,['input','activityDigests']);validateSubmission(stored.input);if(!Array.isArray(stored.activityDigests)||stored.activityDigests.length>2000)throw Error();const ids=new Set();for(const entry of stored.activityDigests){fields(entry,['activityId','digest']);if(typeof entry.activityId!=='string'||!identifier.test(entry.activityId)||typeof entry.digest!=='string'||!digest.test(entry.digest)||ids.has(entry.activityId))throw Error();ids.add(entry.activityId);}});
   if(value&&value.input.submissionId!==id)error('contract_violation','stored submission identifier differs');
   return value;
  },
 };
}
export function projectNativeEvidence(projectsDb,metadata,workspace,projectId){
 const budget=projectsDb.prepare('SELECT count(*) AS n,coalesce(sum(length(CAST(a.body AS BLOB))),0) AS bytes FROM draft_artifact a JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id WHERE a.workspace=? AND t.project_id=?').get(workspace,projectId);
 if(budget.n>1000||budget.bytes>128*1024)error('unavailable','native evidence input limit exceeded');
 const rows=projectsDb.prepare('SELECT a.id FROM draft_artifact a JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id WHERE a.workspace=? AND t.project_id=? ORDER BY a.created_at,a.id LIMIT 1001').all(workspace,projectId);
 return rows.map(({id})=>{
  const artifact=nativeArtifact(projectsDb,workspace,projectId,id,{current:false}),declaration=metadata.declaration(workspace,projectId,id);
  if(declaration&&declaration.digest!=='sha256:'+artifact.digest)error('contract_violation','artifact declaration digest differs');
  return {artifactId:id,taskId:artifact.task_id,digest:'sha256:'+artifact.digest,projectVersion:artifact.bound_project_version,currentContext:nativeCurrent(artifact),
   aiAssisted:declaration?.aiAssisted??'unknown',declarationBasis:declaration?'ingested_artifact_declaration':'not_declared',declarationVerifiedBySystem:false};
 });
}
export function submissionSnapshot(projectsDb,workspace,projectId,input,items){
 validateSubmission(input);
 const project=projectsDb.prepare('SELECT version,data FROM project WHERE workspace=? AND id=?').get(workspace,projectId);
 if(!project||project.version!==input.projectVersion||JSON.parse(project.data).status!=='active')error('version_conflict','submission project version differs');
 const activityDigests=new Map();
 for(const file of input.files){
  for(const artifact of file.artifacts){const row=nativeArtifact(projectsDb,workspace,projectId,artifact.artifactId,{accepted:true});if('sha256:'+row.digest!==artifact.digest)error('version_conflict','submission artifact digest differs');}
  for(const id of file.activityIds){const item=items.find(value=>value.activityId===id);if(!item)error('not_found','submission activity not found');activityDigests.set(id,item.digest);}
 }
 return {input,activityDigests:[...activityDigests].map(([activityId,digest])=>({activityId,digest}))};
}
export function projectSubmission(projectsDb,workspace,projectId,stored,items,native){
 if(!stored)error('not_found','submission manifest not found');
 const current=submissionSnapshot(projectsDb,workspace,projectId,stored.input,items);
 if(bodyDigest(current.activityDigests)!==bodyDigest(stored.activityDigests))error('version_conflict','submission activity changed');
 const all=new Map();
 const files=stored.input.files.map(file=>{
  const values=new Map();
  for(const artifact of file.artifacts){const item=native.find(row=>row.artifactId===artifact.artifactId);if(!item)error('version_conflict','submission artifact unavailable');values.set('artifact:'+item.artifactId,item.aiAssisted);}
  for(const id of file.activityIds)values.set('activity:'+id,items.find(item=>item.activityId===id).aiAssisted);
  for(const [key,value]of values)all.set(key,value);const counts=totals(values.values());
  return {...file,totals:counts,unknownRatio:ratio(counts)};
 });
 const counts=totals(all.values());return {submissionId:stored.input.submissionId,projectVersion:stored.input.projectVersion,files,totals:counts,unknownRatio:ratio(counts),fileDigestVerifiedBySystem:false,submissionAuthorized:false};
}
export {totals as evidenceTotals};
