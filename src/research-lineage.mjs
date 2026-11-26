import {createHash} from 'node:crypto';
import {parseWorldBank} from './public-research.mjs';
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
const sha=s=>createHash('sha256').update(s).digest('hex');
export function captureRecord(db,w,id){
 const r=db.prepare("SELECT j.*,a.actor AS approver,a.at AS approved_at,e.actor AS executor,e.source_key AS executed_key,e.started_at,e.finished_at,c.observed_at,c.raw,c.digest AS raw_digest FROM research_job j JOIN research_approval a ON a.workspace=j.workspace AND a.job_id=j.id JOIN research_execution e ON e.workspace=j.workspace AND e.job_id=j.id JOIN research_capture c ON c.workspace=j.workspace AND c.job_id=j.id WHERE j.workspace=? AND j.id=?").get(w,id);
 if(!r||r.status!=='complete'||r.digest!==sha(JSON.stringify([r.project_id,r.project_version,r.source_key,r.purpose,r.expires_at]))||r.source_key!==r.executed_key||new Set([r.actor,r.approver,r.executor]).size!==3||![r.created_at,r.approved_at,r.started_at,r.observed_at,r.finished_at,r.expires_at].every(Number.isSafeInteger)||!(r.created_at<=r.approved_at&&r.approved_at<=r.started_at&&r.started_at<=r.observed_at&&r.observed_at<=r.finished_at&&r.finished_at<r.expires_at&&r.finished_at-r.started_at<20000))return null;
 try{const candidate=parseWorldBank(r.source_key,Buffer.from(r.raw),r.observed_at);if(candidate.rawDigest!==r.raw_digest)return null;return {row:r,candidate};}catch{return null;}
}
// Manual evidence has no automated capture lineage; it remains independently reviewed but not independently fetched.
export function captureLineageValid(db,w,s,now){
 const a=db.prepare('SELECT * FROM research_adoption WHERE workspace=? AND source_id=?').get(w,s.id);
 if(!a)return true;
 const c=captureRecord(db,w,a.job_id);
 if(!c)return false;
 const {row:r,candidate:{evidenceDraft:d}}=c;
 const pr=db.prepare('SELECT version,data FROM project WHERE workspace=? AND id=?').get(w,r.project_id);
 if(!pr||pr.version!==r.project_version||JSON.parse(pr.data).status!=='active'||![r.actor,r.approver,r.executor,a.actor].every(id=>active(db,w,id))||new Set([r.actor,r.approver,r.executor,a.actor]).size!==4||a.actor!==s.actor||a.at<r.finished_at||a.at>now||s.at>a.at)return false;
 return s.project_id===r.project_id&&s.source_url===d.sourceUrl&&s.title===d.title&&s.excerpt===d.excerpt&&s.observed_at===d.observedAt&&s.limitations===d.limitations;
}
