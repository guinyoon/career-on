// V1 internal task force; existing logical role slots, not additional staff or execution privileges.
export const RESOURCE_OPTIMIZATION_TEAM=Object.freeze({id:'H-resource-optimization',name:'컴퓨팅 자원 최적화팀',department:'H',lead:'H-R013',members:Object.freeze(['H-R009','H-R012','H-R014','M-R007','N-R007']),independentReviewer:'J-R007',authority:'read_only_advisory',automaticDeletion:false,automaticProcessTermination:false});
const apps={
 mysql_docs:['MySQL Documents','candidate','공식 온라인 문서로 대체 가능할 때만 제거 검토.'],
 mysql_samples:['MySQL Examples and Samples','candidate','실습 예제와 과제에서 사용하지 않는 경우만 제거 검토.'],
 mysql_installer:['MySQL Installer','review','설치·업데이트·복구에 쓰이는지 먼저 확인. 서버·데이터 디렉터리 제거 금지.'],
 mysql_shell:['MySQL Shell','review','mysqlsh 사용 여부 확인. DB 실습과 연결된 경우 유지.'],
 mysql_workbench:['MySQL Workbench','review','학교 DB 실습 및 GUI 사용 여부 확인. 사용 중이면 유지.'],
 mysql_server:['MySQL Server','protect','학교 실습 DB 및 서비스 보호. 데이터 백업과 의존성 확인 전 변경 금지.'],
 python_docs:['Python Documentation','review','오프라인 문서가 필요 없을 때만 설치 관리자에서 선택적 구성 변경 검토.'],
 python_tests:['Python Test Suite','review','Python 런타임 자체는 유지. 테스트 구성 필요 여부 확인 후 선택적 변경 검토.'],
 onedrive:['OneDrive','review','동기화·학교 파일·온라인 전용 파일 확인 후 시작 설정만 검토. 폴더 삭제 금지.'],
 discord:['Discord','review','사용하지 않는 시간에 저장 후 정상 종료 또는 시작 앱 설정 검토.'],
 chrome:['Chrome','review','사용하지 않는 탭과 창만 정상 종료. 현재 대화 및 로그인 세션 보존.'],
 brave:['Brave','review','Chrome과 동시 사용하지 않을 때만 정상 종료. 프로필·북마크·로그인 삭제 금지.'],
 docker:['Docker Desktop','protect','V1 로컬 모델·개발 컨테이너 의존성. 사용하지 않을 때만 정상 종료 검토. 볼륨 삭제 금지.'],
 intellij:['IntelliJ IDEA','protect','학교 및 개발 프로젝트용. 삭제하지 않고 미사용 시 정상 종료.'],
 vscode:['VS Code','protect','개발 환경 보호. 미사용 창만 정상 종료.'],
 vs_build:['Visual Studio Build Tools','protect','네이티브 라이브러리 빌드 의존성 미검증. 제거 보류.'],
 webview:['Edge WebView2','protect','앱 런타임 의존성. 제거 금지.'],
 office:['Microsoft Office','protect','문서 및 학교 과제 도구. 유지.']
};
const proc={
 chrome:['Chrome','close_if_unused'],brave:['Brave','close_if_unused'],discord:['Discord','close_if_unused'],msedge:['Edge','close_if_unused'],vmmemwsl:['WSL 가상 머신','dependency_review'],'docker desktop':['Docker Desktop','dependency_review'],'com.docker.backend':['Docker 백엔드','dependency_review'],claude:['Claude Code','dependency_review'],opencode:['OpenCode','dependency_review'],codex:['Codex','dependency_review'],node:['Node.js','dependency_review'],java:['Java','dependency_review'],idea64:['IntelliJ IDEA','close_if_unused'],code:['VS Code','close_if_unused'],mysqld:['MySQL','protect'],onedrive:['OneDrive','dependency_review'],teams:['Teams','close_if_unused'],'ms-teams':['Teams','close_if_unused'],msedgewebview2:['Edge WebView2','protect'],msmpeng:['Microsoft Defender','protect'],svchost:['Windows 서비스','protect']
};
const caches={npm_cache:'npm 다운로드 캐시',pip_cache:'pip 다운로드 캐시'};
const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const known=(o,k)=>typeof k==='string'&&Object.hasOwn(o,k);
export function optimizeReport(s){
 if(!s||s.version!==1||s.readOnly!==true||!Number.isSafeInteger(s.observedAt)||s.observedAt<0||!finite(s.ramTotalMiB,1,1e9)||!finite(s.ramFreeMiB,0,s.ramTotalMiB)||!finite(s.diskFreeMiB,0,1e12)||!Array.isArray(s.processes)||s.processes.length>Object.keys(proc).length||!Array.isArray(s.installed)||s.installed.length>Object.keys(apps).length||!Array.isArray(s.caches)||s.caches.length>2)throw Error('invalid resource observation');
 const unique=(rows,key)=>new Set(rows.map(r=>r[key])).size===rows.length;
 if(!unique(s.processes,'name')||!unique(s.installed,'id')||!unique(s.caches,'id'))throw Error('duplicate observation');
 const processes=s.processes.map(p=>{
  if(!known(proc,p.name)||!Number.isSafeInteger(p.count)||p.count<1||!finite(p.workingSetMiB,0,1e9)||!finite(p.privateMiB,0,1e9))throw Error('invalid process observation');
  return {name:proc[p.name][0],category:proc[p.name][1],count:p.count,workingSetMiB:p.workingSetMiB,privateMiB:p.privateMiB};
 }).sort((a,b)=>b.workingSetMiB-a.workingSetMiB);
 const software=s.installed.map(p=>{
  if(!known(apps,p.id)||!Number.isSafeInteger(p.entries)||p.entries<1||!(p.estimatedMiB===null||finite(p.estimatedMiB,0,1048576)))throw Error('invalid application observation');
  const [name,risk,reason]=apps[p.id];return {name,risk,reason,estimatedMiB:p.estimatedMiB,entries:p.entries};
 });
 const cache=s.caches.map(c=>{
  if(!known(caches,c.id)||typeof c.present!=='boolean'||typeof c.partial!=='boolean'||!(c.bytes===null||Number.isSafeInteger(c.bytes)&&c.bytes>=0)||!c.present&&c.bytes!==null)throw Error('invalid cache observation');
  return {name:caches[c.id],present:c.present,observedMiB:c.bytes===null?null:Math.round(c.bytes/1048576),partial:c.partial};
 });
 return {team:RESOURCE_OPTIMIZATION_TEAM,observedAt:s.observedAt,ramTotalMiB:s.ramTotalMiB,ramFreeMiB:s.ramFreeMiB,diskFreeMiB:s.diskFreeMiB,ramTargetMiB:4096,ramShortfallMiB:Math.max(0,4096-s.ramFreeMiB),processes,software,cache,reclaimableRamVerified:null,reclaimableDiskVerified:null,usageHistoryVerified:false,dependenciesVerified:false,readOnly:true,automaticDeletion:false,approvalGranted:false};
}
export function renderOptimizationReport(r){
 const size=v=>v===null?'미확인':v+' MiB';
 const cat={close_if_unused:'미사용 시 정상 종료 검토',dependency_review:'실행 중인 작업·의존성 먼저 확인',protect:'보호'};
 const risk={candidate:'제거 검토 후보',review:'사용·의존성 확인 필요',protect:'유지'};
 return ['# 컴퓨팅 자원 최적화팀 — 노트북 자원 점검 보고서','',
 '측정 UTC: '+new Date(r.observedAt).toISOString(),'',
 '가용 RAM: '+size(r.ramFreeMiB)+' / '+size(r.ramTotalMiB)+' · 로컬 모델 최소 가용 RAM 기준: '+size(r.ramTargetMiB)+' · 부족: '+size(r.ramShortfallMiB),
 'C: 여유 공간: '+size(r.diskFreeMiB),'',
 '## 실행 중인 앱 (순간 측정)','| 앱 | 개수 | Working set | Private bytes | 조치 |','|---|---:|---:|---:|---|',
 ...r.processes.map(p=>'| '+[p.name,p.count,size(p.workingSetMiB),size(p.privateMiB),cat[p.category]].join(' | ')+' |'),
 '', 'Working set 합계는 공유 페이지 중복 가능; private bytes는 물리 RAM과 다름. 실제 회수량 아님.',
 '', '## 설치 구성요소','| 앱 | 등록 추정 크기 | 분류 | 검토 사항 |','|---|---:|---|---|',
 ...r.software.map(p=>'| '+[p.name,size(p.estimatedMiB),risk[p.risk],p.reason].join(' | ')+' |'),
 '', '설치 레지스트리 추정치이며 실제 삭제 회수량 아님. 중복 등록 시 크기 미확인 처리.',
 '', '## 캐시 관찰','| 항목 | 관찰 크기 | 상태 |','|---|---:|---|',
 ...r.cache.map(c=>'| '+[c.name,size(c.observedMiB),!c.present?'경로 미발견':c.partial?'부분 측정 (하한)':'관찰 완료'].join(' | ')+' |'),
 '', '캐시는 다운로드 재사용 데이터. 오프라인 개발에 필요할 수 있으므로 패키지 관리자 공식 정리 기능만 검토. 현재 캐시 설정 전체는 확인하지 않음.',
 '', '## 조치 순서와 복구','1. 작업 저장 후 사용하지 않는 앱만 정상 종료하고 재측정.','2. 시작 앱은 사용자 확인 후 Windows 설정에서 비활성화 검토. 필요 시 다시 활성화.','3. 제거 후보는 사용 여부와 의존성 확인, 필요한 데이터 백업 후 설정의 설치된 앱 또는 원래 설치 관리자로 제거 검토. 복구는 공식 설치 프로그램으로 재설치.','4. 시스템 서비스, 보안 도구, DB·Docker 볼륨·개발 저장소·사용자 문서·로그인 데이터는 삭제 금지.','5. 실제 효과는 조치 전후 동일 조건에서 재측정. 확인되지 않은 회수량·사용 이력·의존성은 추정하지 않음.','',
 '본 보고서는 읽기 전용 자문이다. 자동 삭제, 프로세스 종료, 서비스 변경, 외부 전송, 승인 없음.'].join('\n')+'\n';
}
