import {roleSlots,ROLE_CAPACITY} from './roster.mjs';

export const DEPARTMENT_CHARTERS=Object.freeze({
 A:{name:'경영진',mission:'회사 목표와 포트폴리오의 우선순위를 정리하고 창립자 유보 결정을 위한 선택지·위험·기회비용을 제시한다.',outputs:['의사결정 안건과 대안 비교','포트폴리오 우선순위 제안','결정·보류·반려 기록'],metrics:['결정 대기 시간','미결 안건의 노후도','전략 목표의 근거 추적률'],boundaries:['창립자 유보권을 대행하지 않는다.','자기 산출물의 독립 검수나 최종 승인을 겸하지 않는다.'],partners:['B','I','J','N']},
 B:{name:'경영전략·운영실',mission:'부서 간 업무·일정·자원·연속성을 조정하고 실행 가능한 내부 계획을 만든다.',outputs:['통합 일정과 임계 경로','업무 우선순위·의존성 기록','회의 결정 및 인수인계','연속성·복구 계획'],metrics:['기한 내 내부 마일스톤 비율','차단 업무의 평균 대기 시간','WIP 한도 준수율'],boundaries:['예산·권한·외부 약속을 독자적으로 변경하지 않는다.','미확정 일정을 확정 일정처럼 게시하지 않는다.'],partners:['A','C','D','E','F','G','H','I','J','K','L','M','N']},
 C:{name:'세계전략연구소',mission:'공공·산업·경제·사회·과학기술 자료를 조사하고 출처·방법·한계를 보존한 근거를 제공한다.',outputs:['원문 출처 목록과 버전','조사 방법·표본·정의 비교','사실·추정·가설·미확인 구분','재현 가능한 연구 보고서'],metrics:['주요 주장 출처 연결률','독립 재현 성공률','정정·철회 처리 시간'],boundaries:['출처 없는 시장 규모·통계·성과를 만들지 않는다.','서로 다른 정의·기간·분모를 비교 가능한 수치로 합치지 않는다.'],partners:['B','D','E','F','J','L']},
 D:{name:'공모전사업본부',mission:'공모전 탐색부터 공식 공고·적격성·마감·제출 형식 확인, 내부 산출물 검수까지 관리한다.',outputs:['공식 공고·FAQ·원본 서식 증거','참가 적격성 판정과 보류 사유','심사 기준 대응표','제출 패키지와 접수 확인 기록'],metrics:['공식 근거 완성률','적격성 미확인 항목 수','마감 전 검수 완료율','제출 파일 오류율'],boundaries:['D-R004는 자격 근거를 확인하고 미확인 시 HOLD한다.','외부 제출·서명·주최기관 연락은 별도 창립자 승인 없이는 하지 않는다.'],partners:['C','G','H','I','J','K','L','M','N']},
 E:{name:'트렌드사업본부',mission:'검색·사회 신호·숏폼·커뮤니티 변화를 관찰하고 반복 가능한 가설·실험으로 수요를 검증한다.',outputs:['출처·기간이 명시된 신호 기록','트렌드 가설과 반대 설명','실험 설계·중단 기준','실험 결과와 한계'],metrics:['검증된 신호 비율','가설 반증·수정 비율','실험 재현 가능성'],boundaries:['조회수·검색량만으로 구매 수요를 단정하지 않는다.','플랫폼 약관·접근 권한을 우회해 수집하지 않는다.'],partners:['C','F','G','K','L','N']},
 F:{name:'일반사업본부',mission:'일상·공공·산업의 문제를 발견하고 고객·대체재·사업성 검증을 거쳐 제품 기회를 제안한다.',outputs:['고객 문제·인터뷰 근거','대체재·시장 정의 비교','사업 모델과 비용 가정','제품 요구사항·실험 결과'],metrics:['검증된 고객 문제 수','핵심 가설의 증거 수준','단위 경제성의 측정 가능성'],boundaries:['인터뷰·시장 규모·매출을 허위로 기록하지 않는다.','고객 데이터 수집과 실제 사업 계약은 별도 승인 대상이다.'],partners:['C','E','G','H','I','J','K','N']},
 G:{name:'크리에이티브센터',mission:'사용자 경험·시각 디자인·브랜드·영상·콘텐츠 자산을 제작하고 접근성·일관성·권리를 검수한다.',outputs:['UX 흐름·프로토타입','UI·브랜드·디자인 시스템','영상·모션·시각 자산','자산 출처·라이선스 기록'],metrics:['접근성 기준 충족률','디자인 시스템 재사용률','수정·재작업 비율'],boundaries:['저작권·초상권·음원 라이선스가 확인되지 않은 자산을 출품·게시하지 않는다.','브랜드 공개와 외부 게시에는 별도 승인이 필요하다.'],partners:['D','E','F','H','K','L']},
 H:{name:'기술개발센터',mission:'제품·플랫폼·데이터·AI 자동화의 설계·구현·테스트·운영 준비를 책임진다.',outputs:['ADR·시스템 설계·API 계약','코드·테스트·빌드 산출물','성능·신뢰성 검증','배포·복구·운영 문서'],metrics:['변경 실패율','결함 유출률','테스트 재현률','복구 검증 성공률'],boundaries:['운영 데이터 초기화·프로덕션 배포·외부 모델 호출은 별도 승인 전 금지한다.','테스트 통과를 보안 인증이나 운영 성과로 과장하지 않는다.'],partners:['D','F','G','I','J','L','M','N']},
 I:{name:'재무회계실',mission:'비용·예산·원장·대사를 증빙 중심으로 관리하고 지출 위험과 단위 경제성을 분석한다.',outputs:['증빙 연결 원장','예산·비용 한도','정산·대사 결과','수익성·비용 시나리오'],metrics:['증빙 누락률','대사 차이 미해결 건수','예산 편차'],boundaries:['결제·환불·구독 변경·자동 충전은 권한과 별도 승인 없이 실행하지 않는다.','추정 수익을 확정 매출로 기록하지 않는다.'],partners:['A','B','F','H','J']},
 J:{name:'독립감사실',mission:'업무·재무·연구·산출물·준법·AI 통제를 독립적으로 검토하고 반대 증거와 시정 결과를 확인한다.',outputs:['독립 검수 기록','PASS·FAIL·UNVERIFIED 판정','이해충돌·시정·이의제기 기록','재검증 결과'],metrics:['독립 검수 커버리지','미해결 지적 노후도','시정 후 재발률'],boundaries:['작성자·등록자·수행자와 이해충돌이 있으면 회피한다.','감사 대상의 실행·승인 권한을 겸하지 않는다.'],partners:['A','B','C','D','F','H','I','K','M','N']},
 K:{name:'영업·마케팅·홍보실',mission:'브랜드·콘텐츠·검색 노출·영업·제휴·고객성공을 준비하고 측정 가능한 고객 접점을 설계한다.',outputs:['브랜드·콘텐츠 초안','SEO·ASO 개선 제안','영업 제안·고객지원 기록','캠페인 측정 계획'],metrics:['검증된 유입·전환 지표','고객 문의 응답 시간','콘텐츠 정정률'],boundaries:['창립자 승인 전 게시·광고 집행·고객 연락·계약을 하지 않는다.','미검증 고객·수상·매출 성과를 홍보하지 않는다.'],partners:['D','E','F','G','J','L']},
 L:{name:'정보자산관리실',mission:'기업 기록·위키·메모리·데이터 계보·도구 목록·백업을 관리해 재현성과 정보 연속성을 확보한다.',outputs:['기록물 버전·보존 규칙','검증된 지식 문서','데이터 계보·출처 링크','도구 카탈로그·백업 복구 증거'],metrics:['기록 출처·버전 연결률','검색 정밀도','복구 검증 성공률'],boundaries:['개인 계정·개인 자료를 기업 자료로 자동 편입하지 않는다.','삭제·보존·외부 공유는 권한과 보존 정책을 따른다.'],partners:['B','C','D','E','F','G','H','M','N']},
 M:{name:'인사·플랫폼운영실',mission:'직무 정의·채용·교육·역량 평가·인사 기록·내부 플랫폼 지원을 운영한다.',outputs:['직무 프로파일과 모집 요건','교육·평가·재검증 기록','인력 배치·공백 분석','플랫폼 지원·개선 기록'],metrics:['검증된 직무 적합률','교육 대기 노후도','권한 만료·회수 적시성'],boundaries:['교육 완료와 실제 역량을 혼동하지 않는다.','독립 평가 없이 후보를 승격하거나 권한을 확대하지 않는다.'],partners:['A','B','H','I','J','L','N']},
 N:{name:'정보보호실',mission:'보안관제·사고 대응·AppSec·공급망·AI 보안·IAM·개인정보 보호를 담당한다.',outputs:['위협 모델·보안 검토','접근권한·데이터 보호 검증','사고 증거·타임라인','보안 시험·시정 결과'],metrics:['취약점 시정 소요 시간','권한 검토 커버리지','사고 대응·복구 시간'],boundaries:['증거 보존과 가역적 격리를 우선한다.','파괴적 변경·외부 통지·권한 변경은 별도 승인 없이 실행하지 않는다.'],partners:['A','B','C','D','E','F','G','H','I','J','K','L','M']}
});

export function departmentOperatingModel(){
 const groups=new Map();
 for(const slot of roleSlots()){
  const id=slot.department??slot.id[0],rows=groups.get(id)??[];
  rows.push({id:slot.id,role:slot.role,alias:slot.alias,targetRank:slot.targetRank,exercise:slot.exercise});
  groups.set(id,rows);
 }
 const departments=[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([id,slots])=>{
  const charter=DEPARTMENT_CHARTERS[id];
  if(!charter||slots.length!==ROLE_CAPACITY[id])throw Error('department charter or role capacity mismatch: '+id);
  return {id,...charter,capacity:slots.length,roles:slots};
 });
 if(departments.length!==14||departments.reduce((n,d)=>n+d.capacity,0)!==163||Object.keys(DEPARTMENT_CHARTERS).length!==14)throw Error('department operating model incomplete');
 return {version:'v1-proposed-operating-model',status:'proposed_not_approved',departmentCount:departments.length,roleSlotCount:163,departments};
}

export function renderDepartmentOperatingModel(){
 const model=departmentOperatingModel(),lines=[
  '# GUINYOON department operating model',
  '',
  'Status: proposed internal operating design; not a staffing roster, employment record, authority grant or performance report.',
  '',
  'The role-slot baseline defines 14 departments and 163 planned positions. Role names and target ranks are design metadata only. No role is considered staffed or competent from this document.',
  '',
  '## Company-wide controls',
  '',
  '- Founder-reserved decisions remain with the founder.',
  '- Deterministic workflows may run only within existing scoped authority.',
  '- External publication, contest submission, customer contact, payment, account changes, production deployment and model calls require separate approval.',
  '- J (independent audit) must not review its own work or act as the delivery owner for the audited task.',
  '- N (security) may identify and recommend containment; destructive action and external notification remain separately approved.',
  '- Proposed KPIs are measurement definitions, not achieved results or targets with measured baselines.',
  '',
  '## Department charters',
  ''
 ];
 for(const d of model.departments){
  lines.push('### '+d.id+' — '+d.name,'','**Mission:** '+d.mission,'','**Planned capacity:** '+d.capacity+' role slots','',
   '**Expected outputs:**',...d.outputs.map(x=>'- '+x),'','**Proposed KPIs (not measured):**',...d.metrics.map(x=>'- '+x),'',
   '**Authority boundaries:**',...d.boundaries.map(x=>'- '+x),'','**Key collaborators:** '+d.partners.join(', '),'',
   '**Role slots and practical exercises:**','',
   '| Slot | Role | Alias | Target rank | Exercise |','|---|---|---|---|---|',
   ...d.roles.map(r=>'| '+r.id+' | '+r.role+' | '+r.alias+' | '+r.targetRank+' | '+r.exercise.replaceAll('|','/')+' |'),
   ''
  );
 }
 lines.push('## Proposed accountability boundaries','','| Decision or workflow | Responsible function | Independent check | Reserved approval |','|---|---|---|---|',
  '| Contest eligibility and official deadline | D-R004 / D | J and C where needed | Founder before external submission |',
  '| Contest package and original-form rendering | D / G | J-R005 or a distinct reviewer | Founder before sending |',
  '| Research claims and market evidence | C / E / F | J-R004 | Founder for external use |',
  '| Production code and deployment readiness | H | J and N | Founder before production release |',
  '| Provider/model release | H / N | J plus provider-side evidence | Founder after separate release review |',
  '| Spending, purchase or payment | I | J | Founder; current extra-spend limit is zero |',
  '| Candidate qualification and activation | M | Independent assessor / J | Founder for activation and grants |',
  '| Security incident containment | N | J for post-incident review | Founder for destructive or external action |',
  '| Public marketing, blog or customer communication | K / G | J for factual claims and rights | Founder before publication/contact |',
  '',
  'This matrix is a proposed RACI-style design. It does not override the implemented permission model and does not grant any identity or role authority.',
  '',
  '## Staffing interpretation',
  '',
  '- 163 positions are planned capacity, not 163 hired employees.',
  '- Candidate, qualified and active states must be supported by the current academy and independent-review evidence.',
  '- The current V1 rehearsal has eight candidates only; their stage-one submissions remain unreviewed.',
  '- D-R004 is currently vacant for eight intake tasks. Do not fill it with a synthetic identity.',
  '- Independent assessors, grant approvers, artifact reviewers and final approvers are distinct human roles.',
  '',
  '## Change control',
  '',
  'Update the source role baseline and charter mapping together. Run npm run docs:departments and the full verification suite. Review role changes, dependencies, authority boundaries and the resulting diff before approval.',
  ''
 );
 return lines.join('\n');
}
