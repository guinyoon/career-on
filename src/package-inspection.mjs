import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync} from 'node:fs';
import {normalizeDeliveryPlan,preflightDelivery} from './delivery-preflight.mjs';
import {DomainError} from './store.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const fail=(s,m)=>{throw new DomainError(s,m);};
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(p,dir)=>{try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}};
export const PACKAGE_ROOT_MARKER='GUINYOON-PACKAGE-STAGING';
export function packageRequired(db,w,taskId){
 return !!db.prepare("SELECT 1 FROM contest_stage WHERE workspace=? AND task_id=? AND stage='package'").get(w,taskId);
}
export function packageManifest(a){
 try{
  if(sha(a.body)!==a.digest)return null;
  const b=JSON.parse(a.body);if(!exact(b,['summary','files'])||typeof b.summary!=='string'||!b.summary.trim()||b.summary.length>2000)return null;
  const plan=normalizeDeliveryPlan({files:b.files});
  if(plan.files.some(f=>f.expectedSha256===null))return null;
  return plan;
 }catch{return null;}
}
export function packageDirectory(rootInput,w,id){
 if(typeof rootInput!=='string'||!rootInput||!/^ART-[a-f0-9-]{36}$/.test(id))fail(409,'isolated package staging not configured');
 const root=resolve(rootInput),marker=join(root,PACKAGE_ROOT_MARKER),workspace=join(root,sha(w)),folder=join(workspace,id);
 if(!ordinary(root,true)||!ordinary(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-package-staging-v1'||!ordinary(workspace,true)||!ordinary(folder,true))fail(409,'isolated package staging unavailable');
 return folder;
}
function observe(root,w,a,plan){
 try{return preflightDelivery(packageDirectory(root,w,a.id),plan);}catch(e){if(e instanceof DomainError)throw e;fail(409,'package staging inspection failed');}
}
export function inspectPackageArtifact(db,w,a,actor,root,now){
 if(!packageRequired(db,w,a.task_id))fail(409,'not a contest package artifact');
 if(a.created_by===actor||db.prepare("SELECT 1 FROM run_log WHERE workspace=? AND run_id=? AND actor=? AND action='claimed'").get(w,a.run_id,actor))fail(403,'independent package inspector required');
 const plan=packageManifest(a);if(!plan)fail(409,'package manifest with exact file digests required');
 const report=observe(root,w,a,plan),body=JSON.stringify(report),manifestDigest=sha(JSON.stringify(plan)),reportDigest=sha(body);
 if(!report.pass)return {pass:false,report,recorded:false,submissionAuthorized:false};
 const old=db.prepare('SELECT * FROM package_inspection WHERE workspace=? AND artifact_id=?').get(w,a.id);
 if(old){if(old.actor!==actor||old.artifact_digest!==a.digest||old.manifest_digest!==manifestDigest||old.report_digest!==reportDigest||old.report!==body)fail(409,'immutable package inspection');}
 else db.prepare('INSERT INTO package_inspection VALUES(?,?,?,?,?,?,?,?)').run(w,a.id,a.digest,manifestDigest,body,reportDigest,actor,now);
 return {pass:true,report,recorded:true,reportDigest,submissionAuthorized:false};
}
export function packageInspectionCurrent(db,w,a,root,{finalActor=null,now=Date.now()}={}){
 if(!packageRequired(db,w,a.task_id))return true;
 try{
  const plan=packageManifest(a),r=db.prepare('SELECT * FROM package_inspection WHERE workspace=? AND artifact_id=?').get(w,a.id);
  if(!plan||!r||r.actor===a.created_by||r.actor===finalActor||r.at>now||!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,r.actor)||r.artifact_digest!==a.digest||r.manifest_digest!==sha(JSON.stringify(plan))||r.report_digest!==sha(r.report)||JSON.parse(r.report).pass!==true)return false;
  // Re-read the exact bytes at review/acceptance; never trust client-supplied reports.
  const current=observe(root,w,a,plan);return current.pass&&JSON.stringify(current)===r.report;
 }catch{return false;}
}
