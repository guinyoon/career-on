import {runV1ParallelManagementCycle} from './v1-parallel-cycle.mjs';
import {prepareAcademyQueue} from './v1-academy-queue.mjs';
import {openV1StagingStore} from './v1-staging.mjs';
import {People} from './people.mjs';
import {FIRST_ROLES} from './v1-candidate-enrollment.mjs';
import {runTrendMonitor} from './v1-trend-monitor.mjs';
import {runOpportunityRadar} from './v1-opportunity-radar.mjs';
import {promoteV1AutonomousCandidates} from './v1-autonomous-work.mjs';
import {SpecialInstructions} from './special-instructions.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const tokenOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
export function createV1OperationSession(root,{workspace,managementToken,workerTokens=[],candidateRoster=null,workToken=null,trendFetcher=fetch,clock=Date.now}){
 check(tokenOk(managementToken)&&Array.isArray(workerTokens)&&workerTokens.length<=8&&workerTokens.every(tokenOk)&&new Set([managementToken,...workerTokens,...(workToken?[workToken]:[])]).size===workerTokens.length+1+(workToken?1:0),'invalid operation credentials');
 const s=openV1StagingStore(root);
 try{
  const auth=(token,scope)=>{const p=s.authenticate(token);check(p.workspace===workspace&&p.scopes===JSON.stringify([scope]),'operation scope mismatch');return p;};
  check(auth(managementToken,'management:operate').id==='v1-local-management','management identity mismatch');
  for(const t of workerTokens)auth(t,'runtime:worker');
  if(workToken!==null){const p=s.authenticate(workToken);check(p.workspace===workspace&&p.scopes==='["work:read","work:write"]'&&p.id.startsWith('v1-founder-command-'),'founder work principal mismatch');}
  if(candidateRoster!==null){
   check(candidateRoster.workspace===workspace&&Array.isArray(candidateRoster.candidates)&&candidateRoster.candidates.length===FIRST_ROLES.length,'invalid candidate roster');
   const seen=new Set();
   for(const c of candidateRoster.candidates){
    const p=auth(c.token,'runtime:worker');
    const e=s.db.prepare('SELECT id,role_slot,principal_id FROM employee WHERE workspace=? AND id=?').get(workspace,c.employeeId);
    check(FIRST_ROLES.includes(c.roleSlot)&&!seen.has(c.roleSlot)&&p.id==='v1-candidate-'+c.roleSlot.toLowerCase()&&p.id===c.principalId&&e?.role_slot===c.roleSlot&&e.principal_id===p.id,'candidate mismatch');
    seen.add(c.roleSlot);
   }
  }
 }finally{s.close();}
 return {configuredWorkers:workerTokens.length,configuredCandidates:candidateRoster?.candidates.length??0,
  run:async({signal,progress=()=>{}}={})=>{
   const report=(stage,label,detail='')=>{signal?.throwIfAborted();progress({stage,label,detail,at:clock()});signal?.throwIfAborted();};
   report('staff','직원 연결 상태 확인','등록된 직원과 실제 작업 권한을 확인합니다.');
   const store=openV1StagingStore(root),active=[];
   try{
    const people=new People(store,{clock});
    for(const token of new Set([...workerTokens,...(candidateRoster?.candidates??[]).map(c=>c.token)])){
     try{const p=store.authenticate(token);if(p.workspace===workspace&&p.scopes==='["runtime:worker"]'){people.worker(p);active.push(token);}}catch{}
    }
   }finally{store.close();}
   let instructions={ordersChecked:0,dependenciesReleased:0,executionAuthorized:false};
   if(workToken!==null&&!signal?.aborted){
    report('instruction_dependencies','특별 지시 선행 업무 점검','독립 검수를 통과한 선행 업무만 확인합니다.');
    const scoped=openV1StagingStore(root);try{instructions=new SpecialInstructions(scoped,{clock}).reconcileReady(scoped.authenticate(workToken));}finally{scoped.close();}
   }
   report('management','업무 우선순위 점검','직원 '+active.length+'명의 연결 상태를 확인했습니다.');
   const offset=Math.floor(clock()/300000)%Math.max(1,active.length);
   const selected=[...active.slice(offset),...active.slice(0,offset)].slice(0,8);
   const result=await runV1ParallelManagementCycle(root,{workspace,token:managementToken,workerTokens:selected,clock,signal});
   report('management_complete','기존 업무 점검 완료','새로 배정된 작업 '+(result.queued??0)+'건 · 미해결 문제 '+(result.openIssues??0)+'건');
   let trend={status:'cancelled',items:[]},opportunity={status:'not_run',created:0,candidates:[]},autonomous={status:'disabled_no_founder_work_principal',projectsCreated:0,tasksCreated:0,dependenciesReleased:0};
   if(!signal?.aborted){
    report('trend_collection','공개 트렌드 자료 수집 중','Google Trends 공개 RSS를 조회합니다. 수집 신호는 시장 수요 검증이 아닙니다.');
    trend=await runTrendMonitor(root,{clock,signal,fetcher:trendFetcher});
    report('trend_complete','트렌드 자료 수집 완료','관측 후보 '+(trend.items?.length??0)+'건 · 상태 '+trend.status);
    if(!signal?.aborted){
     report('opportunity_review','새로운 사업 기회 후보 확인 중','중복·관련성·근거 조건을 확인합니다.');
     try{opportunity=runOpportunityRadar(root,{clock});}catch{opportunity={status:'candidate_generation_blocked',created:0,candidates:[]};}
     report('opportunity_complete','사업 기회 후보 검토 완료','신규 후보 '+(opportunity.created??0)+'건');
    }
   }
   if(workToken!==null&&!signal?.aborted){
    report('autonomous_intake','자율 조사 업무 등록 가능 여부 확인','창립자 우선 업무와 자율 업무 한도를 확인합니다.');
    const workStore=openV1StagingStore(root);
    try{const principal=workStore.authenticate(workToken);autonomous=promoteV1AutonomousCandidates(workStore,principal,root,{workspace,clock});}
    finally{workStore.close();}
    report('autonomous_complete','자율 업무 검토 완료','새 프로젝트 '+(autonomous.projectsCreated??0)+'개 · 업무 '+(autonomous.tasksCreated??0)+'건 · 선행 업무 해제 '+(autonomous.dependenciesReleased??0)+'건 · 상태 '+autonomous.status);
   }else if(signal?.aborted)autonomous={status:'cancelled',projectsCreated:0,tasksCreated:0,dependenciesReleased:0};
   report('employee_training','직원 교육 대기열 확인','후보 직원의 교육 요청과 검수 가능 여부를 확인합니다.');
   const education=candidateRoster===null||signal?.aborted?null:prepareAcademyQueue(root,{workspace,roster:candidateRoster});
   report('cycle_ready','운영 점검 결과 정리 완료','점검 결과와 미해결 항목을 저장했습니다.');
   return {...result,instructions,education:education===null?null:{ready:education.jobs.length,created:education.created,skipped:education.skipped},
    autonomous:{...autonomous,trendStatus:trend.status,trendCandidates:trend.items?.length??0,opportunityStatus:opportunity.status,opportunitiesCreated:opportunity.created??0},
    modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false};
  }};
}
