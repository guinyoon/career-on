import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ROLE_CAPACITY} from './roster.mjs';
const raw=readFileSync(new URL('./department-expertise.json',import.meta.url));
const catalog=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,'')),digest=createHash('sha256').update(JSON.stringify(catalog)).digest('hex');
export const EXPERTISE_VERSION='department-depth-v1';
const keys=Object.keys(ROLE_CAPACITY);
if(Object.keys(catalog).sort().join(',')!==[...keys].sort().join(','))throw Error('incomplete expertise curriculum');
for(const [id,d] of Object.entries(catalog)){
 if(!d.name||!d.goal||d.units.length!==5||new Set(d.units.map(u=>u.id)).size!==5||d.units.some((u,i)=>u.id!==id+'-S'+String(i+1).padStart(2,'0')||!u.title||!u.knowledge||!u.application||!u.criticalFailure)||!d.capstone.scenario||!d.capstone.deliverable||!d.capstone.acceptance||d.consultations.length<3||new Set(d.consultations.map(c=>c.department)).size!==d.consultations.length||d.consultations.some(c=>!Object.hasOwn(catalog,c.department)||c.department===id||!c.purpose||!c.request||!c.expected))throw Error('invalid department curriculum: '+id);
}
const handoff={
 requestFields:['question','taskAndVersion','sourceRefs','constraints','acceptanceCriteria','deadline','unknowns'],
 responseFields:['claimOrDeliverable','sourceRefsAndTimestamps','methodAndVersion','limitations','contradictions','reviewStatus','nextAction'],
 rules:['협업 부서의 의견을 근거와 검토 상태까지 확인하고 활용한다.','자료 접근은 기존 업무별 권한 및 출처 허가로만 가능하다.','선행 업무가 필요한 경우 승인된 의존관계를 사용한다.','의견 충돌은 근거별로 기록하고 독립 검토한다.','다른 직무의 지식을 이해하더라도 그 직무 권한·자격을 자동으로 얻지 않는다.']
};
export function departmentExpertise(id){
 if(typeof id!=='string'||!Object.hasOwn(catalog,id))return null;
 return structuredClone({department:id,version:EXPERTISE_VERSION,digest,...catalog[id],handoff,verifiedCompetence:false,toolAuthority:false});
}
export function expertiseIndex(){
 return {version:EXPERTISE_VERSION,digest,departments:keys.map(id=>({department:id,name:catalog[id].name,unitCount:catalog[id].units.length,consultationCount:catalog[id].consultations.length})),verifiedCompetence:false};
}
export function consultationGuide(from,to){
 const d=departmentExpertise(from),other=departmentExpertise(to);
 if(!d||!other||from===to)return null;
 const route=d.consultations.find(c=>c.department===to);
 return {from,to,version:EXPERTISE_VERSION,digest,purpose:route?.purpose??'업무별 전문 지식 요청',request:route?.request??'구체 질문과 승인된 자료, 제약',expected:route?.expected??'전문 판단과 재현 근거 및 불확실성',recipientGoal:other.goal,handoff:d.handoff,suggestedRoute:!!route,externalAuthorized:false,toolAuthority:false};
}
