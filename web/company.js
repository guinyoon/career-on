const $=id=>document.getElementById(id);
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined&&value!==null)n.textContent=String(value);if(cls)n.className=cls;return n;};
const fmt=v=>v===null||v===undefined?'미확인':typeof v==='number'?v.toLocaleString('ko-KR'):String(v);
const at=v=>v==null?'기록 없음':new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Seoul'}).format(new Date(v));
const depNames={A:'경영진',B:'경영전략·운영실',C:'세계전략연구소',D:'공모전사업본부',E:'트렌드사업본부',F:'일반사업본부',G:'크리에이티브센터',H:'기술개발센터',I:'재무회계실',J:'독립감사실',K:'영업·마케팅·홍보실',L:'정보자산관리실',M:'인사·플랫폼운영실',N:'정보보호실'};
const gateNames={organization_contracts:'직무 계약',employee_training:'교육 검증',management_cycle:'경영 주기',provider_execution:'모델 실행',resource_enforcement:'자원 제어',v1_delivery:'V1 수행 기록',market_and_sales:'V2 시장 및 판매',independent_release:'독립 운영 승인'};
const states={DEFERRED:'후속 버전',IMPLEMENTED:'구현됨',RECORDED_ONLY:'기록만 확인',BLOCKED:'차단',UNVERIFIED:'미검증',OBSERVED:'관측됨',missing:'미등록',expired:'만료',reviewer_revoked:'검수 권한 철회',assessor_revoked:'평가 권한 철회',pending_review:'검수 대기',reviewed:'검수 기록 있음',PASS:'통과 기록',FAIL:'실패',experiment:'실험 승인',hold:'보류',reject:'거절'};
const state=v=>states[v]??fmt(v);
let token='',epoch=0,controller=null,watchTimer=null;
function stopWatch(){clearTimeout(watchTimer);watchTimer=null;}
function clear(){for(const id of ['release','metrics','gates','v1-projects','growth','growth-departments','improvement','departments','issues','incidents','review-inbox','approval-inbox','providers','tools','resource-team','optimization-live','resources','research','research-jobs','business','finance','knowledge','performance'])$(id).replaceChildren();$('observed-at').textContent='';$('dashboard').hidden=true;}
function logout(){stopWatch();epoch++;controller?.abort();controller=null;token='';clear();$('token').value='';$('refresh').disabled=true;$('logout').disabled=true;$('connection-status').textContent='연결 해제됨. 조회 데이터 제거 완료.';}
function empty(id,message){$(id).replaceChildren(el('p',message,'empty'));}
function table(id,headers,rows){
 const outer=el('div',null,'scroll'),t=el('table'),head=el('thead'),tr=el('tr');for(const h of headers){const th=el('th',h);th.scope='col';tr.append(th);}head.append(tr);t.append(head);const body=el('tbody');
 for(const row of rows){const tr=el('tr');for(const v of row)tr.append(el('td',fmt(v)));body.append(tr);}t.append(body);outer.append(t);$(id).replaceChildren(outer);
}
function metrics(id,items){const root=$(id);root.replaceChildren();const grid=el('div',null,'metrics');for(const [name,value] of items){const item=el('div',null,'metric');item.append(el('strong',fmt(value)),el('span',name));grid.append(item);}root.append(grid);}
async function api(path,credential,signal){
 const r=await fetch(path,{headers:{Authorization:'Bearer '+credential},cache:'no-store',redirect:'error',signal});
 if(!r.ok)throw Object.assign(Error('조회 실패'),{status:r.status});return r.json();
}
function renderBase(s){
 $('observed-at').textContent=at(s.observedAt)+' KST';
 $('release').textContent=s.productionReady===true?'운영 승인 기록 확인 필요':'운영 전 단계 · 실제 모델과 상업 실행은 미승인 상태';
 metrics('metrics',[['설계 직무',s.organization.roles],['활성 등록',s.organization.active],['교육 이수 기록',s.organization.recordedTrainingComplete],['실제 모델 전문성',s.organization.actualModelCompetenceVerified],['대기 업무',s.operations.queued],['실행 중',s.operations.running],['미해결 문제',s.operations.openIssues],['결과 불명·미처리',s.operations.unresolvedUnknown],['결과 불명·감사 처리',s.operations.unknownHistory?.reviewed],['수락 산출물 기록',s.operations.acceptedArtifacts]]);
 table('gates',['항목','상태','근거'],s.gates.map(g=>[gateNames[g.id]??g.id,state(g.state),g.reason]));
 const next={closed:'종료',resolve_duplicate:'중복 확인',review_hold:'보류 검토',verify_intake:'공고·저장소 확인',prepare_brief:'수행 계획 작성',verify_ai_permission:'AI 사용·제작 허용 범위 확인',independent_scope_approval:'독립 범위 승인 대기',recheck_approved_scope:'승인·근거 재검토',independent_delivery_review:'최종 결과물 독립 확인',founder_plan_release:'창립자 기획 승인 필요',assign_or_execute:'업무 배정·실행 검토',inspect_work_or_dependencies:'작업 상태·선행 업무 확인'};
 if(s.v1.projects.length)table('v1-projects',['프로젝트','유형','상태','완료 단계','진입 가능','다음 조치','승인 마감(KST)'],s.v1.projects.map(p=>[p.title,p.kind==='contest'?'공모전':'개발',p.status,p.counts.completed+' / '+p.counts.total,p.readyStages.join(', ')||'없음',next[p.next]??p.next,p.deadlineKst??'미확인']));else empty('v1-projects','등록된 V1 프로젝트 없음.');
 const routeRows=s.v1.projects.flatMap(p=>(p.executionPreparation??[]).map(r=>[p.title,r.stage,r.provider,r.toolCandidates.join(', ')||'없음','사용량 검증 대기']));
 if(routeRows.length){const a=el('div');a.append(el('h3','진입 가능 단계의 AI·제작 도구 배정 후보'));for(const r of routeRows)a.append(el('p',r.join(' · ')));$('v1-projects').append(a);}
 const team=s.resources.optimizationTeam;
 if(team) $('resource-team').replaceChildren(el('h3',team.name),el('p','책임 '+team.lead+' · 협업 '+team.members.join(', ')+' · 독립 검토 '+team.independentReviewer),el('p','읽기 전용 자문 · 자동 삭제 및 종료 금지'));
 const candidates=s.v1.projects.filter(p=>p.intakeCandidate);
 if(candidates.length){
  const seen=new Set(),area=$('v1-projects');area.append(el('h3','공고 재조사 후보 · 독립 승인 전 · 최신 여부 재확인 필요'));
  for(const p of candidates){const c=p.intakeCandidate,k=c.projectIds.join(',');if(seen.has(k))continue;seen.add(k);
   const box=el('article');box.append(el('strong',c.title+' ('+c.projectIds.join(', ')+')'),el('p',c.observedDay+' 관찰 · '+(c.deadlineKst??c.deadlineDay+' 시각 미확인')+' · 승인 마감 아님'),el('p',c.notes),el('p','미확인: '+c.missing.join(', ')));
   for(const url of [...c.officialUrls,...c.otherUrls,...c.portalUrls]){const a=el('a',url);a.href=url;a.target='_blank';a.rel='noopener noreferrer';const line=el('p');line.append(a);box.append(line);}
   area.append(box);
  }
 }
 metrics('growth',[['심화 단원',s.growth.studyUnits],['연습 완료 기록',s.growth.practice.completedAttempts],['전문 협업 요청',s.growth.consultationRequests],['전문 협업 전달 기록',s.growth.consultationDeliveries],['실제 역량 향상',s.growth.actualImprovementVerified]]);
 table('growth-departments',['부서','참여 인원','연습 수','정답 / 문항','복습 필요 단원'],s.growth.practice.departments.map(d=>[d.department+' '+depNames[d.department],d.participants,d.completedAttempts,d.total?d.correct+' / '+d.total:'미측정',Object.entries(d.revisitUnits).map(([u,n])=>u+' ('+n+')').join(', ')||'기록 없음']));
 if(s.growth.improvement.cases.length)table('improvement',['개선 대상','검토 상태','수정 전 실행 ms','수정 후 실행 ms','현재 근거'],s.growth.improvement.cases.map(c=>[c.task_id,c.decision??'검토 대기',c.comparison?.baselineExecutionMs,c.comparison?.candidateExecutionMs,c.currentlySupported?'기록 확인':'미확인']));else empty('improvement','등록된 개선 비교 기록 없음. 단일 사례는 인과적 개선을 증명하지 않습니다.');
 table('departments',['부서','직무 수','등록','활성','교육 이수 기록'],s.organization.departments.map(d=>[d.department+' '+depNames[d.department],d.slots,d.registered,d.active,d.recordedTrainingComplete]));
 table('providers',['모델/도구','버전','준비 기록','실행'],[...s.providers.map(p=>[p.provider,p.version,state(p.assessment),p.liveEnabled?'활성':'차단']),[s.offlineModelCandidate.id,'고정 파일 후보','실제 추론 미검증','차단']]);
 if(s.productionTools)$('providers').append(el('p','제작 도구 후보: '+s.productionTools.map(t=>t.id+' '+t.version).join(' · ')+' (실제 산출물 제작 미검증)'));
 if(s.modelRouting)$('providers').append(el('p','GPT 우선 · 개발 Codex · 추가 비용 0원 · 사용량 미확인 또는 소진 시 대기 · 실제 모델 실행 미승인'));
 metrics('research',[['수집 계획',s.research.recordedJobs],['원본 수집 기록',s.research.capturedSources],['출처 등록 기록',s.research.adoptedSources],['결과 불명',s.research.unknown],['결과 불명·감사 처리',s.research.unknownHistory?.reviewed],['결과 불명 누적',s.research.unknownHistory?.total]]);
}
const panels=[
 ['issues','/api/management',r=>r.issues.length?table('issues',['부서','문제','대상','발견 시각'],r.issues.map(i=>[depNames[i.department]??i.department,i.kind,i.entity_id,at(i.first_at)])):empty('issues','등록된 미해결 문제 없음. 상시 실행 확인과는 별개입니다.')],
 ['incidents','/api/reconciliation',r=>r.incidents.length?table('incidents',['종류','대상','처리 상태','결과 확인','재실행'],r.incidents.map(i=>[i.kind==='run'?'업무':'자료 수집',i.id,({abandoned_unknown:'감사 후 포기',review_recorded:'독립 승인 대기',unreviewed:'미검토'})[i.disposition]??i.disposition,i.outcomeVerified?'확인':'미확인',i.retryAuthorized?'허용':'미허용'])):empty('incidents','결과 불명 사고 기록 없음.')],
 ['review-inbox','/api/review-inbox?stage=review',r=>r.items.length?table('review-inbox',['산출물','업무','버전','작성 시각'],r.items.map(i=>[i.id,i.task_id,i.task_version,at(i.created_at)])):empty('review-inbox','현재 검수 가능한 대기 기록 없음.')],
 ['approval-inbox','/api/review-inbox?stage=approve',r=>r.items.length?table('approval-inbox',['산출물','업무','버전','검수 결과'],r.items.map(i=>[i.id,i.task_id,i.task_version,state(i.review_decision)])):empty('approval-inbox','현재 최종 결정 가능한 대기 기록 없음.')],
 ['tools','/api/tools',r=>table('tools',['실행 도구','버전','목적'],Object.entries(r.catalog).map(([id,t])=>[id,t.version,t.purpose]))],
 ['resources','/api/resources',r=>r.devices.length?table('resources',['장치','시료 상태','CPU %','GPU %','여유 RAM MiB','CPU °C','GPU °C','실행'],r.devices.map(d=>[d.device,d.stale?'오래됨':'최근',d.sample.cpuPercent,d.sample.gpuPercent,d.sample.ramFreeMiB,d.sample.cpuTempC,d.sample.gpuTempC,d.executionAuthorized?'허용':'미허용'])):empty('resources','수집된 장치 정보 없음. 미관측값을 0으로 처리하지 않습니다.')],
 ['research-jobs','/api/research/jobs',r=>r.jobs.length?table('research-jobs',['공개 자료','상태','원본 등록'],r.jobs.map(j=>[j.source_key,state(j.status),j.source_id?'등록 기록 있음':'미등록'])):empty('research-jobs','등록된 연구 수집 계획 없음.')],
 ['business','/api/business/hypotheses',r=>r.hypotheses.length?table('business',['사업 가설','검수','결정','연결 프로젝트','시장 검증'],r.hypotheses.map(h=>[h.title,state(h.reviewDecision),state(h.approvalDecision),h.projectId??'미등록',h.marketValidated?'검증됨':'미검증'])):empty('business','등록된 사업 가설 없음.')],
 ['finance','/api/finance/report',r=>metrics('finance',[['검수 수입 (원)',r.reviewedInflowKrw],['검수 지출 (원)',r.reviewedOutflowKrw],['관측 순액 (원)',r.observedNetKrw],['별도 추정액 (원)',r.reviewedEstimateKrw]])],
 ['knowledge','/api/knowledge/report',r=>metrics('knowledge',[['수락 지식 기록',r.accepted],['재작업 기록',r.rework],['격리',r.quarantined]])],
 ['performance','/api/performance',r=>r.employees.length?table('performance',['직무','가상 보상 C','학습 사례','성과 점수'],r.employees.map(e=>[e.role_slot,e.points,e.learning_cases,e.performanceScore])):empty('performance','등록된 성과 기록 없음.')]
];
async function pollOptimization(g,credential,signal){
 if(g!==epoch||signal.aborted)return;
 try{if(!document.hidden){const r=await api('/api/resources/optimization',credential,signal);if(g!==epoch)return;
  if(!r.enabled){empty('optimization-live','실시간 점검 비활성화 · 격리 운영에서 명시적 실행 필요');return;}
  const s=r.latest,root=$('optimization-live');root.replaceChildren(el('h3','실시간 자원 최적화'),el('p',r.stale?'측정 중단 또는 오래된 데이터':'최근 측정 '+at(s?.at)+(r.source==='local_snapshot'?' · 자동 감시 15초 스냅샷':' · 5초 간격')),el('p',s?'CPU '+fmt(s.cpuPercent)+'% · 가용 RAM '+fmt(s.ramFreeMiB)+' MiB · 여유 디스크 '+fmt(s.diskFreeMiB)+' MiB · '+({thermal_limit:'AI 실행 온도 제한',critical_ram:'RAM 심각 부족',low_ram:'RAM 부족',low_disk:'디스크 부족',cpu_busy:'CPU 과부하',telemetry_incomplete:'측정 불완전',within_basic_limits:'기초 기준 정상'}[s.level]??s.level):'측정 대기'));
  if(s)root.append(el('p','CPU 온도 '+fmt(s.cpuTempC)+' °C (Package '+fmt(s.cpuPackageC)+' / Core Max '+fmt(s.coreMaxC)+') · 센서 '+at(s.sensorAt)));
  if(r.detail){root.append(el('p',(r.detailStale?'상세 보고 오래됨 · ':'상세 보고 · ')+at(r.detail.observedAt)));for(const p of r.detail.processes.filter(x=>x.category!=='protect').slice(0,5))root.append(el('p',p.name+' · '+fmt(p.workingSetMiB)+' MiB · '+(p.category==='close_if_unused'?'미사용 시 정상 종료 검토':'의존성 확인 우선')));for(const p of r.detail.software.filter(x=>x.risk!=='protect'))root.append(el('p',p.name+' · '+fmt(p.estimatedMiB)+' MiB · '+p.reason));}
  if(r.detail){for(const c of r.detail.cache)root.append(el('p',c.name+' · '+fmt(c.observedMiB)+' MiB · '+(!c.present?'경로 미발견':c.partial?'부분 측정':'관찰 완료')));}
  for(const event of r.events.slice(-4).reverse())root.append(el('p','상태 변경 '+at(event.at)+' · '+({thermal_limit:'AI 실행 온도 제한',critical_ram:'RAM 심각 부족',low_ram:'RAM 부족',low_disk:'디스크 부족',cpu_busy:'CPU 과부하',telemetry_incomplete:'측정 불완전',within_basic_limits:'기초 기준 정상'}[event.level]??event.level)));
  if(r.source==='local_snapshot'&&r.detailAvailable)root.append(el('p','상세 보고는 로컬 기록에 보관 · 이 화면은 수치만 표시'));if(r.detailPending)root.append(el('p','상세 분석 진행 중'));if(r.detailError)root.append(el('p','상세 분석 실패 · 기존 기록은 최신 아님'));root.append(el('p','읽기 전용 · 로컬 로그 온도 관측, 센서 정확도·실제 회수량 미검증 · 자동 실행 및 삭제 없음'));
 }}catch(e){if(g!==epoch)return;empty('optimization-live','실시간 조회 실패 · 현재 상태 미확인');if(e.status===401||e.status===403)return;}
 if(g===epoch&&!signal.aborted)watchTimer=setTimeout(()=>pollOptimization(g,credential,signal),5000);
}
async function refresh(){
 stopWatch();
 const g=++epoch;controller?.abort();controller=new AbortController();const {signal}=controller,credential=token;clear();$('connection-status').textContent='조회 중';$('refresh').disabled=true;
 try{const data=await api('/api/company/readiness',credential,signal);if(g!==epoch)return;renderBase(data);$('dashboard').hidden=false;void pollOptimization(g,credential,signal);$('connection-status').textContent='관측 기록 조회 완료 · 실시간 가동을 보증하지 않습니다.';
 await Promise.all(panels.map(async([id,path,render])=>{try{const r=await api(path,credential,signal);if(g===epoch)render(r);}catch(e){if(g===epoch)empty(id,e.status===403?'이 항목에 대한 조회 권한 없음.':e.status===401?'연결 만료 또는 인증 실패.':'조회 실패 · 상태 미확인.');}}));
 }catch(e){if(g===epoch){clear();$('connection-status').textContent=e.status===401||e.status===403?'인증 실패 또는 회사 조회 권한 없음.':'관제 데이터 조회 실패.';}}
 finally{if(g===epoch){$('refresh').disabled=false;$('logout').disabled=false;}}
}
$('connect').addEventListener('submit',e=>{e.preventDefault();token=$('token').value.trim();$('token').value='';$('logout').disabled=false;refresh();});
$('refresh').addEventListener('click',refresh);$('logout').addEventListener('click',logout);
window.addEventListener('pagehide',logout);
