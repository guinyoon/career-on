import {companyNextActions} from './company-next-actions.mjs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {resolve,join,dirname} from 'node:path';
import {lstatSync,realpathSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {Store,ENTERPRISE_SCHEMAS} from './store.mjs';
import {inspectSchema,SCHEMA_VERSION} from './schema-migration.mjs';
import {makeServer} from './server.mjs';
import {PACKAGE_ROOT_MARKER} from './package-inspection.mjs';
import {REPOSITORY_ROOT_MARKER} from './repository-inspection.mjs';
import {STAGING_MARKER} from './repository-preflight.mjs';
import {stageContext} from './stage-handoff.mjs';
import {normalizeDraft,renderDraftPreview} from './v1-draft-render.mjs';
import {OptimizationWatch} from './optimization-watch.mjs';
import {readWatchSnapshot} from './resource-watch-snapshot.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const marker='GUINYOON-V1-STAGING', markerValue='guinyoon-v1-staging-v1';
function ordinary(p,dir){
 try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}
}
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
function marked(root,name,value){
 const p=join(root,name);
 return ordinary(root,true)&&ordinary(p,false)&&lstatSync(p).size<=64&&readFileSync(p,'utf8').trim()===value;
}
function writeMarker(root,name,value){writeFileSync(join(root,name),value+'\n',{flag:'wx',mode:0o600});}
function paths(input){
 assert(typeof input==='string'&&input.trim()&&input.length<=500,'explicit staging root required');
 const root=resolve(input);
 return {root,db:join(root,'db'),packages:join(root,'packages'),repositories:join(root,'repositories')};
}
function validate(input){
 const p=paths(input),path=join(p.db,'enterprise.sqlite');
 assert(marked(p.root,marker,markerValue)&&marked(p.db,'ENTERPRISE','careeron-enterprise-v1')&&marked(p.packages,PACKAGE_ROOT_MARKER,'guinyoon-package-staging-v1')&&marked(p.repositories,REPOSITORY_ROOT_MARKER,'guinyoon-repository-staging-v1')&&ordinary(path,false),'dedicated V1 staging root required');
 for(const suffix of ['-wal','-shm','-journal']){
  try{lstatSync(path+suffix);assert(ordinary(path+suffix,false),'linked database sidecar');}catch(e){if(e.code!=='ENOENT')throw e;}
 }
 return {...p,path};
}
function readDb(input,fn){
 const p=validate(input),db=new DatabaseSync(p.path,{readOnly:true});
 try{
  db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=3000; BEGIN');
  const schema=inspectSchema(db,ENTERPRISE_SCHEMAS);
  assert(schema.version===SCHEMA_VERSION&&schema.missingObjects===0,'current staging schema required; no automatic migration');
  const result=fn(db,p,schema);db.exec('COMMIT');return result;
 }finally{db.close();}
}
export function checkV1Staging(input){
 return readDb(input,(db,p,schema)=>{
  assert(db.prepare('PRAGMA quick_check').all().every(x=>Object.values(x)[0]==='ok')&&!db.prepare('PRAGMA foreign_key_check').get(),'staging integrity failed');
  const counts=Object.fromEntries(['principal','project','task','run','employee'].map(t=>[t,db.prepare('SELECT count(*) AS n FROM '+t).get().n]));
  return {staging:true,schema,integrity:true,counts,inspectionRootsConfigured:true,liveModelEnabled:false,externalResearchEnabled:false,productionAuthorized:false,credentialsPrinted:false};
 });
}
export function initializeV1Staging(input){
 const p=paths(input);
 assert(ordinary(dirname(p.root),true),'ordinary existing parent required');
 // mkdir without recursive or overwrite. An incomplete initialization is never auto-deleted or reused.
 mkdirSync(p.root,{mode:0o700});
 const s=new Store(p.db,{initialize:true});s.close();
 for(const [dir,name,value] of [[p.packages,PACKAGE_ROOT_MARKER,'guinyoon-package-staging-v1'],[p.repositories,REPOSITORY_ROOT_MARKER,'guinyoon-repository-staging-v1']]){
  mkdirSync(dir,{mode:0o700});writeMarker(dir,name,value);
 }
 writeMarker(p.root,marker,markerValue);
 return checkV1Staging(p.root);
}
// Local filesystem operator only. Does not grant DB permissions, copy files or accept artifacts.
export function prepareV1ArtifactDirectory(input,{workspace,artifactId}){
 assert(typeof workspace==='string'&&workspace.length>=1&&workspace.length<=80&&typeof artifactId==='string'&&/^ART-[a-f0-9-]{36}$/.test(artifactId),'exact workspace and artifact required');
 const target=readDb(input,(db,p)=>{
  const a=db.prepare('SELECT a.*,t.version AS current_version,t.status AS task_status,c.project_version AS bound_project_version FROM draft_artifact a JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id LEFT JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id WHERE a.workspace=? AND a.id=? AND d.artifact_id IS NULL').get(workspace,artifactId);
  assert(a&&a.task_version===a.current_version&&['open','in_progress','rework'].includes(a.task_status)&&sha(a.body)===a.digest,'current undecided artifact required');
  const c=stageContext(db,workspace,a.task_id,Date.now());
  const isPackage=c?.kind==='contest'&&c.stage==='package',isRepository=c?.kind==='development'&&c.stage==='baseline';
  assert((isPackage||isRepository)&&c.projectVersion===a.bound_project_version,'current package or baseline artifact required');
  return {root:isPackage?p.packages:p.repositories,isRepository};
 });
 const folder=join(target.root,sha(workspace));
 try{mkdirSync(folder,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 assert(ordinary(folder,true),'ordinary workspace staging required');
 const dir=join(folder,artifactId);mkdirSync(dir,{mode:0o700});
 if(target.isRepository)writeMarker(dir,STAGING_MARKER,'guinyoon-dev-staging-v1');
 return {directory:dir,artifactId,kind:target.isRepository?'repository':'package',filesCopied:false,approvalAuthorized:false};
}
export function openV1Staging(input,{watchWorkspace=null,watchMode='foreground'}={}){
 if(watchWorkspace!==null&&(!/^[A-Za-z0-9_-]{1,80}$/.test(watchWorkspace)||typeof watchWorkspace!=='string'))throw Error('explicit watch workspace required');
 if(!['foreground','snapshot'].includes(watchMode)||watchMode==='snapshot'&&watchWorkspace===null)throw Error('explicit watch mode required');
 checkV1Staging(input);const p=validate(input),store=new Store(p.db);
 // No public research traffic from this isolated rehearsal runtime.
 try{
  const watch=watchWorkspace===null?null:watchMode==='snapshot'?{snapshot:()=>readWatchSnapshot(p.root)}:new OptimizationWatch();
  // The normal preparation ledger is outside the staging data root.
  const server=makeServer(store,{v1:{preparation:null},inspectionRoot:p.packages,repositoryRoot:p.repositories,optimizationWatch:watch,optimizationWorkspace:watchWorkspace,researchFetcher:async()=>{throw Error('external research disabled in V1 staging');}});
  if(watch&&watchMode==='foreground'){server.once('listening',()=>watch.start());server.once('close',()=>watch.stop());}
  return {store,server,watch};
 }catch(e){store.close();throw e;}
}

// Local operator preview of a current contest output artifact; never records acceptance.
export function readV1DraftPreviewPlan(input,{workspace,artifactId}){
 assert(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace)&&typeof artifactId==='string'&&/^ART-[a-f0-9-]{36}$/.test(artifactId),'exact workspace and artifact required');
 return readDb(input,db=>{
  const a=db.prepare('SELECT a.*,t.version AS current_version,t.status AS task_status,c.project_version AS bound_project_version FROM draft_artifact a JOIN task t ON t.workspace=a.workspace AND t.id=a.task_id JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id LEFT JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id WHERE a.workspace=? AND a.id=? AND d.artifact_id IS NULL').get(workspace,artifactId);
  assert(a&&a.task_version===a.current_version&&['open','in_progress','rework'].includes(a.task_status)&&sha(a.body)===a.digest,'current undecided output draft required');
  const c=stageContext(db,workspace,a.task_id,Date.now());
  assert(c?.kind==='contest'&&c.projectVersion===a.bound_project_version&&['output-document','output-presentation','output-data','output-design','output-video'].includes(c.stage),'approved contest output stage required');
  const plan=normalizeDraft(JSON.parse(a.body));
  assert(c.stage==='output-'+plan.kind,'draft format must match approved stage');
  return {artifactId,artifactDigest:a.digest,taskId:a.task_id,taskVersion:a.task_version,projectId:c.projectId,projectVersion:c.projectVersion,briefDigest:c.briefDigest,plan};
 });
}
export function renderV1CurrentDraft(input,args){
 // The actual renderer is restricted to the existing dedicated local company staging root.
 assert(same(resolve(input),resolve('.enterprise-staging')),'explicit company staging root required');
 const before=readV1DraftPreviewPlan(input,args),receipt=renderDraftPreview(before.plan),after=readV1DraftPreviewPlan(input,args);
 assert(JSON.stringify(before)===JSON.stringify(after),'draft changed during render; preview is unapproved');
 const {plan,...binding}=before;
 return {...binding,...receipt,approvalAuthorized:false,externalAuthorized:false};
}

export function openV1StagingStore(input){
 checkV1Staging(input);return new Store(validate(input).db);
}
export function readV1StagingManagementStatus(input,workspace){
 assert(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace),'explicit workspace required');
 return readDb(input,db=>{
  assert(db.prepare('SELECT 1 FROM project WHERE workspace=? LIMIT 1').get(workspace),'existing V1 workspace required');
  const last=db.prepare('SELECT bucket,at,result FROM management_cycle WHERE workspace=? ORDER BY bucket DESC LIMIT 1').get(workspace);
  const result=last?JSON.parse(last.result):null;
  const groups=db.prepare("SELECT department,kind,count(*) AS count FROM management_issue WHERE workspace=? AND state='open' GROUP BY department,kind ORDER BY department,kind").all(workspace);
  const runs=db.prepare('SELECT status,count(*) AS count FROM run WHERE workspace=? GROUP BY status ORDER BY status').all(workspace);
  const counts=Object.fromEntries(['project','task','employee'].map(t=>[t,db.prepare('SELECT count(*) AS n FROM '+t+' WHERE workspace=?').get(workspace).n]));
  const activeManager=!!db.prepare("SELECT 1 FROM principal WHERE workspace=? AND id='v1-local-management' AND active=1 AND scopes='[\"management:operate\"]'").get(workspace);
  return {workspace,counts,activeManager,lastCycleAt:last?.at??null,cycleCount:db.prepare('SELECT count(*) AS n FROM management_cycle WHERE workspace=?').get(workspace).n,latest:result?{queued:result.queued.length,recovered:result.recovered,openIssues:result.openIssues,pipeline:result.pipeline}:null,issues:groups,runs,modelEnabled:false,externalAuthorized:false,productionAuthorized:false};
 });
}

export function readV1CompanyNextActions(root,workspace,now=Date.now()){
 return readDb(root,db=>{
  const report=companyNextActions(db,workspace,now);
  const serviceWorkers=db.prepare("SELECT count(*) AS n FROM service_worker s JOIN employee e ON e.workspace=s.workspace AND e.id=s.employee_id WHERE s.workspace=? AND s.state='active' AND e.state='service'").get(workspace).n;
  return {...report,serviceWorkers};
 });
}
