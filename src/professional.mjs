import {readFileSync} from 'node:fs';
import {DomainError} from './store.mjs';
import {roleSlot} from './roster.mjs';
import {toolCandidatesForRole} from './tool-catalog.mjs';
import {departmentExpertise,expertiseIndex,consultationGuide} from './department-expertise.mjs';
const catalog=JSON.parse(readFileSync(new URL('./professional-contracts.json',import.meta.url),'utf8'));
const roles=new Map(catalog.roles.map(r=>[r.id,Object.freeze(r)]));
const manuals=new Map(catalog.manuals.map(m=>[m.id,Object.freeze(m)]));
if(roles.size!==163||manuals.size!==42)throw Error('incomplete professional catalog');
for(const r of roles.values()){
 const slot=roleSlot(r.id);if(!slot||r.role!==slot.role||r.exercise!==slot.exercise||r.targetRank!==slot.targetRank||!['trigger','deliverable','knowledge','judgment','collaboration','ownership'].every(k=>typeof r[k]==='string'&&r[k]))throw Error('role contract mismatch');
}
for(const m of manuals.values())if(!roles.get(m.owner)?.ownership.includes(m.id)||!['procedure','stopRule','outputFields','reviewBoundary','acceptanceTest','maintenance'].every(k=>typeof m[k]==='string'&&m[k]))throw Error('manual contract mismatch');
export function roleContract(id){
 const r=roles.get(id);if(!r)return null;
 return {...r,source:catalog.sources.roles,departmentStudy:departmentExpertise(id[0]),toolCandidates:toolCandidatesForRole(id),practiceCandidates:[...manuals.values()].filter(m=>m.id[0]===id[0]).map(m=>({id:m.id,title:m.title,owner:m.owner,version:m.version,owned:m.owner===id})),verifiedCompetence:false,toolAuthority:false};
}
export function practiceContract(id){
 const m=manuals.get(id);return m?{...m,source:catalog.sources.manuals,verifiedPractice:false,toolAuthority:false}:null;
}
export class Professional {
 constructor(store){this.store=store;}
 index(p){
  this.store.require(p,'work:read');
  return {sources:catalog.sources,roles:[...roles.values()].map(r=>({id:r.id,role:r.role,targetRank:r.targetRank})),manuals:[...manuals.values()].map(m=>({id:m.id,title:m.title,owner:m.owner,version:m.version})),verifiedCompetence:false};
 }
 expertise(p,id){this.store.require(p,'work:read');if(id===null)return expertiseIndex();const result=departmentExpertise(id);if(!result)throw new DomainError(404,'department not found');return result;}
 consultation(p,from,to){this.store.require(p,'work:read');const result=consultationGuide(from,to);if(!result)throw new DomainError(404,'consultation route not found');return result;}
 role(p,id){this.store.require(p,'work:read');const r=roleContract(id);if(!r)throw new DomainError(404,'role not found');return r;}
 practice(p,id){this.store.require(p,'work:read');const m=practiceContract(id);if(!m)throw new DomainError(404,'practice not found');return m;}
}
