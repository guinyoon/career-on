import {bodyDigest} from './api-v1/idempotency.mjs';
import {validateContract} from './contract-validate.mjs';
import {buildProjectProvisionRequest} from './planning-provision.mjs';

export function developmentCurriculum(features) {
  const stage=(id,title,items)=>({id,title,checklist:items.map(([id,text])=>({id,text}))});
  return [stage('CUR-prepare','규정과 설계 확인',[
    ['CHK-rules','공식 공고의 오픈소스·기존 코드 금지와 출처 표기 조건을 확인한다.'],
    ['CHK-license','선정 부품의 실제 LICENSE·NOTICE·저작권 고지를 확인하고 사용 범위를 기록한다.']]),
  ...features.map(feature=>stage('CUR-feature-'+feature.id,feature.title+' 구현',[
    ['CHK-feature-'+feature.id+'-design',feature.title+'의 입력·출력과 검증 기준을 정한다.'],
    ['CHK-feature-'+feature.id+'-build',feature.title+'을 승인 범위 안에서 구현하고 사용한 부품 출처를 기록한다.'],
    ['CHK-feature-'+feature.id+'-test',feature.title+'의 정상·실패·권한 시나리오를 검증한다.']])),
  stage('CUR-verify','통합 검증',[
    ['CHK-integration','전체 사용자 흐름과 중복·장애·재시작·개인정보 경계를 검증한다.']]),
  stage('CUR-delivery','제출 준비',[
    ['CHK-attribution','부품 출처·라이선스·저작권/NOTICE와 공고의 제출 조건을 대조한다.'],
    ['CHK-package','검증 근거와 산출물을 정리하고 별도 승인 전에는 외부 제출하지 않는다.']])];
}

// Called only by the trusted preparation binding, never accepted as task HTTP input.
export function approvedPlanningTaskData(approval) {
  const kit=approval?.planningKit;
  if(!validateContract('planning-kit',kit)||kit.policy!=='D26'
      ||typeof approval.digest!=='string'||!/^sha256:[a-f0-9]{64}$/u.test(approval.digest)
      ||!approval.decisionId||!approval.approvedAt)throw Error('approved planning snapshot required');
  const snapshot=JSON.parse(JSON.stringify(kit));
  const result={developmentCurriculum:snapshot.curriculum,
    curriculumProgress:snapshot.curriculum.flatMap(stage=>stage.checklist.map(check=>({stageId:stage.id,checkId:check.id,status:'open'}))),
    planningApproval:{policy:'D26',decisionId:approval.decisionId,proposalId:approval.proposalId,
      proposalVersion:approval.version,proposalDigest:approval.digest,approvedAt:approval.approvedAt,
      projectName:snapshot.projectName,components:snapshot.components,
      curriculumDigest:bodyDigest(snapshot.curriculum)}};
  buildProjectProvisionRequest({workspace:'validation',task:{id:'TASK-validation',...result}});
  if(new Set(snapshot.features.map(feature=>feature.id)).size!==snapshot.features.length
      ||snapshot.components.some(component=>!snapshot.features.some(feature=>feature.id===component.featureId)))throw Error('invalid planning feature binding');
  return result;
}
