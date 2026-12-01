import {randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
import {academyGate} from './academy-evidence.mjs';
import {requiresRevalidation} from './revalidation-evidence.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const fields=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail(400,'invalid fields');};
const key=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9_:-]{1,180}$/.test(v))fail(400,'invalid issue key');return v;};
const head=Object.freeze({A:'A-R001',B:'B-R001'});
const target=department=>department==='A'?null:department==='B'?'A':'B';
const DAY=86400000;
function handoff(db,p,issue,now,reason,from=issue.department){
 const to=target(from);
 if(!to)return false;
 return db.prepare('INSERT OR IGNORE INTO department_handoff VALUES(?,?,?,?,?,?,?,?,NULL,NULL)').run(p.workspace,issue.issue_key,issue.first_at,from,to,p.id,reason,now).changes===1;
}
// Called inside the existing management transaction. No authority is granted by a handoff.
export function routeStalledIssues(db,p,now){
 let count=0;
 for(const issue of db.prepare("SELECT * FROM management_issue WHERE workspace=? AND state='open' AND first_at<=?").all(p.workspace,now-DAY))if(handoff(db,p,issue,now,'stalled_24h'))count++;
 for(const i of db.prepare("SELECT i.* FROM management_issue i JOIN department_handoff h ON h.workspace=i.workspace AND h.issue_key=i.issue_key AND h.issue_epoch=i.first_at WHERE i.workspace=? AND i.state='open' AND h.target_department='B' AND h.at<=?").all(p.workspace,now-DAY))if(handoff(db,p,i,now,'stalled_after_operations_handoff','B'))count++;
 return count;
}
export class Coordination{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});}
 eligible(p,e){if(!academyGate(this.db,p.workspace,e.id)||requiresRevalidation(this.db,p.workspace,e.id))fail(409,'employee education or revalidation required');return e;}
 audit(p,action,resource){this.db.prepare('INSERT INTO coordination_audit(workspace,actor,action,resource,at) VALUES(?,?,?,?,?)').run(p.workspace,p.id,action,resource,this.clock());}
 issue(p,id){
  const i=this.db.prepare("SELECT * FROM management_issue WHERE workspace=? AND issue_key=? AND state='open'").get(p.workspace,key(id));
  if(!i)fail(404,'open issue not found');return i;
 }
 grant(p,input){
  p=this.store.require(p,'management:delegate');if(JSON.parse(p.scopes).length!==1)fail(403,'dedicated delegation principal required');fields(input,['issueKey','employeeId','expiresAt','evidence']);
  const now=this.clock(),expires=input.expiresAt,evidence=text(input.evidence,1000,'evidence');
  if(!Number.isSafeInteger(expires)||expires<=now||expires>now+DAY)fail(400,'expiry within 24h required');
  return this.people.tx(()=>{
   const i=this.issue(p,input.issueKey);
   const e=this.db.prepare("SELECT e.* FROM employee e JOIN principal pr ON pr.id=e.principal_id AND pr.workspace=e.workspace WHERE e.workspace=? AND e.id=? AND e.state='active' AND pr.active=1 AND pr.scopes='[\"runtime:worker\"]'").get(p.workspace,key(input.employeeId));
   if(!e)fail(404,'active employee not found');
   this.eligible(p,e);
   if(e.principal_id===p.id||e.role_slot[0]!==i.department)fail(403,'independent same-department assignment required');
   if(this.db.prepare('SELECT 1 FROM issue_delegation WHERE workspace=? AND issue_key=? AND issue_epoch=? AND revoked_at IS NULL AND expires_at>?').get(p.workspace,i.issue_key,i.first_at,now))fail(409,'issue already assigned');
   const id='DEL-'+randomUUID();this.db.prepare('INSERT INTO issue_delegation VALUES(?,?,?,?,?,?,?,NULL,?)').run(p.workspace,id,i.issue_key,i.first_at,e.id,p.id,expires,evidence);
   this.audit(p,'delegated',id);return {id,issueKey:i.issue_key,employeeId:e.id,expiresAt:expires,externalAuthorized:false};
  });
 }
 revoke(p,id){
  p=this.store.require(p,'management:delegate');if(JSON.parse(p.scopes).length!==1)fail(403,'dedicated delegation principal required');
  return this.people.tx(()=>{
   const g=this.db.prepare('SELECT * FROM issue_delegation WHERE workspace=? AND id=?').get(p.workspace,key(id));if(!g)fail(404,'delegation not found');
   if(g.revoked_at===null){this.db.prepare('UPDATE issue_delegation SET revoked_at=? WHERE workspace=? AND id=?').run(this.clock(),p.workspace,id);this.audit(p,'revoked',id);}
   return {id,revoked:true};
  });
 }
 inbox(p){
  const e=this.eligible(p,this.people.worker(p)),now=this.clock(),department=e.role_slot[0];
  const assigned=this.db.prepare("SELECT i.issue_key,i.department,i.kind,i.entity_id,i.first_at,g.id AS grant_id,g.expires_at FROM issue_delegation g JOIN management_issue i ON i.workspace=g.workspace AND i.issue_key=g.issue_key AND i.first_at=g.issue_epoch JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 WHERE g.workspace=? AND g.employee_id=? AND g.revoked_at IS NULL AND g.expires_at>? AND i.state='open' AND i.department=? ORDER BY i.first_at,i.issue_key").all(p.workspace,e.id,now,department);
  const handoffs=head[department]===e.role_slot?this.db.prepare("SELECT h.issue_key,h.issue_epoch,h.origin_department,h.target_department,h.reason,h.at,h.acknowledged_at FROM department_handoff h JOIN management_issue i ON i.workspace=h.workspace AND i.issue_key=h.issue_key AND i.first_at=h.issue_epoch WHERE h.workspace=? AND h.target_department=? AND i.state='open' ORDER BY h.at,h.issue_key").all(p.workspace,department):[];
  return {department,assigned,handoffs,externalAuthorized:false};
 }
 decide(p,input){
  const e=this.eligible(p,this.people.worker(p));fields(input,['grantId','requestKey','action','evidence']);
  const gid=key(input.grantId),request=key(input.requestKey),action=input.action,evidence=text(input.evidence,1000,'evidence');
  if(!['acknowledge','progress','escalate'].includes(action))fail(400,'unsupported internal decision');
  return this.people.tx(()=>{
   const now=this.clock(),g=this.db.prepare('SELECT * FROM issue_delegation WHERE workspace=? AND id=? AND employee_id=?').get(p.workspace,gid,e.id);
   if(!g)fail(404,'delegation not found');
   const i=this.issue(p,g.issue_key);
   if(g.revoked_at!==null||g.expires_at<=now||g.issue_epoch!==i.first_at||i.department!==e.role_slot[0]||!this.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,g.grantor))fail(409,'delegation expired, revoked or stale');
   const old=this.db.prepare('SELECT * FROM issue_decision WHERE workspace=? AND actor=? AND request_key=?').get(p.workspace,p.id,request);
   if(old){if(old.grant_id!==gid||old.action!==action||old.evidence!==evidence)fail(409,'request key conflict');return {id:old.id,replayed:true,externalAuthorized:false};}
   if(action==='escalate'&&!target(i.department))fail(409,'no internal escalation target');
   const id='DEC-'+randomUUID();
   this.db.prepare('INSERT INTO issue_decision VALUES(?,?,?,?,?,?,?,?,?,?)').run(p.workspace,id,i.issue_key,i.first_at,gid,p.id,request,action,evidence,now);
   if(action==='escalate')handoff(this.db,p,i,now,'department_requested');
   this.audit(p,action,id);return {id,issueKey:i.issue_key,action,issueResolved:false,externalAuthorized:false};
  });
 }
 acknowledgeHandoff(p,input){
  const e=this.eligible(p,this.people.worker(p));fields(input,['issueKey','issueEpoch']);
  const department=e.role_slot[0];
  if(head[department]!==e.role_slot)fail(403,'department head required');
  return this.people.tx(()=>{
   const i=this.issue(p,input.issueKey);
   if(i.first_at!==input.issueEpoch)fail(409,'stale issue');
   const h=this.db.prepare('SELECT * FROM department_handoff WHERE workspace=? AND issue_key=? AND issue_epoch=? AND target_department=?').get(p.workspace,i.issue_key,i.first_at,department);
   if(!h)fail(404,'handoff not found');
   if(h.acknowledged_at===null){this.db.prepare('UPDATE department_handoff SET acknowledged_by=?,acknowledged_at=? WHERE workspace=? AND issue_key=? AND issue_epoch=? AND target_department=?').run(p.id,this.clock(),p.workspace,i.issue_key,i.first_at,department);this.audit(p,'handoff_ack',i.issue_key);}
   return {acknowledged:true,issueResolved:false,externalAuthorized:false};
  });
 }
 report(p){
  p=this.store.require(p,'work:read');const now=this.clock(),day=new Date(now+9*3600000).toISOString().slice(0,10),start=Date.parse(day+'T00:00:00+09:00');
  const count=(sql,...args)=>this.db.prepare(sql).get(p.workspace,...args).n;
  const grouped=this.db.prepare("SELECT department,count(*) AS n FROM management_issue WHERE workspace=? AND state='open' GROUP BY department").all(p.workspace);
  return {day,generatedAt:now,openByDepartment:Object.fromEntries('ABCDEFGHIJKLMN'.split('').map(d=>[d,grouped.find(x=>x.department===d)?.n??0])),
   cycles:count('SELECT count(*) AS n FROM management_cycle WHERE workspace=? AND at>=? AND at<=?',start,now),
   internalDecisions:count('SELECT count(*) AS n FROM issue_decision WHERE workspace=? AND at>=? AND at<=?',start,now),
   unacknowledgedHandoffs:count("SELECT count(*) AS n FROM department_handoff h JOIN management_issue i ON i.workspace=h.workspace AND i.issue_key=h.issue_key AND i.first_at=h.issue_epoch WHERE h.workspace=? AND i.state='open' AND h.acknowledged_at IS NULL"),
   companyHealthIndex:null,autonomyRate:null,founderAlertsSentByCoordination:0,externalAuthorized:false};
 }
}
