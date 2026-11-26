import {baseline,roleSlot,roleSlots} from './roster.mjs';
export {ROLE_CAPACITY,roleSlot} from './roster.mjs';
import {academyGate} from './academy.mjs';
import {requiresRevalidation} from './revalidation.mjs';
export class Staff {
 constructor(store){this.store=store;}
 list(p){
  p=this.store.require(p,'work:read');
  const active=new Map(this.store.db.prepare("SELECT e.role_slot,e.id FROM employee e JOIN principal pr ON pr.id=e.principal_id AND pr.workspace=e.workspace WHERE e.workspace=? AND e.state='active' AND pr.active=1").all(p.workspace).map(e=>[e.role_slot,e.id]));
  return {source:baseline.source,blob:baseline.blob,slots:roleSlots().map(s=>({...s,employeeId:active.get(s.id)??null,qualification:active.has(s.id)?academyGate(this.store.db,p.workspace,active.get(s.id))?'recorded_pass':'education_required':'not_assessed',actualRank:null,toolScopes:[],availability:active.has(s.id)?academyGate(this.store.db,p.workspace,active.get(s.id))&&!requiresRevalidation(this.store.db,p.workspace,active.get(s.id))?'active':'blocked':'inactive'}))};
 }
 assignmentCandidates(p){
  p=this.store.require(p,'work:read');
  return this.store.db.prepare("SELECT id,project_id,version,data FROM task WHERE workspace=? AND status NOT IN ('completed','cancelled') ORDER BY id").all(p.workspace).map(t=>{
   const v=JSON.parse(t.data),slot=roleSlot(v.roleSlot);
   const candidate=this.store.db.prepare("SELECT e.id FROM task_grant g JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN principal pr ON pr.id=e.principal_id AND pr.workspace=e.workspace JOIN project pj ON pj.workspace=g.workspace AND pj.id=? WHERE g.workspace=? AND g.task_id=? AND g.task_version=? AND pj.version=g.project_version AND g.revoked_at IS NULL AND g.expires_at>? AND e.state='active' AND pr.active=1 AND e.role_slot=? ORDER BY g.expires_at DESC LIMIT 1").get(t.project_id,p.workspace,t.id,t.version,Date.now(),slot?.id??'');
   const granted=candidate&&academyGate(this.store.db,p.workspace,candidate.id)&&!requiresRevalidation(this.store.db,p.workspace,candidate.id)?candidate:null;
   return {taskId:t.id,projectId:t.project_id,taskVersion:t.version,roleSlot:slot?.id??null,alias:slot?.alias??null,employeeId:granted?.id??null,status:granted?'authorized':'unassigned',reason:granted?'active time-limited task grant':slot?'qualification and project authorization required':'no role slot selected'};
  });
 }
}
