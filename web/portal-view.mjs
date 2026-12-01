const value=(v,fallback='-')=>v===null||v===undefined||v===''?fallback:String(v);
const date=v=>Number.isFinite(v)?new Date(v).toLocaleString('ko-KR'):'기록 없음';
const element=(doc,tag,text=null,className='')=>{const node=doc.createElement(tag);if(className)node.className=className;if(text!==null)node.textContent=String(text);return node;};
function card(doc,title,content){const node=element(doc,'article',null,'mini-stat');node.append(element(doc,'span',title),element(doc,'strong',content));return node;}
function section(doc,parent,title){const node=element(doc,'section',null,'runtime-section');node.append(element(doc,'h3',title));parent.append(node);return node;}
function table(doc,headers,rows){
 const t=element(doc,'table',null,'runtime-table'),head=element(doc,'thead'),hr=element(doc,'tr');
 for(const h of headers)hr.append(element(doc,'th',h));head.append(hr);t.append(head);
 const body=element(doc,'tbody');
 if(!rows.length){const tr=element(doc,'tr'),td=element(doc,'td','표시할 항목이 없습니다.');td.colSpan=headers.length;tr.append(td);body.append(tr);}
 for(const row of rows){const tr=element(doc,'tr');for(const cell of row)tr.append(element(doc,'td',cell));body.append(tr);}
 t.append(body);return t;
}
const reasonLabels={
 relay_filesystem_isolation_unverified:'파일 접근 격리 검증 필요',
 billing_boundary_unverified:'추가 결제 차단 검증 필요',
 external_execution_unverified:'외부 실행 권한 검증 필요',
 identity_boundary_unverified:'계정·권한 경계 검증 필요'
};
const actionLabels={
 independent_education_review:'독립 교육 평가 대기',
 independent_activation:'독립 승인 대기',
 check_current_task_grants:'업무별 권한 확인 필요',
 await_released_training_transport:'교육 자료 전달 대기',
 remediation_review:'보완 교육 검수 대기'
};
export function renderRuntime(doc,container,r){
 container.replaceChildren();
 if(!r||typeof r!=='object'){container.append(element(doc,'p','운영 정보를 불러오지 못했습니다.'));return;}
 const cards=element(doc,'div',null,'mini-stats');
 const active=(r.departments??[]).reduce((n,d)=>n+(d.recordedActiveEligible??0),0);
 const registered=(r.departments??[]).reduce((n,d)=>n+(d.registered??0),0);
 cards.append(
  card(doc,'출시 준비 상태',r.security?.noGo?'출시 전 검증 중':'상태 확인 필요'),
  card(doc,'확인할 보안 항목',r.security?.unresolved?.length??0),
  card(doc,'미해결 운영 문제',r.operations?.openIssues??0),
  card(doc,'실제 작업 실행',(r.operations?.running??0)+'건'),
  card(doc,'등록된 직원 후보',registered+'명'),
  card(doc,'실제 가동 직원',active+'명'),
  card(doc,'추가 지출 승인',(r.additionalSpendAuthorizedKrw??0).toLocaleString('ko-KR')+'원')
 );
 container.append(cards);
 const safety=section(doc,container,'운영 안전 상태');
 safety.append(table(doc,['확인 항목','현재 상태'],[
  ['독립 보안 검수',r.security?.independentReviewRequired?'검수 필요':'별도 확인 필요'],
  ['미해결 보안 항목',(r.security?.unresolved??[]).map(x=>reasonLabels[x]??x).join(' · ')||'없음'],
  ['최근 운영 점검',date(r.operations?.lastCycleAt)],
  ['최근 점검 기록',r.operations?.recentCycleObserved?'최근 기록 확인':'최근 기록 없음'],
  ['AI 모델 호출',r.modelCalled===false?'실행하지 않음':'별도 확인 필요'],
  ['외부 제출',r.externalAuthorized===false?'승인 전 · 차단':'별도 확인 필요'],
  ['실제 운영 배포',r.productionAuthorized===false?'승인 전 · 차단':'별도 확인 필요']
 ]));
 const staffing=section(doc,container,'AI 직원 자격과 교육');
 staffing.append(table(doc,['직무','현재 상태','교육 통과','다음 단계','실제 업무 권한'],(r.staff??[]).map(x=>[
  value(x.roleSlot),value(x.state==='candidate'?'후보':x.state),value(x.validatedPassedStages)+' / 7',
  value(actionLabels[x.action]??x.action),x.executionAuthorized?'확인됨':'부여되지 않음'
 ])));
 const vacancies=r.staffing?.missingRoles??[];
 staffing.append(table(doc,['필요 직무','부서','대기 업무','관련 프로젝트'],vacancies.map(x=>[
  value(x.roleSlot)+' · '+value(x.role),value(x.department),value(x.taskCount),value(x.projectIds?.join(', '))
 ])));
 const cap=r.staffing?.reviewCapacity??{};
 staffing.append(table(doc,['독립 검수 역량','현재 수'],[
  ['검수 대기 교육 요청',value(cap.pendingEducationAttempts)],
  ['활성 평가자 계정',value(cap.activeAssessorIdentities)],
  ['평가자 미확보 교육 요청',value(cap.attemptsWithoutEligibleAssessor)],
  ['업무 권한 승인자',value(cap.activeGrantApproverIdentities)],
  ['산출물 검수자',value(cap.activeArtifactReviewerIdentities)],
  ['최종 승인자',value(cap.activeFinalApproverIdentities)]
 ]));
 const delivery=section(doc,container,'접수된 공모전 확인');
 delivery.append(element(doc,'p','등록 프로젝트 '+(r.delivery?.projectCount??0)+'개 · 참가 자격·마감·공식 공고 확인 전에는 제출하지 않습니다.'));
 const items=r.delivery?.intakeReview??[];
 delivery.append(table(doc,['프로젝트','잠정 마감','남은 기간','검토 상태','제출'],items.map(x=>[
  value(x.id)+' · '+value(x.candidateTitle),value(x.candidateDeadlineKst??x.candidateDeadlineDay),value(x.daysUntilCandidateDay),
  value(x.reviewStatus),x.submissionAuthorized?'별도 승인됨':'제출하지 않음'
 ])));
 for(const item of items){
  const details=element(doc,'details',null,'intake-detail'),summary=element(doc,'summary',value(item.id)+' · 확인할 내용'),body=element(doc,'div');
  body.append(element(doc,'p','미확인 항목: '+((item.missing??[]).join(', ')||'없음')));
  body.append(element(doc,'p','공식 출처: '+((item.officialUrls??[]).join(' · ')||'아직 연결되지 않음')));
  body.append(element(doc,'p','참가 자격 '+(item.eligibilityVerified?'확인':'미확인')+' · 마감 '+(item.deadlineApproved?'확인':'미확인')));
  details.append(summary,body);delivery.append(details);
 }
 const business=section(doc,container,'시장·사업 검증');
 business.append(table(doc,['확인 항목','기록'],[
  ['사업 조사 단계',value(r.business?.state)],
  ['수집한 시장 신호',value(r.business?.recordedSignals)],
  ['정리한 사업 가설',value(r.business?.recordedHypotheses)],
  ['실행 검토 프로젝트',value(r.business?.recordedIntakes)],
  ['실제 시장 수요 검증',r.business?.marketValidated?'검증 완료':'아직 검증되지 않음']
 ]));
 const raw=element(doc,'details',null,'runtime-raw'),summary=element(doc,'summary','개발자용 원본 진단 데이터 보기'),pre=element(doc,'pre',JSON.stringify(r,null,2));
 raw.append(summary,pre);container.append(raw);
}
