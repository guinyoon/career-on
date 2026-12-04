import {DomainError} from './store.mjs';
import {validateContract} from './contract-validate.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {developmentCurriculum} from './planning-curriculum.mjs';

export const COMPONENT_QUERIES=Object.freeze({ui:'ui components language:TypeScript',forms:'form validation language:TypeScript',
  authentication:'authentication language:TypeScript',calendar:'calendar language:TypeScript',charts:'charts language:TypeScript',
  storage:'storage language:TypeScript',testing:'testing language:TypeScript'});
export const COMPONENT_LICENSES=Object.freeze(['MIT','Apache-2.0','BSD-2-Clause','BSD-3-Clause','BSD-4-Clause']);
const defaults=[{id:'ui',title:'화면 구성',capability:'ui'},{id:'forms',title:'입력 폼',capability:'forms'},{id:'storage',title:'데이터 저장',capability:'storage'}];
export function planningFeatures(input) {
  const features=input===undefined?structuredClone(defaults):input;
  if(!Array.isArray(features)||features.length<1||features.length>5)throw new DomainError(400,'invalid planning features');
  const ids=new Set();
  for(const feature of features){
    if(!feature||Object.keys(feature).sort().join(',')!=='capability,id,title'
        ||!Object.hasOwn(COMPONENT_QUERIES,feature.capability)||!/^[a-z][a-z0-9-]{0,31}$/u.test(feature.id)
        ||ids.has(feature.id)||typeof feature.title!=='string'||!feature.title.trim()||feature.title.length>120)throw new DomainError(400,'invalid planning feature');
    ids.add(feature.id);
  }
  assertNoPersonalData(features);
  return JSON.parse(JSON.stringify(features));
}

function ruleReview(opportunity) {
  const rules=opportunity.submissionRules??[],notices=[],evidenceRefs=new Set(),known=new Set();let blocked=false,unknown=false;
  for(const rule of rules){
    const official=rule.verification==='verified'&&rule.evidenceRefs.length>0&&opportunity.sourceRefs.some(ref=>ref.kind==='official'&&ref.url===rule.sourceUrl);
    if(!official||rule.disposition==='unknown'){unknown=true;notices.push('확인 필요: '+rule.rule);continue;}
    known.add(rule.rule);rule.evidenceRefs.forEach(ref=>evidenceRefs.add(ref));
    notices.push(`${rule.rule}: ${rule.disposition} — ${rule.quote}`.slice(0,500));
    if(rule.disposition==='prohibited')blocked=true;
  }
  if(!['open_source','existing_code','attribution'].every(rule=>known.has(rule)))unknown=true;
  if(unknown)notices.push('오픈소스·기존 코드·출처 표기 조건에 확인되지 않은 항목이 있다. 도입 전에 공식 원문을 확인한다.');
  return {status:blocked?'blocked':unknown?'needs_review':'allowed',notices:notices.slice(0,30),evidenceRefs:[...evidenceRefs].slice(0,30)};
}

export function buildPlanningKit(opportunity,{features,search,createdAt}) {
  const chosenFeatures=planningFeatures(features),review=ruleReview(opportunity),components=[],warnings=[];
  const now=Date.parse(createdAt);
  const searchStatus=search?.status??'disabled';
  if(searchStatus!=='ready')warnings.push('부품 검색 상태: '+searchStatus+'. 검색/규정 미확인 값을 사용 허용으로 추정하지 않는다.');
  if(features===undefined)warnings.push('기능 목록은 화면·입력·저장 기본 템플릿이다. 실제 구현 범위와 대조한다.');
  if(review.status==='blocked')warnings.push('공식 공고에서 오픈소스 또는 기존 코드 사용을 금지해 부품을 선정하지 않았다.');
  for(const feature of chosenFeatures){
    const candidates=search?.byCapability?.[feature.capability]??[],allowed=[];
    for(const item of candidates){
      if(!item||typeof item.repository!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/u.test(item.repository)
          ||item.sourceUrl!=='https://github.com/'+item.repository||new URL(item.sourceUrl).href!==item.sourceUrl
          ||item.private!==false||item.archived!==false||item.fork!==false||item.disabled!==false)continue;
      if(/(?:A?GPL|LGPL)/iu.test(item.license??'')){warnings.push((feature.title+': '+item.repository+'의 '+item.license+'는 GPL 계열 경고·자동 선정 제외다.').slice(0,500));continue;}
      if(!COMPONENT_LICENSES.includes(item.license)){warnings.push((feature.title+': '+item.repository+'의 라이선스는 허용 목록 미확인으로 제외했다.').slice(0,500));continue;}
      const pushed=Date.parse(item.lastPushedAt),checked=Date.parse(item.checkedAt);
      if(!Number.isSafeInteger(item.stars)||item.stars<10||!Number.isFinite(pushed)||pushed>now||now-pushed>365*86400_000
          ||!Number.isFinite(checked)||checked>now||now-checked>24*3600_000)continue;
      allowed.push(item);
    }
    allowed.sort((a,b)=>b.stars-a.stars||Date.parse(b.lastPushedAt)-Date.parse(a.lastPushedAt)||a.repository.localeCompare(b.repository,'en'));
    if(review.status==='blocked')continue;
    const selected=allowed[0];
    if(!selected){warnings.push(feature.title+': 조건을 충족한 공개 부품을 확인하지 못했다. 직접 구현/추가 검토가 필요하다.');continue;}
    components.push({featureId:feature.id,repository:selected.repository,license:selected.license,
      reason:`${feature.title}: 허용 라이선스 ${selected.license}, 별 ${selected.stars}개(최소10), 최근365일 활동. 검색 메타데이터 기준 후보로 선정했다.`,
      attribution:`${selected.repository} (${selected.sourceUrl}) 사용. 라이선스: ${selected.license}. 실제 LICENSE·저작권 고지·NOTICE${selected.license==='BSD-4-Clause'?'·광고 표기 조건':''}를 확인해 보존한다.`,
      sourceUrl:selected.sourceUrl,checkedAt:selected.checkedAt,stars:selected.stars,lastPushedAt:selected.lastPushedAt,ruleReview:structuredClone(review)});
  }
  warnings.push('저장소 SPDX 메타데이터 선별이며 하위 의존성·실제 LICENSE/NOTICE 확인을 대신하지 않는다. 코드 설치·다운로드는 하지 않았다.');
  const kit={schemaVersion:1,policy:'D26',projectName:opportunity.title.slice(0,200),features:chosenFeatures,components,
    curriculum:developmentCurriculum(chosenFeatures),ruleReview:review,warnings:warnings.slice(0,50),searchStatus};
  if(!validateContract('planning-kit',kit))throw new DomainError(500,'planning kit contract violation');
  assertNoPersonalData(kit);
  return kit;
}
