import {createHash} from 'node:crypto';
import {DomainError,text,day} from './store.mjs';
import {WorkStore} from './work.mjs';
const fail=(s,m)=>{throw new DomainError(s,m);};
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
const areas={frontend:['H-R005','Web frontend'],backend:['H-R008','Backend'],mobile:['H-R006','Mobile'],data:['H-R016','Data engineering'],ai:['H-R010','AI integration'],infra:['H-R014','Infrastructure']};
function normalize(v){
 if(!exact(v,['projectVersion','repositories','goal','acceptance','constraints','areas','dueDay'])||!Number.isSafeInteger(v.projectVersion)||v.projectVersion<1||!Array.isArray(v.repositories)||v.repositories.length<1||v.repositories.length>6||!Array.isArray(v.areas)||!v.areas.length||v.areas.length>6||new Set(v.areas).size!==v.areas.length||!v.areas.every(x=>typeof x==='string'&&Object.hasOwn(areas,x)))fail(400,'invalid development brief');
 const repos=v.repositories.map(r=>{
  if(!exact(r,['url','baseCommit'])||typeof r.url!=='string'||!/^https:\/\/github\.com\/[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(r.url)||r.url.toLowerCase()==='https://github.com/sunwoo162/chwippo'||typeof r.baseCommit!=='string'||!(/^[0-9a-f]{40}$/.test(r.baseCommit)))fail(400,'explicit allowed repository and full base commit required');
  return {url:r.url,baseCommit:r.baseCommit};
 }).sort((a,b)=>a.url.localeCompare(b.url,'en'));
 if(new Set(repos.map(r=>r.url.toLowerCase().replace(/\.git$/,''))).size!==repos.length||repos.some(r=>r.url.toLowerCase().replace(/\.git$/,'')==='https://github.com/sunwoo162/chwippo'))fail(400,'duplicate or personal repository');
 return {projectVersion:v.projectVersion,repositories:repos,goal:text(v.goal,2000,'goal'),acceptance:text(v.acceptance,2000,'acceptance'),constraints:text(v.constraints,2000,'constraints'),areas:[...v.areas].sort(),dueDay:v.dueDay===null?null:day(v.dueDay)};
}
const stage=(key,role,title,acceptance,depends)=>({key,role,title,acceptance,depends});
export function developmentStages(b){
 const base=[stage('baseline','H-R002','Baseline and scope verification','Verify repository identity, full baseline, dirty worktree, ownership, permitted changes, environment and existing tests. No code modifications.',[]),stage('design','H-R002','Architecture and implementation plan','Trace requirements to interfaces, risk, test plan and rollback. Preserve existing ownership and approved scope.',['baseline'])];
 for(const a of b.areas){const [role,title]=areas[a];base.push(stage('build-'+a,role,title+' implementation','Use isolated branch and approved baseline. Record changed files, commit, reproducible tests, known limitations; no merge or deployment.',['design']));}
 base.push(stage('integration','H-R018','Integration and regression tests','Actual reproducible test results, dependency compatibility, failures, coverage limits, security/access boundary.',b.areas.map(a=>'build-'+a)),stage('audit','J-R005','Independent technical review','Review requirements, code and test evidence, reproducibility, safety, licenses and release blockers. No self approval.',['integration']),stage('handoff','B-R006','Delivery and release handoff','Record reviewed commit IDs, test evidence, instructions, migration and rollback plan. Production deployment requires separate authorization.',['audit']));
 return base;
}
const stageId=(p,v,k)=>'DEV-'+sha(JSON.stringify([p,v,k])).slice(0,36);
const digest=(p,v,b)=>sha(JSON.stringify([p,v,b]));
function current(db,w,p,v){
 const pr=db.prepare('SELECT * FROM project WHERE workspace=? AND id=?').get(w,p);
 if(!pr||pr.version!==v)return null;
 const pd=JSON.parse(pr.data);if(pd.kind!=='development'||pd.status!=='active'||pd.duplicateCandidate)return null;
 const r=db.prepare('SELECT b.*,a.actor AS approver,a.digest AS approved_digest FROM development_brief b JOIN development_approval a ON a.workspace=b.workspace AND a.project_id=b.project_id AND a.project_version=b.project_version WHERE b.workspace=? AND b.project_id=? AND b.project_version=?').get(w,p,v);
 if(!r||r.actor===r.approver||![r.actor,r.approver].every(x=>active(db,w,x))||r.digest!==r.approved_digest||digest(p,v,r.body)!==r.digest)return null;
 try{const b=normalize(JSON.parse(r.body));return JSON.stringify(b)===r.body?{b,digest:r.digest,stages:developmentStages(b)}:null;}catch{return null;}
}
function matchingTask(db,w,p,v,s){
 const id=stageId(p,v,s.key),row=db.prepare('SELECT t.* FROM development_stage b JOIN task t ON t.workspace=b.workspace AND t.id=b.task_id WHERE b.workspace=? AND b.project_id=? AND b.project_version=? AND b.stage=? AND b.task_id=? AND t.project_id=?').get(w,p,v,s.key,id,p);
 if(!row)return null;
 const t=JSON.parse(row.data);return t.roleSlot===s.role&&t.title===s.title&&t.acceptance===s.acceptance?row:null;
}
function accepted(db,w,p,v,s){
 const t=matchingTask(db,w,p,v,s);if(!t||t.status!=='completed')return false;
 const a=db.prepare("SELECT a.*,r.actor AS reviewer,r.checks,d.actor AS approver,d.digest AS approved_digest FROM draft_artifact a JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id AND c.project_version=? JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id AND r.decision='PASS' JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id AND d.task_version=? AND d.decision='accept' LEFT JOIN knowledge_quarantine q ON q.workspace=a.workspace AND q.artifact_id=a.id WHERE a.workspace=? AND a.task_id=? AND a.task_version=? AND q.artifact_id IS NULL").get(v,t.version,w,t.id,t.version-1);
 return !!a&&sha(a.body)===a.digest&&a.approved_digest===a.digest&&JSON.parse(t.data).evidence==='artifact:'+a.id+' sha256:'+a.digest&&new Set([a.created_by,a.reviewer,a.approver]).size===3&&[a.reviewer,a.approver].every(x=>active(db,w,x))&&['acceptance','evidence','safety'].every(k=>JSON.parse(a.checks)[k]==='PASS')?a:null;
}
export function developmentStageGate(db,w,id){
 const row=db.prepare('SELECT * FROM development_stage WHERE workspace=? AND task_id=?').get(w,id);if(!row)return null;
 const c=current(db,w,row.project_id,row.project_version);if(!c)return false;
 const {project_id:p,project_version:v}=row,s=c.stages.find(x=>x.key===row.stage);
 if(!s||!matchingTask(db,w,p,v,s))return false;
 const seen=new Set();
 function ready(k){if(seen.has(k))return true;const n=c.stages.find(x=>x.key===k);if(!n||!accepted(db,w,p,v,n)||!n.depends.every(ready))return false;seen.add(k);return true;}
 return s.depends.every(ready);
}
export function acceptedDevelopmentHandoff(db, workspace, projectId, expectedDigest){
 const project=db.prepare('SELECT version FROM project WHERE workspace=? AND id=?').get(workspace,projectId);
 const approved=project&&current(db,workspace,projectId,project.version);
 const handoff=approved?.stages.find(stage=>stage.key==='handoff');
 if(!handoff)return null;
 const artifact=accepted(db,workspace,projectId,project.version,handoff);
 if(!artifact||artifact.digest!==expectedDigest||!developmentStageGate(db,workspace,artifact.task_id))return null;
 return {projectId,projectVersion:project.version,artifactId:artifact.id,digest:artifact.digest};
}
export function developmentStageContext(db,w,taskId){
 const row=db.prepare('SELECT * FROM development_stage WHERE workspace=? AND task_id=?').get(w,taskId);if(!row)return null;
 if(developmentStageGate(db,w,taskId)!==true)fail(409,'development stage context no longer current');
 const c=current(db,w,row.project_id,row.project_version),s=c.stages.find(x=>x.key===row.stage);
 const predecessors=s.depends.map(key=>{
  const n=c.stages.find(x=>x.key===key),a=accepted(db,w,row.project_id,row.project_version,n);
  if(!a)fail(409,'predecessor no longer current');
  return {stage:key,taskId:a.task_id,artifactId:a.id,digest:a.digest,body:a.body};
 });
 return {kind:'development',projectId:row.project_id,projectVersion:row.project_version,stage:row.stage,briefDigest:c.digest,brief:c.b,predecessors,
  ...(row.stage==='baseline'?{emptyRepositoryProcedure:'Stop if no baseline exists. An authorized operator creates and verifies the initial README, license and ignore-file commit in the approved repository. Record its full SHA in a new development brief and obtain independent approval before continuing.'}:{}),
  repositoryVerifiedBySystem:false};
}
export class DevelopmentWorkflow{
 constructor(store,{clock=Date.now}={}){this.store=store;this.db=store.db;this.clock=clock;this.work=new WorkStore(store);}
 propose(p,project,input){
  p=this.store.require(p,'workflow:configure');project=text(project,80,'project id');const b=normalize(input);
  return this.work.transaction(()=>{
   const pr=this.work.row(p,'project',project),pd=JSON.parse(pr.data);
   if(pr.version!==b.projectVersion||pd.kind!=='development'||pd.status!=='active'||pd.duplicateCandidate)fail(409,'active current development project required');
   if(pd.sourceUrl&&!b.repositories.some(r=>r.url===pd.sourceUrl))fail(409,'project source repository must be included');
   if(this.db.prepare('SELECT 1 FROM development_brief WHERE workspace=? AND project_id=? AND project_version=?').get(p.workspace,project,pr.version))fail(409,'immutable development brief');
   const body=JSON.stringify(b),h=digest(project,pr.version,body);
   this.db.prepare('INSERT INTO development_brief VALUES(?,?,?,?,?,?,?)').run(p.workspace,project,pr.version,body,h,p.id,this.clock());
   return {projectId:project,projectVersion:pr.version,digest:h,stages:developmentStages(b),approved:false,repositoryVerifiedBySystem:false,deploymentAuthorized:false};
  });
 }
 approve(p,project,input){
  p=this.store.require(p,'development:approve');this.store.require(p,'work:write');project=text(project,80,'project id');
  if(!exact(input,['projectVersion','digest','reason','checks'])||!Number.isSafeInteger(input.projectVersion)||!exact(input.checks,['ownership','scope','baseline','isolation'])||!Object.values(input.checks).every(x=>x==='PASS'))fail(400,'explicit scope approval and all checks required');
  const reason=text(input.reason,2000,'reason');
  return this.work.transaction(()=>{
   const w=p.workspace,r=this.db.prepare('SELECT * FROM development_brief WHERE workspace=? AND project_id=? AND project_version=?').get(w,project,input.projectVersion);
   if(!r||!active(this.db,w,r.actor)||r.digest!==input.digest||digest(project,r.project_version,r.body)!==r.digest)fail(409,'current brief required');
   if(r.actor===p.id)fail(403,'independent authorized approval required');
   if(this.db.prepare('SELECT 1 FROM development_approval WHERE workspace=? AND project_id=? AND project_version=?').get(w,project,r.project_version))fail(409,'immutable development approval');
   this.db.prepare('INSERT INTO development_approval VALUES(?,?,?,?,?,?,?)').run(w,project,r.project_version,p.id,r.digest,reason,this.clock());
   const c=current(this.db,w,project,r.project_version);if(!c)fail(409,'brief not current');
   const tasks=c.stages.map(s=>{
    const id=stageId(project,r.project_version,s.key);
    this.work.insertTask(p,id,project,{title:s.title,department:s.role[0],roleSlot:s.role,dueDay:c.b.dueDay,description:'Approved development scope: '+s.key,acceptance:s.acceptance,status:'open',blockReason:null,submittedBy:null,evidence:null,review:null});
    this.db.prepare('INSERT INTO development_stage VALUES(?,?,?,?,?)').run(w,id,project,r.project_version,s.key);
    return {id,stage:s.key,role:s.role,depends:s.depends};
   });
   return {projectId:project,projectVersion:r.project_version,approved:true,tasks,repositoryVerifiedBySystem:false,mergeAuthorized:false,deploymentAuthorized:false};
  });
 }
 list(p,project){
  p=this.store.require(p,'work:read');project=text(project,80,'project id');this.work.row(p,'project',project);
  const w=p.workspace,rows=this.db.prepare('SELECT b.*,a.actor AS approver FROM development_brief b LEFT JOIN development_approval a ON a.workspace=b.workspace AND a.project_id=b.project_id AND a.project_version=b.project_version WHERE b.workspace=? AND b.project_id=? ORDER BY b.project_version DESC LIMIT 20').all(w,project);
  return {briefs:rows.map(r=>({projectVersion:r.project_version,digest:r.digest,body:JSON.parse(r.body),approved:!!r.approver,current:!!current(this.db,w,project,r.project_version),tasks:this.db.prepare('SELECT s.stage,s.task_id,t.status FROM development_stage s JOIN task t ON t.workspace=s.workspace AND t.id=s.task_id WHERE s.workspace=? AND s.project_id=? AND s.project_version=? ORDER BY s.stage').all(w,project,r.project_version).map(t=>({...t,prerequisitesReady:developmentStageGate(this.db,w,t.task_id)===true}))})),repositoryVerifiedBySystem:false,mergeAuthorized:false,deploymentAuthorized:false};
 }
}
