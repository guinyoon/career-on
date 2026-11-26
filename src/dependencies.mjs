import {createHash} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
const planDigest=p=>sha(JSON.stringify([p.task_id,p.task_version,p.project_version,p.body]));
export function dependencyGate(db,w,id,version,ctx={visiting:new Set(),memo:new Map(),remaining:256}){
 const key=id+':'+version;if(ctx.memo.has(key))return ctx.memo.get(key);if(ctx.visiting.has(key)||--ctx.remaining<0)return false;
 ctx.visiting.add(key);const result=checkDependencies(db,w,id,version,ctx);ctx.visiting.delete(key);ctx.memo.set(key,result);return result;
}
function checkDependencies(db,w,id,version,ctx){
 const p=db.prepare('SELECT d.*,a.actor AS approver,t.project_id,pr.version AS pv FROM dependency_plan d JOIN task t ON t.workspace=d.workspace AND t.id=d.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id LEFT JOIN dependency_approval a ON a.workspace=d.workspace AND a.task_id=d.task_id AND a.task_version=d.task_version WHERE d.workspace=? AND d.task_id=? AND d.task_version=?').get(w,id,version);
 if(!p)return db.prepare('SELECT 1 FROM dependency_plan WHERE workspace=? AND task_id=?').get(w,id)?false:null;
 if(!p.approver||p.actor===p.approver||!active(db,w,p.actor)||!active(db,w,p.approver)||p.project_version!==p.pv||planDigest(p)!==p.digest)return false;
 for(const predecessor of JSON.parse(p.body)){
  const a=db.prepare("SELECT a.id,a.body,a.digest,a.task_version,d.digest AS accepted_digest,t.data FROM task t JOIN draft_artifact a ON a.workspace=t.workspace AND a.task_id=t.id JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id AND c.project_version=? JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id AND d.task_version=t.version AND d.decision='accept' JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id AND r.decision='PASS' LEFT JOIN knowledge_quarantine q ON q.workspace=a.workspace AND q.artifact_id=a.id WHERE t.workspace=? AND t.id=? AND t.project_id=? AND t.status='completed' AND q.artifact_id IS NULL").get(p.pv,w,predecessor,p.project_id);
  if(!a||sha(a.body)!==a.digest||a.accepted_digest!==a.digest||JSON.parse(a.data).evidence!=='artifact:'+a.id+' sha256:'+a.digest||dependencyGate(db,w,predecessor,a.task_version,ctx)===false)return false;
 }
 return true;
}
export class Dependencies{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.people=new People(store,{clock});this.clock=clock;}
 task(p,id,version){
  const t=this.db.prepare('SELECT t.*,pr.version AS pv,pr.data AS pd FROM task t JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id WHERE t.workspace=? AND t.id=?').get(p.workspace,text(id,80,'task id'));
  if(!t)fail(404,'task not found');
  if(t.version!==version||!['open','rework'].includes(t.status)||JSON.parse(t.pd).kind!=='internal'||JSON.parse(t.pd).status!=='active'||this.db.prepare('SELECT 1 FROM run WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,id,version))fail(409,'current unqueued internal task required');
  return t;
 }
 configure(p,input){
  p=this.store.require(p,'workflow:configure');exact(input,['taskId','taskVersion','dependsOn']);
  if(!Array.isArray(input.dependsOn)||input.dependsOn.length<1||input.dependsOn.length>8||new Set(input.dependsOn).size!==input.dependsOn.length||input.dependsOn.some(v=>typeof v!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(v)))fail(400,'1-8 unique task dependencies required');
  return this.people.tx(()=>{
   const t=this.task(p,input.taskId,input.taskVersion);
   const edges=new Map(this.db.prepare('SELECT d.task_id,d.body FROM dependency_plan d JOIN task t ON t.workspace=d.workspace AND t.id=d.task_id AND t.version=d.task_version WHERE d.workspace=? AND t.project_id=? AND d.project_version=?').all(p.workspace,t.project_id,t.pv).map(r=>[r.task_id,JSON.parse(r.body)]));
   for(const id of input.dependsOn)if(!this.db.prepare('SELECT 1 FROM task WHERE workspace=? AND id=? AND project_id=?').get(p.workspace,id,t.project_id))fail(404,'same-project predecessor required');
   edges.set(t.id,input.dependsOn);
   const visiting=new Set(),done=new Set();
   function visit(id){if(visiting.has(id))fail(409,'dependency cycle');if(done.has(id))return;visiting.add(id);for(const dep of edges.get(id)??[])visit(dep);visiting.delete(id);done.add(id);}
   visit(t.id);
   if(this.db.prepare('SELECT 1 FROM dependency_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version))fail(409,'immutable dependency plan');
   const body=JSON.stringify([...input.dependsOn].sort()),digest=planDigest({task_id:t.id,task_version:t.version,project_version:t.pv,body});
   this.db.prepare('INSERT INTO dependency_plan VALUES(?,?,?,?,?,?,?,?)').run(p.workspace,t.id,t.version,t.pv,body,digest,p.id,this.clock());
   return {taskId:t.id,taskVersion:t.version,digest,approved:false};
  });
 }
 approve(p,input){
  p=this.store.require(p,'workflow:approve');exact(input,['taskId','taskVersion','digest']);
  return this.people.tx(()=>{
   const t=this.task(p,input.taskId,input.taskVersion),d=this.db.prepare('SELECT * FROM dependency_plan WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version);
   if(!d||d.project_version!==t.pv||d.digest!==input.digest||planDigest(d)!==d.digest||!active(this.db,p.workspace,d.actor))fail(409,'current dependency plan required');
   if(d.actor===p.id)fail(403,'independent approval required');
   if(this.db.prepare('SELECT 1 FROM dependency_approval WHERE workspace=? AND task_id=? AND task_version=?').get(p.workspace,t.id,t.version))fail(409,'approval immutable');
   this.db.prepare('INSERT INTO dependency_approval VALUES(?,?,?,?,?)').run(p.workspace,t.id,t.version,p.id,this.clock());
   return {taskId:t.id,approved:true};
  });
 }
 list(p){
  p=this.store.require(p,'work:read');
  return this.db.prepare('SELECT d.task_id,d.task_version,d.project_version,d.body,d.digest,a.actor AS approver FROM dependency_plan d LEFT JOIN dependency_approval a ON a.workspace=d.workspace AND a.task_id=d.task_id AND a.task_version=d.task_version WHERE d.workspace=? ORDER BY d.at,d.task_id LIMIT 200').all(p.workspace).map(d=>({taskId:d.task_id,taskVersion:d.task_version,projectVersion:d.project_version,dependsOn:JSON.parse(d.body),digest:d.digest,approved:!!d.approver,ready:dependencyGate(this.db,p.workspace,d.task_id,d.task_version)===true}));
 }
}
