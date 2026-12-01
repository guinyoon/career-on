import {departmentOperatingModel} from './department-operating-model.mjs';

const makeView=(id,title,description,kind,groups,nodes,edges)=>({id,title,description,kind,groups,nodes,edges});
const node=(id,label,group,order,status,description,extra={})=>({id,label,group,order,status,description,...extra});
const edge=(from,to,label='')=>({from,to,label});
const baseViews=[
 makeView('overview','전체 시스템 구조','현재 확인된 구인윤 런타임의 경계와 데이터 흐름. 미출시 모델 연결은 차단 상태로 표시합니다.','observed',[
  {id:'actors',label:'사용자·진입점',order:0},{id:'control',label:'운영 제어',order:1},{id:'domains',label:'업무 도메인',order:2},{id:'evidence',label:'도구·증거',order:3},{id:'storage',label:'저장소·외부',order:4}
 ],[
  node('founder','창립자','actors',0,'observed','창립자 전용 승인·시작·중지 주체. 예약된 외부 실행이나 비용 지출 권한을 자동 위임하지 않습니다.'),
  node('employee','AI 직원·검수자','actors',1,'observed','직원 포털과 역할별 제한 API를 사용합니다. 계정 등록·교육 이수만으로 실제 실행 권한이 생기지 않습니다.'),
  node('founder-portal','창립자 포털','control',0,'observed','별도 loopback 포털. 운영 상태, 업무, 직원, 캘린더, 고급 기술 정보를 제공합니다.',{sourceFiles:['src/manual-company-portal.mjs','web/portal.html','web/portal.js']}),
  node('company-web','회사 웹·스코프 API','control',1,'observed','직원·관리자 업무 화면과 인증된 범위별 API. 창립자 포털과 별도 리스너로 운영됩니다.',{sourceFiles:['src/server.mjs']}),
  node('manual-session','수동 운영 세션','control',2,'observed','창립자가 명시적으로 시작하고 중지하는 운영 세션. heartbeat·절전 감지·시간 제한 안전장치를 갖습니다.',{sourceFiles:['src/manual-company-portal.mjs','src/v1-operation-session.mjs']}),
  node('management','결정론적 관리 루프','domains',0,'observed','실제 AI 모델 실행과 구분되는 관리 점검·정리·업무 라우팅입니다.',{sourceFiles:['src/management.mjs','src/v1-company-cycle.mjs']}),
  node('work-domains','업무 도메인 서비스','domains',1,'observed','People, Academy, Work, Contest, Development, Pipeline, Quality 등 업무 규칙을 담당합니다.',{sourceFiles:['src/people.mjs','src/academy.mjs','src/work.mjs','src/contest-workflow.mjs','src/development-workflow.mjs','src/pipeline.mjs','src/quality.mjs']}),
  node('local-tools','허용된 로컬 도구','evidence',0,'observed','고정된 도구 카탈로그와 범위 제한 실행. 임의 셸·임의 네트워크 접근과 구분됩니다.',{sourceFiles:['src/tool-catalog.mjs','src/local-tools.mjs']}),
  node('evidence-review','산출물·근거·독립 검수','evidence',1,'observed','실행 결과와 증거를 저장하고 독립 검수·승인 단계로 전달합니다.',{sourceFiles:['src/evidence.mjs','src/quality.mjs','src/reconciliation.mjs']}),
  node('sqlite','워크스페이스 SQLite','storage',0,'observed','로컬 스테이징 데이터 저장소. 백업·마이그레이션·워크스페이스 경계를 유지합니다.',{sourceFiles:['src/store.mjs','src/schema-migration.mjs','src/backup.mjs']}),
  node('provider-gate','외부 모델 입장 심사','storage',1,'blocked','Provider readiness·격리·독립 검수·비용 통제가 충족되기 전에는 외부 모델 실행을 허용하지 않습니다.',{sourceFiles:['src/providers.mjs','src/provider-readiness.mjs','src/codex-pilot-readiness.mjs']}),
  node('external-models','GPT·Codex·Claude 등','storage',2,'blocked','실제 무인 호출·응답 수집은 별도 승인 및 검증 전까지 운영 가능 상태로 간주하지 않습니다.'),
  node('local-model','로컬 Qwen 실험','storage',3,'partial','오프라인 로컬 모델 파일과 파일럿 실험은 존재하지만 운영 품질·실무 역량·배포 승인을 의미하지 않습니다.',{sourceFiles:['src/offline-model.mjs']})
 ],[
  edge('founder','founder-portal','관리·승인'),edge('employee','company-web','역할별 접근'),
  edge('founder-portal','manual-session','시작·중지'),edge('company-web','work-domains','인증된 요청'),
  edge('manual-session','management','점검 실행'),edge('management','work-domains','업무 점검·라우팅'),
  edge('management','local-tools','허용 도구만'),edge('work-domains','evidence-review','산출물·근거'),
  edge('local-tools','evidence-review','실행 영수증'),edge('evidence-review','sqlite','검수·이력 저장'),
  edge('work-domains','sqlite','업무 데이터'),edge('management','sqlite','운영 기록'),
  edge('management','provider-gate','별도 입장 심사'),edge('provider-gate','external-models','현재 차단'),
  edge('provider-gate','local-model','별도 로컬 실험')
 ]),
 makeView('business','기획부터 납품까지','기존 구현 기능과 향후 목표 절차를 분리해 표시한 업무 운영 청사진입니다.','mixed',[
  {id:'intake',label:'01 · 접수·탐색',order:0},{id:'research',label:'02 · 근거·검증',order:1},{id:'design',label:'03 · 상세 기획',order:2},{id:'delivery',label:'04 · 병렬 실행',order:3},{id:'acceptance',label:'05 · 검수·인도',order:4}
 ],[
  node('founder-request','창립자 지시·문제 제기','intake',0,'observed','특별 지시, 공모전 링크, 사업 아이디어, 내부 개선 요청을 접수합니다.'),
  node('request-plan','요청 분류·업무 계획','intake',1,'observed','요청 유형과 계획 업무를 생성하고 중복 요청·선행 조건을 확인합니다.',{sourceFiles:['src/special-instructions.mjs','src/v1-company-brief.mjs']}),
  node('official-sources','공식 출처·원문 수집','intake',2,'observed','주최기관 공고·FAQ·서식·정책 문서를 수집합니다. 출처 원문과 확인 시점을 보존합니다.',{sourceFiles:['src/official-opportunity-discovery.mjs','src/notice-capture.mjs']}),
  node('research-evidence','시장·기술·문제 조사','research',0,'observed','공식 자료, 논문, 제품, 발주·특허·정책을 조사하고 사실·추정·가설을 분리합니다.',{sourceFiles:['src/public-research.mjs','src/knowledge.mjs','src/evidence.mjs']}),
  node('problem-definition','문제·사용자·성과 정의','research',1,'proposed','누가 언제 어떤 비용·위험·불편을 겪는지 증거로 좁히고 측정할 결과를 정의합니다.'),
  node('novelty-gate','선행기술·기존 사업 중복 심사','research',2,'proposed','기존 제품·기관 사업·조달·논문·특허와 기능 단위로 대조합니다. 확인되지 않은 차이는 신규성으로 인정하지 않습니다.'),
  node('feasibility-gate','실현성·법률·운영 검토','research',3,'proposed','데이터 접근, 법적 근거, 예산, 운영 주체, 기술 난도, 유지비와 실패 시나리오를 검토합니다.'),
  node('solution-architecture','솔루션·시스템 아키텍처','design',0,'proposed','문제 해결 메커니즘, 사용자 여정, 데이터·API·보안·예외 처리와 운영 구조를 설계합니다.'),
  node('detailed-spec','세부 기획서·인수 조건','design',1,'proposed','기능 명세, 화면 흐름, 데이터 사전, API 계약, 수용 기준, 일정·리스크·검증 계획을 패키지로 만듭니다.'),
  node('independent-critique','반대 관점 독립 평가','design',2,'observed','작성자와 분리된 평가자가 중복·근거·실현성·심사 기준 적합성을 검토합니다.',{sourceFiles:['src/quality.mjs','src/academy-review-packet.mjs']}),
  node('founder-design-approval','창립자 기획 승인','design',3,'approval','대외 약속·외부 비용·제품 범위·제출 여부는 창립자가 별도로 승인합니다.'),
  node('task-decomposition','업무 분해·의존성 그래프','delivery',0,'observed','기획 산출물을 작고 검증 가능한 업무로 나누고 선행 관계와 책임을 기록합니다.',{sourceFiles:['src/work.mjs','src/dependencies.mjs','src/coordination.mjs']}),
  node('provider-dispatch','CLI·외부 에이전트 하청 배정','delivery',1,'blocked','Codex·Claude·기타 CLI를 실제 하청처럼 연결하는 자동 실행은 보안·계정·네트워크·비용·검수 게이트 통과 전 차단합니다.'),
  node('isolated-build','격리 환경 병렬 구현','delivery',2,'partial','로컬 결정론적 워커와 격리 실험 기반은 존재하지만 외부 모델의 무인 병렬 구현 전체가 승인된 것은 아닙니다.',{sourceFiles:['src/local-tools.mjs','src/codex-container.mjs','src/v1-parallel-cycle.mjs']}),
  node('integration-test','통합·보안·회귀 테스트','delivery',3,'observed','코드·데이터·권한·실패 복구를 테스트하고 재현 가능한 결과를 저장합니다.',{sourceFiles:['src/quality.mjs','src/delivery-preflight.mjs']}),
  node('independent-review','독립 산출물 검수','acceptance',0,'observed','산출물의 수용 기준, 증거, 보안·권리·운영 위험을 수행자와 분리해 검토합니다.'),
  node('delivery-package','인도 패키지·운영 문서','acceptance',1,'proposed','소스·빌드·테스트·배포·복구·운영 매뉴얼과 미해결 사항을 함께 인도합니다.'),
  node('external-release','배포·제출·고객 전달','acceptance',2,'approval','외부 제출, 배포, 게시, 고객 연락은 명시적 승인 및 대상별 사전 점검 후 수행합니다.')
 ],[
  edge('founder-request','request-plan'),edge('request-plan','official-sources'),edge('official-sources','research-evidence'),
  edge('research-evidence','problem-definition'),edge('problem-definition','novelty-gate'),edge('novelty-gate','feasibility-gate'),
  edge('feasibility-gate','solution-architecture'),edge('solution-architecture','detailed-spec'),edge('detailed-spec','independent-critique'),
  edge('independent-critique','founder-design-approval'),edge('founder-design-approval','task-decomposition'),
  edge('task-decomposition','provider-dispatch'),edge('provider-dispatch','isolated-build'),edge('isolated-build','integration-test'),
  edge('integration-test','independent-review'),edge('independent-review','delivery-package'),edge('delivery-package','external-release')
 ]),
 makeView('data','데이터·근거 계보','요청 원문부터 최종 판단까지 출처·버전·증거가 어떻게 연결되어야 하는지 보여줍니다.','mixed',[
  {id:'inputs',label:'입력',order:0},{id:'capture',label:'수집·정규화',order:1},{id:'records',label:'업무·근거 저장',order:2},{id:'execution',label:'실행·산출물',order:3},{id:'decision',label:'검수·판정',order:4}
 ],[
  node('input-founder','창립자 지시','inputs',0,'observed','사람이 입력한 요청과 첨부 링크. 요청자·시각·원문을 보존합니다.'),
  node('input-public','공식 웹·문서','inputs',1,'observed','공식 공고·기관 문서·공개 데이터. 원문 URL·수집 시각·해시를 함께 관리합니다.'),
  node('input-internal','내부 프로젝트·코드','inputs',2,'observed','기존 프로젝트, 코드, 업무, 문서, 테스트 이력. 접근 범위와 출처를 유지합니다.'),
  node('capture','수집·정규화','capture',0,'observed','형식·출처·시각·작성자·권한을 공통 레코드로 변환합니다.',{sourceFiles:['src/notice-capture.mjs','src/import-intake.mjs','src/observations.mjs']}),
  node('lineage','출처·버전 계보','capture',1,'observed','원문과 파생 요약·주장·결정 사이의 연결을 유지합니다.',{sourceFiles:['src/knowledge.mjs','src/evidence.mjs']}),
  node('project-record','프로젝트·업무 레코드','records',0,'observed','프로젝트·업무·의존성·상태·담당·수용 기준을 저장합니다.',{sourceFiles:['src/work.mjs','src/dependencies.mjs']}),
  node('evidence-record','근거·산출물 레코드','records',1,'observed','파일·해시·검수 결과·출처·실행 기록을 연결합니다.',{sourceFiles:['src/evidence.mjs','src/quality.mjs']}),
  node('execution-record','워커·도구 실행 영수증','execution',0,'observed','실행 주체·도구·범위·입력·출력·시간·오류를 기록합니다.',{sourceFiles:['src/ops.mjs','src/local-tools.mjs','src/v1-operation-journal.mjs']}),
  node('artifact-record','초안·코드·패키지','execution',1,'observed','실행 결과는 초안·산출물로 분리하며 완료·승인으로 자동 간주하지 않습니다.'),
  node('review-record','독립 검수·반대 증거','decision',0,'observed','검수자는 수용 기준과 증거를 확인하고 PASS·FAIL·UNVERIFIED를 구분합니다.'),
  node('approval-record','승인·외부 행위 기록','decision',1,'approval','창립자 승인, 실제 제출·배포 결과, 외부 시스템 응답을 별도로 기록합니다.'),
  node('audit-store','SQLite·백업·변경 이력','decision',2,'observed','워크스페이스 저장소, 스키마 변경, 백업과 복구 증거를 유지합니다.',{sourceFiles:['src/store.mjs','src/schema-migration.mjs','src/backup.mjs']})
 ],[
  edge('input-founder','capture'),edge('input-public','capture'),edge('input-internal','capture'),
  edge('capture','lineage'),edge('lineage','project-record'),edge('lineage','evidence-record'),
  edge('project-record','execution-record'),edge('execution-record','artifact-record'),
  edge('artifact-record','evidence-record'),edge('evidence-record','review-record'),
  edge('review-record','approval-record'),edge('project-record','audit-store'),
  edge('evidence-record','audit-store'),edge('execution-record','audit-store'),edge('approval-record','audit-store')
 ]),
 makeView('governance','승인·보안 경계','실행 편의보다 권한 분리와 되돌릴 수 있는 통제를 우선하는 경계 지도입니다.','mixed',[
  {id:'request',label:'요청·기획',order:0},{id:'authority',label:'권한·승인',order:1},{id:'execution',label:'실행 경계',order:2},{id:'assurance',label:'검증·감사',order:3}
 ],[
  node('g-founder','창립자 유보권','request',0,'observed','사업 범위, 외부 제출, 게시, 결제, 프로덕션 배포, 계정 권한과 모델 실행을 별도 승인합니다.'),
  node('g-request','요청·계획 생성','request',1,'observed','업무 계획과 제안은 만들 수 있지만 외부 행위 승인을 대신하지 않습니다.'),
  node('g-rbac','역할·최소 권한','authority',0,'observed','관리자·직원·평가자·승인자 역할과 작업별 권한을 분리합니다.'),
  node('g-approval','명시적 승인 게이트','authority',1,'observed','승인 대상·범위·만료·근거를 확인하고 승인 없이는 외부 행위를 진행하지 않습니다.'),
  node('g-provider','모델·CLI 입장 심사','authority',2,'blocked','계정 격리, 네트워크 차단/허용 목록, 사용량·결제 한도, 프로세스 종료, 독립 검수 증거가 완성되기 전 차단합니다.'),
  node('g-tools','허용 도구·격리 실행','execution',0,'partial','고정 도구와 로컬 워커는 존재합니다. 임의 코드 실행·외부 CLI 무인 실행은 별도 범위입니다.'),
  node('g-billing','결제·외부 네트워크','execution',1,'blocked','추가 지출 0원 원칙. 승인되지 않은 외부 네트워크와 자동 결제·충전을 허용하지 않습니다.'),
  node('g-human-review','독립 평가·검수','assurance',0,'observed','작성·수행자와 독립된 평가 및 이의·재검증 경로를 둡니다.'),
  node('g-audit','감사·복구·철회','assurance',1,'observed','감사 이력, 백업·복구, 권한 회수, 실패 시 안전 중지를 확인합니다.')
 ],[
  edge('g-founder','g-request','지시'),edge('g-request','g-rbac','역할 확인'),
  edge('g-rbac','g-approval','권한 확인'),edge('g-approval','g-provider','별도 승인'),
  edge('g-approval','g-tools','허용 범위'),edge('g-provider','g-billing','비용·네트워크'),
  edge('g-tools','g-human-review','실행 증거'),edge('g-billing','g-audit','사용량·차단 기록'),
  edge('g-human-review','g-audit','검수·시정')
 ])
];

const departmentLanes={
 A:'governance',B:'governance',I:'governance',J:'governance',N:'governance',
 C:'research',D:'research',E:'research',F:'research',
 G:'delivery',H:'delivery',
 K:'support',L:'support',M:'support'
};
export function architectureBlueprints(){
 const views=[...baseViews];
 const model=departmentOperatingModel();
 const groups=[
  {id:'governance',label:'경영·통제',order:0},{id:'research',label:'조사·사업',order:1},
  {id:'delivery',label:'제품·전달',order:2},{id:'support',label:'성장·자산·인력',order:3}
 ];
 const nodes=[node('department-founder','창립자·최종 승인','governance',0,'observed','외부 행위와 창립자 유보 결정은 창립자에게 남습니다.')];
 const edges=[];
 for(const d of model.departments){
  const group=departmentLanes[d.id];
  const order=nodes.filter(n=>n.group===group).length+1;
  nodes.push(node('department-'+d.id,d.name,group,order,'proposed',d.mission,{
   capacity:d.capacity,outputs:d.outputs,metrics:d.metrics,boundaries:d.boundaries,partners:d.partners,
   roleCount:d.roles.length,roleExamples:d.roles.slice(0,4).map(r=>({id:r.id,role:r.role,rank:r.targetRank})),
   sourceFiles:['docs/department-operating-model.md']
  }));
  edges.push(edge('department-founder','department-'+d.id,'책임 경계'));
 }
 for(const d of model.departments)for(const partner of d.partners)if(d.id<partner)edges.push(edge('department-'+d.id,'department-'+partner,'협업'));
 views.push(makeView('organization','조직·부서 협업','14개 부서의 제안된 책임·산출물·협업 관계. 163개 직무 슬롯은 계획 용량이며 실제 채용 인원이나 역량을 뜻하지 않습니다.','proposed',groups,nodes,edges));
 return {
  version:'blueprint-v1',
  generatedAt:Date.now(),
  semantics:{observed:'현재 코드·문서에서 확인',partial:'일부 기반만 확인',proposed:'목표·제안 설계',blocked:'승인·검증 전 차단',approval:'창립자 별도 승인 필요'},
  views,
  organization:{departmentCount:model.departmentCount,plannedRoleSlots:model.roleSlotCount,status:model.status},
  limitations:['업무 흐름도는 현재 상태와 목표 상태를 구분한 운영 청사진이며 모든 단계가 자동 구현됐다는 뜻이 아닙니다.','기술 모듈 의존성은 정적 import 스캔 결과이며 런타임 호출 관계 전체를 의미하지 않습니다.','조직도는 제안된 운영 모델이며 실제 채용·직원 역량·권한을 의미하지 않습니다.']
 };
}
