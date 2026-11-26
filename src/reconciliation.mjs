import {createHash} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {Ops} from './ops.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const fail=(status,message)=>{throw new DomainError(status,message);};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
function snapshot(db,w,kind,id){
 if(kind==='run'){
  const r=db.prepare('SELECT * FROM run WHERE workspace=? AND id=?').get(w,id);
  if(!r||r.status!=='blocked_unknown'||r.lease_actor!==null||r.lease_until!==null||r.result!==null||db.prepare('SELECT 1 FROM draft_artifact WHERE workspace=? AND run_id=?').get(w,id))return null;
  const reservations=db.prepare('SELECT * FROM provider_reservation WHERE workspace=? AND run_id=? ORDER BY generation').all(w,id);
  if(reservations.some(x=>x.state==='reserved'))return null;
  const claimants=db.prepare("SELECT DISTINCT actor FROM run_log WHERE workspace=? AND run_id=? AND action='claimed' ORDER BY actor").all(w,id).map(x=>x.actor);
  return {digest:sha(JSON.stringify([r,reservations,claimants])),excluded:claimants};
 }
 if(kind==='research'){
  const j=db.prepare('SELECT * FROM research_job WHERE workspace=? AND id=?').get(w,id);
  if(!j||j.status!=='blocked_unknown'||db.prepare('SELECT 1 FROM research_capture WHERE workspace=? AND job_id=?').get(w,id))return null;
  const a=db.prepare('SELECT * FROM research_approval WHERE workspace=? AND job_id=?').get(w,id),e=db.prepare('SELECT * FROM research_execution WHERE workspace=? AND job_id=?').get(w,id);
  if(!a||!e||e.finished_at===null)return null;
  return {digest:sha(JSON.stringify([j,a,e])),excluded:[j.actor,a.actor,e.actor]};
 }
 return null;
}
export function dispositionCurrent(db,w,kind,id){
 const a=db.prepare('SELECT * FROM unknown_review WHERE workspace=? AND kind=? AND entity_id=?').get(w,kind,id),b=db.prepare('SELECT * FROM unknown_disposition WHERE workspace=? AND kind=? AND entity_id=?').get(w,kind,id);
 if(!a||!b||a.actor===b.actor||!active(db,w,a.actor)||!active(db,w,b.actor)||a.snapshot_digest!==b.snapshot_digest)return false;
 const s=snapshot(db,w,kind,id);
 return !!s&&s.digest===a.snapshot_digest&&![a.actor,b.actor].some(x=>s.excluded.includes(x));
}
export function unknownCounts(db,w,kind){
 const rows=kind==='run'?db.prepare("SELECT id FROM run WHERE workspace=? AND status='blocked_unknown'").all(w):db.prepare("SELECT id FROM research_job WHERE workspace=? AND status='blocked_unknown'").all(w);
 const reviewed=rows.filter(r=>dispositionCurrent(db,w,kind,r.id)).length;
 return {total:rows.length,reviewed,unresolved:rows.length-reviewed};
}
export class Reconciliation{
 constructor(store,{clock=Date.now}={}){this.store=store;this.db=store.db;this.clock=clock;this.ops=new Ops(store,{clock});}
 subject(kind,id){if(!['run','research'].includes(kind))fail(400,'invalid incident kind');return text(id,80,'incident id');}
 propose(p,kind,id,input){
  p=this.store.require(p,'work:review');id=this.subject(kind,id);
  if(!exact(input,['reason']))fail(400,'review reason required');const reason=text(input.reason,2000,'review reason');
  return this.ops.tx(()=>{
   const s=snapshot(this.db,p.workspace,kind,id);
   if(!s)fail(409,'closed unknown incident without usable result required');
   if(s.excluded.includes(p.id))fail(403,'independent incident reviewer required');
   if(this.db.prepare('SELECT 1 FROM unknown_review WHERE workspace=? AND kind=? AND entity_id=?').get(p.workspace,kind,id))fail(409,'immutable incident review');
   this.db.prepare('INSERT INTO unknown_review VALUES(?,?,?,?,?,?,?)').run(p.workspace,kind,id,s.digest,p.id,this.clock(),reason);
   return {kind,id,digest:s.digest,disposition:'review_proposed',outcomeVerified:false,retryAuthorized:false};
  });
 }
 approve(p,kind,id,input){
  p=this.store.require(p,'work:approve');id=this.subject(kind,id);
  if(!exact(input,['digest','reason']))fail(400,'review digest and reason required');const reason=text(input.reason,2000,'approval reason');
  return this.ops.tx(()=>{
   const w=p.workspace,a=this.db.prepare('SELECT * FROM unknown_review WHERE workspace=? AND kind=? AND entity_id=?').get(w,kind,id),s=snapshot(this.db,w,kind,id);
   if(!a||!s||a.snapshot_digest!==input.digest||a.snapshot_digest!==s.digest||!active(this.db,w,a.actor))fail(409,'current independent review required');
   if(a.actor===p.id||s.excluded.includes(p.id)||s.excluded.includes(a.actor))fail(403,'independent disposition approver required');
   if(this.db.prepare('SELECT 1 FROM unknown_disposition WHERE workspace=? AND kind=? AND entity_id=?').get(w,kind,id))fail(409,'immutable disposition');
   this.db.prepare('INSERT INTO unknown_disposition VALUES(?,?,?,?,?,?,?)').run(w,kind,id,s.digest,p.id,this.clock(),reason);
   return {kind,id,disposition:'abandoned_unknown',outcomeVerified:false,retryAuthorized:false,externalAuthorized:false};
  });
 }
 list(p){
  p=this.store.require(p,'work:read');
  const w=p.workspace,rows=this.db.prepare("SELECT 'run' AS kind,id,updated_at AS at FROM run WHERE workspace=? AND status='blocked_unknown' UNION ALL SELECT 'research',j.id,COALESCE(e.finished_at,j.created_at) FROM research_job j LEFT JOIN research_execution e ON e.workspace=j.workspace AND e.job_id=j.id WHERE j.workspace=? AND j.status='blocked_unknown' ORDER BY at DESC,id LIMIT 200").all(w,w);
  return {incidents:rows.map(r=>{const a=this.db.prepare('SELECT snapshot_digest FROM unknown_review WHERE workspace=? AND kind=? AND entity_id=?').get(w,r.kind,r.id);return {...r,reviewDigest:a?.snapshot_digest??null,disposition:dispositionCurrent(this.db,w,r.kind,r.id)?'abandoned_unknown':a?'review_recorded':'unreviewed',outcomeVerified:false,retryAuthorized:false};}),run:unknownCounts(this.db,w,'run'),research:unknownCounts(this.db,w,'research'),externalAuthorized:false};
 }
}
