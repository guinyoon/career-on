import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync} from 'node:fs';
import {normalizeRepositoryPlan,preflightRepositories} from './repository-preflight.mjs';
import {developmentStageContext} from './development-workflow.mjs';
import {DomainError} from './store.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const fail=(s,m)=>{throw new DomainError(s,m);};
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(p,dir)=>{try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}};
export const REPOSITORY_ROOT_MARKER='GUINYOON-REPOSITORY-STAGING';
function required(db,w,id){return !!db.prepare("SELECT 1 FROM development_stage WHERE workspace=? AND task_id=? AND stage='baseline'").get(w,id);}
function manifest(db,w,a){
 try{
  const c=developmentStageContext(db,w,a.task_id);
  if(!c||c.stage!=='baseline'||sha(a.body)!==a.digest)return null;
  const b=JSON.parse(a.body);
  if(!exact(b,['summary','repositories'])||typeof b.summary!=='string'||!b.summary.trim()||b.summary.length>2000)return null;
  const plan=normalizeRepositoryPlan({repositories:b.repositories});
  const scope=rows=>rows.map(r=>JSON.stringify([r.url.toLowerCase().replace(/\.git$/,''),r.baseCommit])).sort();
  return JSON.stringify(scope(plan.repositories))===JSON.stringify(scope(c.brief.repositories))?plan:null;
 }catch{return null;}
}
function observe(rootInput,w,a,plan){
 if(typeof rootInput!=='string'||!rootInput||!/^ART-[a-f0-9-]{36}$/.test(a.id))fail(409,'isolated repository staging not configured');
 const root=resolve(rootInput),marker=join(root,REPOSITORY_ROOT_MARKER),workspace=join(root,sha(w)),folder=join(workspace,a.id);
 try{
  if(!ordinary(root,true)||!ordinary(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-repository-staging-v1'||!ordinary(workspace,true)||!ordinary(folder,true))fail(409,'isolated repository staging unavailable');
  return preflightRepositories(folder,plan);
 }catch(e){if(e instanceof DomainError)throw e;fail(409,'repository staging inspection failed');}
}
export function inspectRepositoryArtifact(db,w,a,actor,root,now){
 if(!required(db,w,a.task_id))fail(409,'not a development baseline artifact');
 if(a.created_by===actor||db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='claimed'").get(w,a.run_id,actor))fail(403,'independent repository inspector required');
 const plan=manifest(db,w,a);if(!plan)fail(409,'exact approved repository scope required');
 const report=observe(root,w,a,plan),body=JSON.stringify(report),manifestDigest=sha(JSON.stringify(plan)),reportDigest=sha(body);
 if(!report.pass)return {pass:false,report,recorded:false,mergeAuthorized:false};
 const old=db.prepare('SELECT * FROM repository_inspection WHERE workspace=? AND artifact_id=?').get(w,a.id);
 if(old){if(old.actor!==actor||old.artifact_digest!==a.digest||old.manifest_digest!==manifestDigest||old.report_digest!==reportDigest||old.report!==body)fail(409,'immutable repository inspection');}
 else db.prepare('INSERT INTO repository_inspection VALUES(?,?,?,?,?,?,?,?)').run(w,a.id,a.digest,manifestDigest,body,reportDigest,actor,now);
 return {pass:true,report,recorded:true,reportDigest,mergeAuthorized:false};
}
export function repositoryInspectionCurrent(db,w,a,root,{finalActor=null,now=Date.now()}={}){
 if(!required(db,w,a.task_id))return true;
 try{
  const plan=manifest(db,w,a),r=db.prepare('SELECT * FROM repository_inspection WHERE workspace=? AND artifact_id=?').get(w,a.id);
  if(!plan||!r||r.actor===a.created_by||r.actor===finalActor||r.at>now||!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,r.actor)||r.artifact_digest!==a.digest||r.manifest_digest!==sha(JSON.stringify(plan))||r.report_digest!==sha(r.report)||JSON.parse(r.report).pass!==true)return false;
  const report=observe(root,w,a,plan);return report.pass&&JSON.stringify(report)===r.report;
 }catch{return false;}
}
