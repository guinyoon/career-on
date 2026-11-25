import { readFileSync } from 'node:fs';

const baseline=JSON.parse(readFileSync(new URL('./role-slots.json',import.meta.url),'utf8'));
export const ROLE_CAPACITY=Object.freeze({A:2,B:8,C:15,D:14,E:14,F:17,G:20,H:18,I:6,J:8,K:12,L:8,M:8,N:13});
const slots=new Map();
for(const row of baseline.slots){
 if(!/^[A-N]-R\d{3}$/.test(row.id)||slots.has(row.id)||!row.alias||!row.role||!row.exercise||!/^L[0-9]$/.test(row.targetRank))throw new Error('invalid role baseline');
 slots.set(row.id,Object.freeze({...row,department:row.id[0]}));
}
for(const [dep,n] of Object.entries(ROLE_CAPACITY))for(let i=1;i<=n;i++)if(!slots.has(dep+'-R'+String(i).padStart(3,'0')))throw new Error('missing role slot');
if(slots.size!==163)throw new Error('unexpected role count');
export function roleSlot(id){return slots.get(id)??null;}
export class Staff {
 constructor(store){this.store=store;}
 list(p){
  p=this.store.require(p,'work:read');
  const active=new Map(this.store.db.prepare("SELECT e.role_slot,e.id FROM employee e JOIN principal pr ON pr.id=e.principal_id AND pr.workspace=e.workspace WHERE e.workspace=? AND e.state='active' AND pr.active=1").all(p.workspace).map(e=>[e.role_slot,e.id]));
  return {source:baseline.source,blob:baseline.blob,slots:[...slots.values()].map(s=>({...s,employeeId:active.get(s.id)??null,qualification:active.has(s.id)?'recorded_pass':'not_assessed',actualRank:null,toolScopes:[],availability:active.has(s.id)?'active':'inactive'}))};
 }
 assignmentCandidates(p){
  p=this.store.require(p,'work:read');
  return this.store.db.prepare("SELECT id,project_id,version,data FROM task WHERE workspace=? AND status NOT IN ('completed','cancelled') ORDER BY id").all(p.workspace).map(t=>{
   const v=JSON.parse(t.data),slot=roleSlot(v.roleSlot);
   const granted=this.store.db.prepare("SELECT e.id FROM task_grant g JOIN employee e ON e.workspace=g.workspace AND e.id=g.employee_id JOIN principal pr ON pr.id=e.principal_id AND pr.workspace=e.workspace JOIN project pj ON pj.workspace=g.workspace AND pj.id=? WHERE g.workspace=? AND g.task_id=? AND g.task_version=? AND pj.version=g.project_version AND g.revoked_at IS NULL AND g.expires_at>? AND e.state='active' AND pr.active=1 AND e.role_slot=? ORDER BY g.expires_at DESC LIMIT 1").get(t.project_id,p.workspace,t.id,t.version,Date.now(),slot?.id??'');
   return {taskId:t.id,projectId:t.project_id,taskVersion:t.version,roleSlot:slot?.id??null,alias:slot?.alias??null,employeeId:granted?.id??null,status:granted?'authorized':'unassigned',reason:granted?'active time-limited task grant':slot?'qualification and project authorization required':'no role slot selected'};
  });
 }
}
