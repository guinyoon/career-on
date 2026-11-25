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
  this.store.require(p,'work:read');
  return {source:baseline.source,blob:baseline.blob,slots:[...slots.values()].map(s=>({...s,employeeId:null,qualification:'not_assessed',actualRank:null,toolScopes:[],availability:'inactive'}))};
 }
 assignmentCandidates(p){
  p=this.store.require(p,'work:read');
  return this.store.db.prepare("SELECT id,project_id,version,data FROM task WHERE workspace=? AND status NOT IN ('completed','cancelled') ORDER BY id").all(p.workspace).map(t=>{
   const v=JSON.parse(t.data),slot=roleSlot(v.roleSlot);
   return {taskId:t.id,projectId:t.project_id,taskVersion:t.version,roleSlot:slot?.id??null,alias:slot?.alias??null,status:'unassigned',reason:slot?'qualification and project authorization required':'no role slot selected'};
  });
 }
}
