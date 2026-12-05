import {renderRuntime} from './portal-view.mjs';
import {createPortalWorkspaceView} from './portal-workspace.mjs';
import {createStudioLaunch} from './portal-studio.mjs';
import {createIdleSession} from './session-idle.mjs';
import {createArchitectureMap} from './architecture-map.mjs';

const $=id=>document.getElementById(id);
let secret='',role='',generation=0,detailRequest=0,timer=null,latestDashboard=null,latestOperation=null,taskView='list',currentTaskDetail=null,currentCalendarMonth=new Date(Date.now()+9*3600000).toISOString().slice(0,7),calendarData=null,calendarSelection=null,calendarRequest=0,calendarPreviewRequest=0;
const idleSession=createIdleSession({onExpire:logout,idleMs:15*60*1000});
const architectureMap=createArchitectureMap({tabs:$('architecture-map-tabs'),canvas:$('architecture-map-canvas'),svgRoot:$('architecture-map-svg'),inspector:$('architecture-map-inspector'),search:$('architecture-map-search'),moduleFilter:$('architecture-module-filter'),status:$('architecture-map-status')});
const workspaceHome=createPortalWorkspaceView({root:$('portal-workspace'),credential:()=>secret,onNavigate:setPanel});
const studioLaunch=createStudioLaunch({root:$('portal-studio')});
const pageTitles={studio:'Portfolio Studio',dashboard:'대시보드',work:'업무함',opportunities:'공식 공모전 발굴',calendar:'캘린더',people:'팀 · 직원',reports:'활동 · 보고서',system:'설정 · 시스템 상태',blueprint:'시스템 설계 지도'};
const operationReasons={
 manual_start_required:'창립자 시작 전',manual_start:'창립자가 시작함',manual_stop:'창립자가 중지함',
 clock_or_sleep_gap:'절전 또는 실행 공백 감지',awake_clock_unavailable:'절전 감지 확인 실패',
 founder_heartbeat_lost:'창립자 연결 끊김',journal_unavailable:'운영 기록 저장 실패',previous_host_interrupted:'이전 포털이 예기치 않게 종료됨',session_expired:'운영 시간 만료',cycle_failed:'운영 점검 오류',
 server_closed:'운영 화면 종료',shutdown:'프로그램 종료'
};
const taskStates={open:'대기',in_progress:'진행 중',blocked:'막힘',in_review:'검수 대기',rework:'보완 필요',completed:'완료',cancelled:'취소',not_created_duplicate_check:'중복 확인 대기',not_created:'미생성'};
const taskTransitionLabels={in_progress:'진행 중으로 변경',blocked:'막힘으로 변경',open:'대기로 되돌리기',in_review:'검수 대기로 제출',cancelled:'취소'};
const taskStateClass={open:'open',in_progress:'in_progress',blocked:'blocked',in_review:'in_review',rework:'rework',completed:'completed',cancelled:'cancelled'};
const instructionStates={plan_created:'업무 계획 생성',awaiting_official_review:'공식 공고 확인 대기',duplicate_review:'중복 검토 필요'};
const instructionKinds={contest:'공모전',development:'개발',research:'조사',business:'사업 기획',internal:'내부 업무'};
const projectStates={intake:'접수 단계',on_hold:'보류',active:'진행 중',completed:'완료',cancelled:'취소'};
const runStates={queued:'대기',retry_wait:'재시도 대기',running:'실행 중',completed:'완료',accepted:'검수 통과',failed:'실패',abandoned:'중단'};
const activityTypeLabels={management:'회사 점검',task:'업무 실행',instruction:'창립자 요청',people:'직원·권한'};
function touchSession(){if(secret)idleSession.touch();}
function view(id){for(const k of ['public','login','private','public-header'])$(k).hidden=k!==id;}
function text(id,value){const n=$(id);if(n)n.textContent=value??'';}
function fmtDate(value){if(value===null||value===undefined||value==='')return '-';const d=typeof value==='number'?new Date(value):new Date(value);return Number.isNaN(d.getTime())?'-':d.toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});}
function fmtTime(value){if(!Number.isFinite(value))return '-';return new Date(value).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'});}
function safeHttps(value){try{const u=new URL(value);return u.protocol==='https:'?u.href:null;}catch{return null;}}
function el(tag,className='',content=null){const n=document.createElement(tag);if(className)n.className=className;if(content!==null)n.textContent=String(content);return n;}
function empty(message){return el('div','empty-state',message);}
function stat(label,value,help=''){const n=el('article','stat-card'),l=el('div','stat-label',label),v=el('strong','stat-value',value),h=el('div','stat-help',help);n.append(l,v);if(help)n.append(h);return n;}
function miniStat(label,value){const n=el('div','mini-stat');n.append(el('span','',label),el('strong','',value));return n;}
function tag(label,state='open'){return el('span','status-tag '+state,label);}
function setPanel(name){
 if(role!=='admin')return;
 const panel=document.querySelector('[data-panel="'+name+'"]');if(!panel)return;
 for(const node of document.querySelectorAll('[data-panel]'))node.hidden=node!==panel;
 for(const button of document.querySelectorAll('[data-view]')){const active=button.dataset.view===name;button.classList.toggle('is-active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}
 text('private-title',pageTitles[name]??'회사 현황');
 if(name==='dashboard')loadCalendarPreview();
 if(name==='work')loadInstructions();
 if(name==='opportunities'){loadCollectionStatus();loadOfficialDiscovery();}
 if(name==='calendar')loadCalendar();
 if(name==='reports'){renderActivityAudit();loadBrief();}
 if(name==='system')loadArchitecture();
 if(name==='blueprint')loadBlueprints();
}
async function api(path,method='GET',credential=secret,payload={}){
 const hasBody=method==='POST'||method==='PUT';const r=await fetch('/api/portal/'+path,{method,headers:{Authorization:'Bearer '+credential,...(hasBody?{'Content-Type':'application/json'}:{})},...(hasBody?{body:JSON.stringify(payload)}:{}),cache:'no-store',redirect:'error'});
 if(!r.ok){let detail='요청을 처리하지 못했습니다.';try{const e=(await r.json()).error;detail=({rate_limited:'로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.',admin_required:'관리자 인증이 필요합니다.',instruction_service_unavailable:'업무 접수 서비스를 사용할 수 없습니다.',task_grant_unavailable:'업무 권한 서비스를 사용할 수 없습니다.',task_review_unavailable:'검수 서비스를 사용할 수 없습니다.',task_version_conflict:'업무가 다른 변경으로 갱신되었습니다. 상세를 새로고침해 주세요.',task_not_eligible:'현재 상태에서는 권한을 부여할 수 없습니다.',calendar_version_conflict:'일정이 다른 변경으로 갱신되었습니다. 새로고침 후 다시 시도해 주세요.',task_transition_unavailable:'업무 상태 변경 서비스를 사용할 수 없습니다.',task_transition_version_conflict:'업무가 다른 변경으로 갱신되었습니다. 상세를 새로고침해 주세요.','version conflict':'업무 또는 일정이 다른 변경으로 갱신되었습니다. 새로고침 후 다시 시도해 주세요.','invalid state transition':'현재 상태에서 선택한 상태로 변경할 수 없습니다.','reason required':'막힘 또는 취소 사유를 입력해 주세요.','resolve project hold first':'프로젝트 보류를 먼저 해제해야 진행할 수 있습니다.','terminal project':'완료되거나 취소된 프로젝트는 변경할 수 없습니다.','resolve duplicate project before external schedule':'중복 검토가 끝나기 전에는 외부 일정으로 등록할 수 없습니다.',origin_required:'요청 출처를 확인할 수 없습니다.',body_limit:'입력 내용이 너무 큽니다.'})[e]??detail;}catch{}throw Error(detail);}return r.json();
}
function setConnection(connected){const n=$('connection-status');n.classList.toggle('is-connected',connected);n.classList.toggle('is-disconnected',!connected);text('connection-status',connected?'포털 연결됨':'포털 연결 끊김');}
function renderOperation(o,dashboard){
 const running=o.state==='running',busy=running&&o.busy,p=o.progress??{},pill=$('operation-state');
 pill.className='state-pill '+(busy?'state-warning':running?'state-running':'state-stopped');
 pill.replaceChildren(el('span','status-dot'),document.createTextNode(busy?'자동 점검 중':running?'자동 점검 켜짐':'자동 점검 꺼짐'));
 text('operation-cycle','이번 세션 '+(o.cycles??0)+'회 점검 · 저장된 점검 '+(dashboard?.work?.completedCycles??0)+'회');
 let description;
 if(busy)description='회사 자동 점검이 진행 중입니다. 현재 단계: '+(p.label??'상태 확인')+'.';
 else if(running)description='자동 점검이 켜져 있습니다. 다음 점검 시각까지 대기 중입니다.';
 else description='자동 점검이 꺼져 있습니다. 지금은 예약된 자동 작업이 실행되지 않습니다.';
 if(!running&&o.reason&&o.reason!=='manual_start_required')description+=' 중지 이유: '+(operationReasons[o.reason]??'안전 정책에 따른 중지');
 text('operation',description);
 text('progress-label',p.label??(running?'다음 자동 점검 대기':'자동 점검을 시작하지 않았습니다'));
 text('progress-detail',p.detail??(running?'다음 점검 예정 시각을 기다립니다.':'시작 버튼을 누르면 운영 점검과 공개 자료 확인을 시작합니다.'));
 text('progress-time',fmtDate(p.at));
 const fill=$('progress-fill');fill.style.width=busy?'30%':'0%';fill.classList.toggle('is-busy',busy);
 $('operation-progress').classList.toggle('is-running',busy);
 text('operation-meta','세션 시작 '+fmtDate(o.startedAt)+' · 다음 점검 '+fmtDate(o.nextAt)+' · 마지막 점검 '+fmtDate(o.lastResult?.at??dashboard?.work?.latestCycleAt));
 $('start').disabled=running||busy;$('stop').disabled=!running;
}
const journalKindLabels={started:'운영 시작',cycle_started:'점검 시작',progress:'단계 진행',cycle_completed:'점검 완료',stopped:'운영 중지',interrupted:'비정상 종료 감지'};
const journalStageLabels={staff:'직원 연결 확인',instruction_dependencies:'특별 지시 선행 업무 확인',management:'기존 업무 점검',management_complete:'기존 업무 점검 완료',trend_collection:'공개 트렌드 수집',trend_complete:'트렌드 수집 완료',opportunity_review:'사업 기회 검토',opportunity_complete:'사업 기회 검토 완료',autonomous_intake:'자율 조사 등록 검토',autonomous_complete:'자율 업무 등록 완료',employee_training:'직원 교육 대기열 확인',cycle_ready:'운영 결과 정리',completed:'운영 점검 완료'};
function renderOperationHistory(journal,connected=true){
 const list=$('operation-history-list'),alert=$('operation-history-alert'),status=$('operation-history-status');
 if(!list||!alert||!status)return;
 list.replaceChildren();alert.hidden=true;alert.textContent='';
 if(!connected)text('operation-history-status','마지막 수신 기록 · 연결 복구 필요');
 else if(!journal){text('operation-history-status','저장된 운영 기록이 없습니다.');list.append(empty('새 운영 기록이 시작되면 이곳에 남습니다.'));return;}
 else if(journal.available===false){text('operation-history-status','운영 기록 저장 오류');alert.hidden=false;alert.textContent='운영 기록을 안전하게 저장하지 못해 실행이 중지되었습니다. 포털을 재시작하고 저장 상태를 확인해야 합니다.';}
 else text('operation-history-status','보존 기록 '+(journal.events?.length??0)+'건 · 자동 재개 안 함');
 if(journal?.previousInterrupted){alert.hidden=false;alert.textContent='이전 포털이 비정상 종료된 기록이 있습니다. 미확정 작업은 자동 재실행하지 않습니다. 업무 실행 기록과 대조한 뒤 창립자가 새로 시작해야 합니다.';}
 const events=Array.isArray(journal?.events)?journal.events.slice(-12).reverse():[];
 if(!events.length){list.append(empty('아직 저장된 운영 이력이 없습니다.'));return;}
 for(const event of events){
  const kind=journalKindLabels[event.kind]??'운영 기록',stage=journalStageLabels[event.stage]??event.stage??'',reason=operationReasons[event.reason]??(event.reason==='previous_host_interrupted'?'이전 포털 비정상 종료':event.reason??'');
  const detail=event.kind==='progress'?stage:event.kind==='cycle_completed'?'새 업무 '+(Number.isSafeInteger(event.queued)?event.queued:'확인 불가')+'건 · 미해결 '+(Number.isSafeInteger(event.openIssues)?event.openIssues:'확인 불가')+'건':reason;
  const item=el('li','operation-history-item'+(event.kind==='cycle_completed'?' is-success':['interrupted','stopped'].includes(event.kind)?' is-warning':'')),copy=el('div','operation-history-copy');
  copy.append(el('strong','',kind),el('span','',[stage&&event.kind!=='progress'?stage:'',detail].filter(Boolean).join(' · ')||'세부 정보 없음'));
  const time=el('time','',fmtDate(event.at));if(Number.isSafeInteger(event.at))time.dateTime=new Date(event.at).toISOString();
  item.append(el('span','operation-history-mark'),copy,time);list.append(item);
 }
}
function renderCompanyControl(metrics,o,connected){
 const root=$('company-control-summary'),departments=$('company-department-summary');if(!root||!departments)return;root.replaceChildren();departments.replaceChildren();
 text('company-control-observed',connected?'저장된 업무 기록 기준':'연결 끊김 · 마지막 기록');if(!metrics){root.append(empty('경영 지표 데이터가 없습니다.'));return;}
 const training=metrics.training,gpt=metrics.gpt,dispatch=o?.lastResult?.dispatch;
 for(const [label,value,detail] of [['교육 검증',training.validatedStages+' / '+training.requiredStages,'후보 '+training.candidates+'명 · 검수 대기 '+training.awaitingReview+'명'],['적격 활성 직원',training.qualifiedActive+'명','서비스 직원 제외 · 독립 자격 기준'],['GPT 결과 대기',gpt.prepared+'건','수동 전달 · 실제 API 미연결'],['GPT 검수·승인',gpt.review+gpt.approval+'건','무결성 오류 '+gpt.integrityError+'건'],['최근 로컬 병렬 실행',dispatch?String(dispatch.parallelWorkers??0)+'개 스레드':'기록 없음','실행 결과와 최종 승인은 구분'],['부서 운영',metrics.departments.length+'개','실적은 실제 승인 기록 기준']]){const card=el('article','executive-tile');card.append(el('span','muted',label),el('strong','',value),el('small','muted',detail));root.append(card);}
 if(!metrics.departments.length)departments.append(empty('등록된 부서 업무가 없습니다.'));
 for(const d of metrics.departments){const line=el('article','executive-department');line.append(el('strong','',d.department+' 부서'),el('span','','완료 '+d.completed+' / '+d.total+' · 차단 '+d.blocked+' · 지연 '+d.overdue),el('span','muted','승인 산출물 '+d.acceptedArtifacts+' · 보완 '+d.reworkArtifacts+' · 내부 포인트 '+d.rewardPoints));departments.append(line);}
}
function renderFounderPriority(r,connected){
 const root=$('founder-priority-list');if(!root)return;root.replaceChildren();text('founder-priority-status',connected?'실제 권한 및 기록 기준':'연결 끊김 · 마지막 기록');if(!r){root.append(empty('권한 상태를 확인하지 못했습니다.'));return;}
 const info={assessor_missing:['교육 독립 평가자 필요','검수 대기 '+r.training.pending+'건','/academy'],activator_missing:['직원 활성화 승인자 필요','자격 평가와 활성화는 별개입니다.','/academy'],approver_missing:['최종 승인자 필요','직원 결과의 최종 승인 권한을 확인하세요.','/reviewer'],gpt_transport_disabled:['GPT 무인 연결 미승인','추가 지출 0원 · 수동 전달만 가능','/messenger?portal=1'],business_evidence:['사업 근거 재검토','현재 유효하지 않거나 연결되지 않은 사업 '+(r.business.evidenceBlocked+r.business.unlinked)+'개',null],business_runtime_deferred:['사업 실무 운영 보류','가설 '+r.business.hypotheses+'건 · 검수 대기 '+r.business.awaitingReview+'건 · 승인 대기 '+r.business.awaitingApproval+'건',null]};
 for(const b of r.blockers){const v=info[b.key];if(!v)continue;const card=el('article','founder-priority-item');card.append(el('strong','',v[0]),el('p','muted',v[1]));if(v[2]){const a=el('a','button button-quiet button-small','확인');a.href=v[2];card.append(a);}root.append(card);}
}
function renderExecutionTruth(o,d,connected=true){
 renderFounderPriority(d?.readiness,connected);
 renderCompanyControl(d?.metrics,o,connected);
 const root=$('execution-cards'),work=d?.work??{},employees=d?.employees?.counts??{},activeRuns=work.activeRuns??[],activeEmployees=employees.active??0,running=o?.state==='running',busy=running&&o?.busy;
 const cards=[
  {label:'포털 서버 연결',value:connected?'연결됨':'연결 끊김',detail:connected?'방금 서버 응답을 받았습니다.':'최신 상태를 확인할 수 없습니다.',tone:connected?'good':'bad'},
  {label:'회사 자동 점검',value:busy?'점검 중':running?'켜짐':'중지',detail:busy?(o.progress?.label??'운영 점검 중'):running?'다음 점검을 기다리는 중':'창립자가 시작하기 전까지 실행되지 않습니다.',tone:busy||running?'active':'neutral'},
  {label:'AI 직원 실제 업무',value:activeRuns.length+'건',detail:'실행 기록이 running이고 작업 임대 시간이 유효한 경우만 집계',tone:activeRuns.length?'good':'neutral'},
  {label:'실제 가동 직원',value:activeEmployees+'명',detail:'직원 계정·서비스·유효 권한 기준',tone:activeEmployees?'good':'neutral'}
 ];
 root.replaceChildren();
 for(const item of cards){const card=el('article','execution-card '+item.tone);card.append(el('span','execution-card-label',item.label),el('strong','execution-card-value',item.value),el('span','execution-card-detail',item.detail));root.append(card);}
 const stage=o?.progress??{};
 if(!connected){text('execution-now-title','서버와 연결되지 않았습니다.');text('execution-now-detail','아래에 보이는 정보는 마지막으로 받은 기록일 수 있습니다. 새 실행 상태를 확인하려면 연결을 복구해야 합니다.');text('execution-now-time','마지막 확인 '+fmtDate(d?.observedAt));}
 else if(activeRuns.length){
  text('execution-now-title','AI 직원이 실제 업무 '+activeRuns.length+'건을 수행 중입니다.');
  text('execution-now-detail',activeRuns.map(x=>x.taskTitle+' · '+x.projectTitle).join(' / '));
  text('execution-now-time','최근 실행 갱신 '+fmtDate(activeRuns[0]?.updatedAt));
 }else if(busy){
  text('execution-now-title','회사 운영 점검이 진행 중입니다. 직원 업무 실행은 아닙니다.');
  text('execution-now-detail',(stage.label??'점검 진행 중')+' — '+(stage.detail??'점검 결과를 수집하고 있습니다.')+' 실제 AI 직원 실행 기록은 현재 0건입니다.');
  text('execution-now-time','단계 갱신 '+fmtDate(stage.at));
 }else if(!running){
  text('execution-now-title','현재 자동 점검이 중지되어 있습니다.');
  text('execution-now-detail','AI 직원 실행 기록도 현재 0건입니다. 시작 버튼을 누르기 전에는 백그라운드 업무가 실행되지 않습니다.');
  text('execution-now-time','상태 확인 '+fmtDate(d?.observedAt));
 }else if(activeEmployees===0){
  text('execution-now-title','AI 직원의 실제 업무 실행은 아직 시작할 수 없습니다.');
  text('execution-now-detail','실제 가동 직원은 0명입니다. 현재 회사 자동 점검만 수행할 수 있으며 직원 후보 등록은 실제 업무 실행을 의미하지 않습니다.');
  text('execution-now-time','최근 단계 '+fmtDate(stage.at));
 }else{
  text('execution-now-title','현재 실행 중인 직원 업무가 없습니다.');
  text('execution-now-detail','실제 실행 기록이 없습니다. 다음 운영 점검을 기다리고 있습니다.');
  text('execution-now-time','다음 점검 '+fmtDate(o?.nextAt));
 }
 const groups=[
  {title:'직원 연결 확인',stages:['starting','staff']},
  {title:'기존 업무·우선순위 확인',stages:['management','management_complete']},
  {title:'공개 자료 수집',stages:['trend_collection','trend_complete']},
  {title:'사업 기회 후보 검토',stages:['opportunity_review','opportunity_complete']},
  {title:'자율 조사 업무 등록 검토',stages:['autonomous_intake','autonomous_complete']},
  {title:'직원 교육 대기열 확인',stages:['employee_training']},
  {title:'결과 저장',stages:['cycle_ready','completed']}
 ];
 const steps=$('cycle-steps');steps.replaceChildren();
 const stageIndex={starting:0,staff:0,management:1,management_complete:1,trend_collection:2,trend_complete:2,opportunity_review:3,opportunity_complete:3,autonomous_intake:4,autonomous_complete:4,employee_training:5,cycle_ready:6};
 const current=stageIndex[stage.stage]??-1,phaseComplete=['management_complete','trend_complete','opportunity_complete','autonomous_complete'].includes(stage.stage);
 const completed=!busy&&(stage.stage==='completed'||Boolean(o?.lastResult));
 groups.forEach((group,index)=>{
  const state=busy?(index<current?'done':index===current?(phaseComplete?'done':'current'):'waiting'):completed?'done':'waiting';
  const item=el('li','cycle-step is-'+state),mark=el('span','cycle-step-mark',state==='done'?'✓':state==='current'?'●':String(index+1));
  item.append(mark,el('span','cycle-step-title',group.title),el('span','cycle-step-state',state==='done'?'완료':state==='current'?'진행 중':completed?'완료':'대기'));
  steps.append(item);
 });
 $('execution-overview').classList.toggle('is-stale',!connected);
 text('execution-observed',connected?'실시간 갱신 · '+fmtTime(Date.now()):'연결 끊김 · 마지막 데이터');
 renderOperationHistory(o?.journal,connected);
}
function renderWorkflowSummary(d){
 const root=$('work-flow-summary'),w=d?.work?.counts??{};
 const groups=[
  {label:'대기',value:w.waiting??0,filter:'open',tone:'waiting'},
  {label:'진행 중',value:w.inProgress??0,filter:'in_progress',tone:'active'},
  {label:'검수 · 보완',value:(w.review??0)+(w.rework??0),filter:'review',tone:'review'},
  {label:'막힘',value:w.blocked??0,filter:'blocked',tone:'blocked'},
  {label:'완료',value:w.completed??0,filter:'completed',tone:'done'}
 ];
 root.replaceChildren();
 for(const group of groups){
  const button=el('button','workflow-step '+group.tone),value=el('strong','workflow-value',group.value),label=el('span','workflow-label',group.label);
  button.type='button';button.append(value,label);
  button.addEventListener('click',()=>{setPanel('work');$('task-filter').value=group.filter;taskView='board';renderTasks(latestDashboard);});
  root.append(button);
 }
}
function renderStats(d,company){
 const w=d?.work??{},taskCounts=w.counts??{},r=w.runCounts??{},e=d?.employees?.counts??{};
 $('metrics').replaceChildren(
  stat('직원 실제 실행 중',r.running??0,'유효한 실행 기록(run) 기준'),
  stat('업무 대기',taskCounts.waiting??0,'아직 시작되지 않은 업무'),
  stat('검수 · 보완 필요',(taskCounts.review??0)+(taskCounts.rework??0),'결과 확인 또는 수정이 필요함'),
  stat('완료된 업무',taskCounts.completed??0,'완료 상태로 저장된 업무')
 );
 text('nav-work-count',(taskCounts.waiting??0)+(taskCounts.inProgress??0)+(taskCounts.blocked??0)+(taskCounts.review??0)+(taskCounts.rework??0));
 $('employee-metrics').replaceChildren(
  stat('직원 후보',e.candidates??0,'교육과 자격 확인 단계'),
  stat('자격 확인 완료',e.qualified??0,'검증된 직원 상태'),
  stat('실제 실행 직원',e.active??0,'실제 서비스 실행 상태'),
  stat('업무 권한 연결',e.withTaskGrant??0,'현재 유효한 업무 권한')
 );
 renderWorkflowSummary(d);
}
function renderLiveWork(d,o){
 const root=$('current-work'),runs=d?.work?.activeRuns??[],p=o.progress??[];
 root.replaceChildren();text('live-work-count',runs.length+'건');
 if(runs.length){
  for(const run of runs){const card=el('article','current-work-card');card.append(el('p','current-work-title',run.taskTitle),el('p','current-work-meta',run.projectTitle+' · '+run.taskId),el('span','current-work-state','직원 업무 실행 중 · '+fmtTime(run.updatedAt)));root.append(card);}
 }
 if(o.state==='running'&&o.busy){
  const card=el('article','current-work-card'),title=el('p','current-work-title','운영 점검 단계 · 실제 직원 업무와 구분'),meta=el('p','current-work-meta',(p.label??'운영 점검 진행 중')+' · '+(p.detail??'진행 상황을 확인하고 있습니다.'));card.append(title,meta,el('span','current-work-state','운영 점검 진행 중'));root.append(card);
 }
 if(runs.length||o.state==='running'&&o.busy)return;
 let message='현재 실행 중인 업무가 없습니다.',detail='실행 기록에 등록된 실행 중 작업이 없습니다.';
 if(o.state!=='running'){detail='회사가 중지 상태입니다. 시작 버튼을 누르면 운영 점검을 시작합니다.';}
 else if((d?.employees?.counts?.active??0)===0){detail='실제 업무를 수행할 수 있는 직원이 아직 없습니다. 현재는 운영 점검만 수행할 수 있습니다.';}
 else if(o.busy===false){detail='실행 중인 작업은 없으며 다음 점검을 기다리고 있습니다.';}
 const box=empty(message);box.append(el('p','current-work-meta',detail));root.append(box);
}
function renderAttention(d,c,o){
 const root=$('attention-list'),items=[],w=d?.work?.counts??{},e=d?.employees?.counts??{},security=c?.noGo===true;
 for(const alert of (d?.work?.alerts??[]).slice(0,5)){
  const due=alert.dueDay?' · 마감 '+alert.dueDay:'';
  items.push({title:alert.title+' · '+alert.taskTitle,detail:alert.detail+due,target:'work',taskId:alert.taskId,action:'업무 상세 보기',severity:alert.severity});
 }
 if((e.active??0)===0)items.push({title:'실제로 업무를 수행할 직원이 없습니다',detail:'직원 후보 '+(e.candidates??0)+'명은 아직 교육·자격 확인 단계입니다.',target:'people',action:'직원 상태 보기'});
 if((w.waiting??0)>0)items.push({title:'시작하지 않은 업무 '+w.waiting+'건',detail:'담당자와 실제 실행 권한이 연결됐는지 확인해야 합니다.',target:'work',action:'대기 업무 보기'});
 if((w.blocked??0)>0)items.push({title:'막힌 업무 '+w.blocked+'건',detail:'차단 사유를 확인하고 다음 조치를 정해야 합니다.',target:'work',action:'업무함에서 확인'});
 if((w.review??0)+(w.rework??0)>0)items.push({title:'검수·수정이 필요한 업무 '+((w.review??0)+(w.rework??0))+'건',detail:'검수 결과를 확인하고 보완 여부를 결정해야 합니다.',target:'work',action:'검수 업무 보기'});
 if((c?.openIssues??0)>0)items.push({title:'확인이 필요한 시스템 문제 '+c.openIssues+'건',detail:'직원 자격, 업무 권한, 검수 또는 운영 안전장치 관련 항목입니다.',target:'system',action:'시스템 상태 보기'});
 if((d?.work?.runCounts?.staleRunning??0)>0)items.push({title:'만료된 실행 기록 '+d.work.runCounts.staleRunning+'건',detail:'임대 시간이 만료되었거나 업무 버전이 변경되어 현재 실행 중으로 계산하지 않는 기록입니다.',target:'work',action:'업무 기록 보기'});
 if((d?.work?.runCounts?.unknownOutcome??0)>0)items.push({title:'결과 불명 실행 '+d.work.runCounts.unknownOutcome+'건',detail:'실행 결과를 확인하기 전에는 재실행하지 않습니다.',target:'work',action:'업무 기록 보기',severity:'high'});
 if((d?.work?.runCounts?.resultReady??0)>0)items.push({title:'생성된 실행 결과 '+d.work.runCounts.resultReady+'건',detail:'결과가 생성되었지만 완료 승인과는 별개입니다.',target:'work',action:'업무 기록 보기'});
 if(security)items.push({title:'외부 AI 실행과 제출은 아직 잠겨 있습니다',detail:'모델 호출, 외부 제출, 결제와 운영 변경은 별도 승인 전까지 차단됩니다.',target:'system',action:'안전 상태 보기'});
 if(o.state!=='running')items.push({title:'자동 점검이 꺼져 있습니다',detail:'시작 버튼을 누르기 전까지 주기 점검과 공개 자료 수집은 실행되지 않습니다.',target:'dashboard',action:'대시보드로 돌아가기'});
 root.replaceChildren();text('attention-count',items.length+'건');
 if(!items.length){root.append(empty('지금 확인할 문제가 없습니다.'));return;}
 for(const entry of items){
  const item=el('article','attention-item'),mark=el('span','attention-mark',entry.severity==='info'?'·':'!'),body=el('div','attention-copy');
  body.append(el('strong','',entry.title),el('p','',entry.detail));
  const action=el('button','button button-quiet button-small',entry.action);action.type='button';action.addEventListener('click',()=>{setPanel(entry.target);if(entry.taskId)openTaskDetail(entry.taskId);});
  body.append(action);item.append(mark,body);root.append(item);
 }
}
function renderActivity(rows){
 const root=$('activity-list');root.replaceChildren();
 if(!rows?.length){root.append(empty('저장된 활동 기록이 아직 없습니다.'));return;}
 for(const row of rows){const item=el('article','activity-item'),marker=el('span','activity-marker'+(row.status==='warning'?' warning':'')),body=el('div');body.append(el('div','activity-title',row.title),el('div','activity-detail',row.detail));item.append(marker,body,el('time','activity-time',fmtDate(row.at)));root.append(item);}
}
function renderActivityAudit(){
 const root=$('activity-audit-list'),rows=latestDashboard?.activity??[],period=$('activity-period').value,type=$('activity-type').value,query=$('activity-search').value.trim().toLocaleLowerCase('ko');
 const span=period==='24h'?86400000:period==='7d'?7*86400000:period==='30d'?30*86400000:null,cutoff=span===null?null:Date.now()-span;
 const filtered=rows.filter(row=>(cutoff===null||row.at>=cutoff)&&(type==='all'||row.type===type)&&(!query||(row.title+' '+row.detail+' '+(activityTypeLabels[row.type]??row.type)).toLocaleLowerCase('ko').includes(query)));
 text('activity-audit-count',filtered.length+'건');root.replaceChildren();
 if(!filtered.length){root.append(empty(rows.length?'선택한 조건에 맞는 활동 기록이 없습니다.':'저장된 활동 기록이 아직 없습니다.'));return;}
 for(const row of filtered){const item=el('article','activity-item'),marker=el('span','activity-marker'+(row.status==='warning'?' warning':'')),body=el('div');body.append(el('div','activity-title',row.title),el('div','activity-detail',(activityTypeLabels[row.type]??'기타')+' · '+row.detail));item.append(marker,body,el('time','activity-time',fmtDate(row.at)));root.append(item);}
}
function taskMatchesFilter(task,filter,department='all',assignment='all'){
 if(filter!=='all'&&(filter==='review'?task.status!=='in_review'&&task.status!=='rework':task.status!==filter))return false;
 if(department!=='all'&&(task.department??'').slice(0,1)!==department)return false;
 if(assignment==='granted'&&!task.hasActiveGrant)return false;
 if(assignment==='unassigned'&&task.hasActiveGrant)return false;
 return true;
}
function renderTaskBoard(rows,filter,department,assignment){
 const root=$('task-board');root.replaceChildren();
 const groups=[
  {title:'대기',states:['open'],tone:'waiting'},
  {title:'진행 중',states:['in_progress'],tone:'active'},
  {title:'검수 · 보완',states:['in_review','rework'],tone:'review'},
  {title:'막힘',states:['blocked'],tone:'blocked'},
  {title:'완료',states:['completed'],tone:'done'},
  {title:'취소',states:['cancelled'],tone:'cancelled'}
 ];
 for(const group of groups){
  const items=rows.filter(task=>group.states.includes(task.status)&&taskMatchesFilter(task,filter,department,assignment)),column=el('section','board-column '+group.tone),head=el('div','board-column-head'),cards=el('div','board-cards');
  column.setAttribute('aria-label',group.title+' 업무');head.append(el('h4','',group.title),el('span','board-count',items.length));column.append(head);
  if(!items.length)cards.append(el('div','board-empty','없음'));
  for(const task of items){
   const card=el('button','board-card');card.type='button';card.setAttribute('aria-label',task.title+' 업무 상세 보기');
   card.append(el('strong','board-card-title',task.title),el('span','board-card-project',task.projectTitle),el('span','board-card-meta',task.roleSlot+' · '+(task.hasActiveGrant?'업무 권한 연결':'담당자·권한 확인 전')),el('span','board-card-id',task.id));
   card.addEventListener('click',()=>openTaskDetail(task.id));cards.append(card);
  }
  column.append(cards);root.append(column);
 }
}
function renderTaskSchedule(rows){
 const root=$('task-schedule');root.replaceChildren();const kstNow=Date.now()+9*3600000,today=new Date(kstNow).toISOString().slice(0,10),soon=new Date(kstNow+2*86400000).toISOString().slice(0,10),groups=new Map();
 for(const task of rows){const key=/^\d{4}-\d{2}-\d{2}$/.test(task.dueDay??'')?task.dueDay:'undated';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(task);}
 const keys=[...groups.keys()].sort((a,b)=>a==='undated'?1:b==='undated'?-1:a.localeCompare(b));
 if(!keys.length){root.append(empty('일정에 표시할 업무가 없습니다.'));return;}
 for(const key of keys){const tasks=groups.get(key).sort((a,b)=>a.title.localeCompare(b.title,'ko')),section=el('section','schedule-day'),head=el('div','schedule-day-head'),body=el('div','schedule-day-tasks'),label=key==='undated'?'마감일 미정':key===today?'오늘 · '+key:key<today?(tasks.some(x=>!['completed','cancelled'].includes(x.status))?'마감 초과 · '+key:'지난 일정 · '+key):key<=soon?'마감 임박 · '+key:key;head.append(el('strong','',label),el('span','schedule-day-count',tasks.length+'건'));section.append(head);for(const task of tasks){const row=el('button','schedule-task-row');row.type='button';row.append(el('span','schedule-task-title',task.title),el('span','schedule-task-meta',task.projectTitle+' · '+task.roleSlot+' · '+task.statusLabel),el('span','schedule-task-date',task.hasActiveGrant?'권한 연결':'미배정'));row.addEventListener('click',()=>openTaskDetail(task.id));body.append(row);}section.append(body);root.append(section);}
}
function renderTasks(d){
 const root=$('task-list'),filter=$('task-filter').value,department=$('task-department-filter').value,assignment=$('task-assignment-filter').value,all=d?.work?.tasks??[],rows=all.filter(x=>taskMatchesFilter(x,filter,department,assignment));
 root.replaceChildren();text('task-list-count',rows.length+'건');
 if(!rows.length)root.append(empty(filter==='all'?'등록된 업무가 없습니다.':'이 상태에 해당하는 업무가 없습니다.'));
 for(const task of rows){
  const row=el('button','task-row'),body=el('div'),right=el('div','task-right');row.type='button';row.setAttribute('aria-label',task.title+' 업무 상세 보기');
  body.append(el('div','task-title',task.title),el('div','task-meta',task.projectTitle+' · '+task.roleSlot+' · '+(task.hasActiveGrant?'업무 권한 연결됨':'담당자·권한 확인 전')+' · '+task.id));
  right.append(tag(task.statusLabel,taskStateClass[task.status]??'open'),el('div','task-meta','최근 변경 '+fmtDate(task.updatedAt)));
  row.append(body,right);row.addEventListener('click',()=>openTaskDetail(task.id));root.append(row);
 }
 renderTaskBoard(all,filter,department,assignment);renderTaskSchedule(rows);
 root.hidden=taskView!=='list';$('task-board').hidden=taskView!=='board';$('task-schedule').hidden=taskView!=='schedule';
 $('task-view-list').classList.toggle('is-active',taskView==='list');$('task-view-board').classList.toggle('is-active',taskView==='board');$('task-view-schedule').classList.toggle('is-active',taskView==='schedule');
 $('task-view-list').setAttribute('aria-pressed',String(taskView==='list'));$('task-view-board').setAttribute('aria-pressed',String(taskView==='board'));$('task-view-schedule').setAttribute('aria-pressed',String(taskView==='schedule'));
}
const calendarKindLabels={application_deadline:'접수 마감',result:'결과 발표',finalist_event:'본선 행사',presentation_deadline:'발표자료 마감',briefing:'설명회',travel:'이동',internal_deadline:'내부 마감',milestone:'프로젝트 마일스톤',meeting:'회의',other:'기타'};
const calendarStatusLabels={tentative:'확인 필요',confirmed:'확정',cancelled:'취소'};
function calendarWhen(event){
 if(event.dateKind==='unknown')return '날짜 미정';
 if(event.dateKind==='day')return event.start===event.end?event.start:event.start+' ~ '+event.end;
 const fmt=value=>new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'}).format(new Date(value));
 return !event.end||event.start===event.end?fmt(event.start):fmt(event.start)+' ~ '+fmt(event.end);
}
function calendarMatches(event){
 const status=$('calendar-status-filter').value,query=$('calendar-search').value.trim().toLocaleLowerCase('ko');
 if(status!=='all'&&event.status!==status)return false;
 const project=calendarData?.projects?.find(x=>x.id===event.projectId)?.title??event.projectId??'';
 return !query||(event.title+' '+project+' '+(calendarKindLabels[event.kind]??event.kind)).toLocaleLowerCase('ko').includes(query);
}
function calendarEventCard(event){
 const card=el('article','calendar-event-card'),head=el('div','calendar-event-head'),body=el('div','calendar-event-body'),status=tag(calendarStatusLabels[event.status]??event.status,event.status==='confirmed'?'completed':event.status==='cancelled'?'cancelled':'open');
 head.append(el('strong','',event.title),status);body.append(el('p','calendar-event-when',calendarWhen(event)),el('p','calendar-event-meta',(calendarData?.projects?.find(x=>x.id===event.projectId)?.title??event.projectId)+' · '+(calendarKindLabels[event.kind]??event.kind)));
 if(event.condition==='finalist')body.append(el('p','calendar-event-note','본선 진출 시 진행되는 조건부 일정'));
 if(event.supersededByApprovedBrief)body.append(el('p','calendar-event-note','이전 포털 잠정 기록 · 승인된 공고 계획의 마감을 우선 표시합니다.'));
 if(event.origin==='contest_brief')body.append(el('p','calendar-event-note','검수·승인된 공고 계획에서 연결 · 자동 사실 확인은 아님'));
 if(event.venue)body.append(el('p','calendar-event-note','장소: '+event.venue));
 if(event.travelNote)body.append(el('p','calendar-event-note','이동: '+event.travelNote));
 if(event.sourceUrl){const a=el('a','calendar-source-link','원문 출처 열기');a.href=safeHttps(event.sourceUrl)??'#';a.target='_blank';a.rel='noopener noreferrer';if(!safeHttps(event.sourceUrl))a.removeAttribute('href');body.append(a);}
 for(const ref of event.sourceReferences??[]){const a=el('a','calendar-source-link','검수 출처 '+ref.sourceId);a.href=safeHttps(ref.sourceUrl)??'#';a.target='_blank';a.rel='noopener noreferrer';if(!safeHttps(ref.sourceUrl))a.removeAttribute('href');body.append(a);}
 const actions=el('div','calendar-event-actions');
 if(event.origin==='task'){
  const open=el('button','button button-quiet button-small','업무 상세 보기');open.type='button';open.addEventListener('click',()=>openTaskDetail(event.id));actions.append(open);
 }else{
  const project=el('button','button button-quiet button-small','프로젝트 상세');project.type='button';project.addEventListener('click',()=>openProjectDetail(event.projectId));actions.append(project);
  if(!event.origin){const edit=el('button','button button-quiet button-small','수정');edit.type='button';edit.addEventListener('click',()=>editCalendarEvent(event));const history=el('button','button button-quiet button-small','변경 이력');history.type='button';history.addEventListener('click',()=>loadCalendarHistory(event));actions.append(edit,history);}
 }
 card.append(head,body,actions);return card;
}
function renderCalendar(){
 const data=calendarData;if(!data)return;
 const [year,month]=currentCalendarMonth.split('-').map(Number),first=new Date(Date.UTC(year,month-1,1)),days=new Date(Date.UTC(year,month,0)).getUTCDate(),events=(data.events??[]).filter(calendarMatches);
 text('calendar-month',year+'년 '+month+'월');text('calendar-count',events.length+'건');
 const grid=$('calendar-grid');grid.replaceChildren();
 for(const label of ['일','월','화','수','목','금','토'])grid.append(el('div','calendar-weekday',label));
 for(let i=0;i<first.getUTCDay();i++)grid.append(el('div','calendar-day is-blank'));
 for(let day=1;day<=days;day++){
  const date=currentCalendarMonth+'-'+String(day).padStart(2,'0'),cell=el('div','calendar-day'),number=el('span','calendar-day-number',day);
  cell.append(number);
  const onDay=events.filter(e=>e.startDay&&e.endDay&&e.startDay<=date&&e.endDay>=date);
  for(const event of onDay.slice(0,3)){const chip=el('div','calendar-chip '+(event.status==='confirmed'?'is-confirmed':event.status==='cancelled'?'is-cancelled':'is-tentative'),event.title);chip.title=event.title+' · '+calendarWhen(event);cell.append(chip);}
  if(onDay.length>3)cell.append(el('span','calendar-more','+'+(onDay.length-3)+'건'));
  grid.append(cell);
 }
 const pending=events.filter(e=>e.status!=='cancelled'&&(e.dateKind==='unknown'||e.status==='tentative')).sort((a,b)=>(a.startDay??'9999').localeCompare(b.startDay??'9999'));
 const dated=events.filter(e=>e.dateKind!=='unknown').sort((a,b)=>(a.startDay??'9999').localeCompare(b.startDay??'9999')||a.title.localeCompare(b.title,'ko'));
 text('calendar-pending-count',pending.length+'건');
 const pendingRoot=$('calendar-pending');pendingRoot.replaceChildren();if(!pending.length)pendingRoot.append(empty('확인이 필요한 일정이 없습니다.'));
 for(const event of pending)pendingRoot.append(calendarEventCard(event));
 const eventsRoot=$('calendar-events');eventsRoot.replaceChildren();if(!dated.length)eventsRoot.append(empty('이번 달 일정이 없습니다.'));
 for(const event of dated)eventsRoot.append(calendarEventCard(event));
}
async function loadCalendar(){
 if(role!=='admin')return;const request=++calendarRequest,g=generation,button=$('calendar-refresh');button.disabled=true;text('calendar-status','일정을 불러오고 있습니다.');
 try{const data=await api('calendar?month='+encodeURIComponent(currentCalendarMonth));if(g!==generation||request!==calendarRequest)return;calendarData=data;
  const select=$('calendar-project'),selected=select.value;select.replaceChildren();select.append(Object.assign(el('option','','프로젝트를 선택하세요'),{value:''}));
  for(const project of data.projects??[]){const option=el('option','',project.title+' · '+project.id+' · '+project.status);option.value=project.id;select.append(option);}
  if(selected&&[...select.options].some(x=>x.value===selected))select.value=selected;
  renderCalendar();text('calendar-status','갱신 완료 · 공식 승인 일정, 업무 마감과 등록 일정을 구분해 표시합니다.');
 }catch(error){if(g===generation&&request===calendarRequest)text('calendar-status','일정을 불러오지 못했습니다. '+error.message);}
 finally{if(g===generation&&request===calendarRequest)button.disabled=false;}
}
function calendarPreviewCard(event,projects){
 const card=el('article','calendar-preview-event'),head=el('div','calendar-event-head'),body=el('div','calendar-event-body'),status=tag(calendarStatusLabels[event.status]??event.status,event.status==='confirmed'?'completed':'open');
 head.append(el('strong','',event.title),status);body.append(el('p','calendar-event-when',event.dateKind==='unknown'?'날짜 미정':calendarWhen(event)),el('p','calendar-event-meta',(projects.get(event.projectId)?.title??event.projectId)+' · '+(calendarKindLabels[event.kind]??event.kind)));
 if(event.condition==='finalist')body.append(el('p','calendar-event-note','본선 진출 시 진행되는 조건부 일정'));
 if(event.supersededByApprovedBrief)body.append(el('p','calendar-event-note','승인된 공고 계획의 마감과 함께 확인 필요'));
 const actions=el('div','calendar-event-actions'),open=el('button','button button-quiet button-small',event.origin==='task'?'업무 상세':'프로젝트 상세');open.type='button';open.addEventListener('click',()=>event.origin==='task'?openTaskDetail(event.id):openProjectDetail(event.projectId));actions.append(open);
 if(event.sourceUrl){const link=el('a','calendar-source-link','원문');link.href=safeHttps(event.sourceUrl)??'#';if(!safeHttps(event.sourceUrl))link.removeAttribute('href');link.target='_blank';link.rel='noopener noreferrer';actions.append(link);}
 card.append(head,body,actions);return card;
}
async function loadCalendarPreview(){
 if(role!=='admin')return;const request=++calendarPreviewRequest,g=generation,today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),through=new Date(Date.parse(today+'T00:00:00Z')+14*86400000).toISOString().slice(0,10),months=[...new Set([today.slice(0,7),through.slice(0,7)])];
 try{
  const responses=await Promise.all(months.map(month=>api('calendar?month='+encodeURIComponent(month))));if(g!==generation||request!==calendarPreviewRequest)return;
  const projects=new Map(responses.flatMap(x=>x.projects??[]).map(x=>[x.id,x])),events=[...new Map(responses.flatMap(x=>x.events??[]).map(x=>[x.id,x])).values()].filter(x=>x.status!=='cancelled');
  const inWindow=x=>Boolean(x.startDay&&x.endDay&&x.endDay>=today&&x.startDay<=through);
  const upcoming=events.filter(x=>x.status==='confirmed'&&x.dateKind!=='unknown'&&inWindow(x)).sort((a,b)=>a.startDay.localeCompare(b.startDay)||a.title.localeCompare(b.title,'ko'));
  const pending=events.filter(x=>x.status==='tentative'&&(x.dateKind==='unknown'||inWindow(x))).sort((a,b)=>(a.startDay??'9999').localeCompare(b.startDay??'9999'));
  const upcomingRoot=$('dashboard-calendar-upcoming'),pendingRoot=$('dashboard-calendar-pending');upcomingRoot.replaceChildren();pendingRoot.replaceChildren();
  if(!upcoming.length)upcomingRoot.append(empty('14일 이내 확정된 일정이 없습니다.'));
  if(!pending.length)pendingRoot.append(empty('확인 대기 일정이 없습니다.'));
  for(const event of upcoming.slice(0,6))upcomingRoot.append(calendarPreviewCard(event,projects));
  for(const event of pending.slice(0,6))pendingRoot.append(calendarPreviewCard(event,projects));
  text('dashboard-calendar-count',(upcoming.length+pending.length)+'건');text('dashboard-calendar-pending-count',pending.length+'건');
 }catch(error){if(g===generation&&request===calendarPreviewRequest){$('dashboard-calendar-upcoming').replaceChildren(empty('일정을 확인하지 못했습니다.'));$('dashboard-calendar-pending').replaceChildren(empty(error.message));text('dashboard-calendar-count','확인 불가');}}
}
function setCalendarDateMode(){
 const fields=$('calendar-form').elements,unknown=fields.dateKind.value==='unknown',timed=fields.dateKind.value==='time';
 for(const name of ['start','end']){fields[name].type=timed?'datetime-local':'date';fields[name].disabled=unknown;}
 fields.start.required=!unknown;
}
function editCalendarEvent(event=null){
 const form=$('calendar-form'),fields=form.elements;calendarSelection=event;form.reset();
 fields.status.value='tentative';fields.condition.value='none';fields.attendance.value='not_required';fields.dateKind.value='unknown';fields.sourceType.value='portal';
 if(event){
  for(const name of ['projectId','title','kind','dateKind','sourceType','sourceUrl','condition','attendance','status','evidence','resultEvidence','venue','travelNote','notes'])fields[name].value=event[name]??'';
  setCalendarDateMode();fields.start.value=event.start?(event.dateKind==='time'?new Date(Date.parse(event.start)+9*3600000).toISOString().slice(0,16):event.start):'';
  fields.end.value=event.end?(event.dateKind==='time'?new Date(Date.parse(event.end)+9*3600000).toISOString().slice(0,16):event.end):'';
  fields.checkedAt.value=event.checkedAt?new Date(Date.parse(event.checkedAt)+9*3600000).toISOString().slice(0,16):'';
 }else setCalendarDateMode();
 $('calendar-editor').open=true;text('calendar-editor-summary',event?'일정 수정 · v'+event.version:'새 일정 등록');text('calendar-form-status','');$('calendar-save').textContent=event?'변경 저장':'일정 저장';
 $('calendar-editor').scrollIntoView({behavior:'smooth',block:'center'});fields.title.focus();
}
async function loadCalendarHistory(event){
 const root=$('calendar-history');root.replaceChildren(empty('일정 변경 이력을 불러오고 있습니다.'));
 try{const data=await api('calendar/'+encodeURIComponent(event.id)+'/history');root.replaceChildren(el('h4','',event.title+' · 변경 이력'));
  if(!data.history?.length)root.append(empty('변경 이력이 없습니다.'));
  for(const entry of data.history){const item=el('article','calendar-history-row'),when=entry.data.dateKind==='unknown'?'날짜 미정':entry.data.start;item.append(el('strong','', 'v'+entry.version+' · '+(calendarStatusLabels[entry.data.status]??entry.data.status)),el('span','',entry.actor+' · '+fmtDate(entry.at)),el('p','',when+' · '+entry.data.title));root.append(item);}
 }catch(error){root.replaceChildren(el('p','calendar-form-status',error.message));}
}
async function saveCalendarEvent(event){
 const before=calendarSelection,button=$('calendar-save'),fields=$('calendar-form').elements;
 if(!fields.projectId.value){text('calendar-form-status','프로젝트를 선택해 주세요.');fields.projectId.focus();return;}
 const value={};for(const name of ['projectId','title','kind','dateKind','sourceType','condition','attendance','status'])value[name]=fields[name].value;
 for(const name of ['sourceUrl','evidence','resultEvidence','venue','travelNote','notes'])value[name]=fields[name].value.trim()||null;
 value.checkedAt=fields.checkedAt.value?fields.checkedAt.value+':00+09:00':null;
 for(const name of ['start','end'])value[name]=value.dateKind==='unknown'||!fields[name].value?null:fields[name].value+(value.dateKind==='time'?':00+09:00':'');
 button.disabled=true;text('calendar-form-status','일정을 저장하고 변경 이력을 기록하고 있습니다.');
 try{const result=await api('calendar'+(before?'/'+encodeURIComponent(before.id):''),before?'PUT':'POST',secret,before?{expectedVersion:before.version,event:value}:value);
  calendarSelection=null;$('calendar-editor').open=false;text('calendar-editor-summary','새 일정 등록');text('calendar-form-status','');$('calendar-form').reset();await loadCalendar();if(result.id)await loadCalendarHistory(result);
  text('calendar-status',before?'일정을 수정했습니다.':'일정을 등록했습니다.');
 }catch(error){text('calendar-form-status','저장하지 못했습니다. '+error.message);}
 finally{button.disabled=false;}
}
async function openTaskDetail(taskId){
 const request=++detailRequest,g=generation,dialog=$('task-detail-dialog');currentTaskDetail=null;$('task-review-handoff-section').hidden=true;$('task-review-handoff-content').textContent='';$('task-review-handoff-copy').disabled=true;text('task-review-handoff-status','');$('task-detail-review-actions').hidden=true;$('task-detail-transition-section').hidden=true;text('task-transition-status','');$('task-transition-reason').value='';$('task-transition-evidence').value='';$('task-detail-assignment-section').hidden=true;$('task-grant-controls').hidden=true;$('task-grant-bulk-section').hidden=true;$('task-grant-bulk-list').replaceChildren();$('task-grant-revoke').hidden=true;text('task-grant-status','');$('task-grant-evidence').value='';text('task-review-status','');$('task-review-reason').value='';text('task-detail-title','업무 상세');text('task-detail-subtitle',taskId);text('task-detail-description','업무 내용을 불러오고 있습니다.');text('task-detail-acceptance','');$('task-detail-facts').replaceChildren();$('task-detail-runs').replaceChildren(empty('실행 기록을 불러오고 있습니다.'));$('task-detail-events').replaceChildren();$('task-detail-history').replaceChildren(empty('업무 변경 이력을 불러오고 있습니다.'));
 if(!dialog.open)dialog.showModal();
 try{
  const d=await api('tasks/'+encodeURIComponent(taskId));if(g!==generation||request!==detailRequest)return;currentTaskDetail=d;text('task-detail-title',d.title);text('task-detail-subtitle',d.projectTitle+' · '+d.projectKind+' · '+d.id);
  const facts=$('task-detail-facts');facts.replaceChildren(tag(d.statusLabel,taskStateClass[d.status]??'open'),miniStat('담당 직무',d.roleSlot),miniStat('실행 권한',d.hasActiveGrant?'연결됨':'미연결'),miniStat('실제 직원 상태',!d.hasActiveGrant?'미배정':d.assignedEmployeeActive?'가동 중':'비활성'),miniStat('마감일',d.dueDay??'미정'),miniStat('최근 변경',fmtDate(d.updatedAt)));
  text('task-detail-description',d.description||'업무 설명이 등록되지 않았습니다.');
  text('task-detail-acceptance',d.acceptance||'완료 기준이 등록되지 않았습니다.');
  const show=(section,id,value)=>{const node=$(section);node.hidden=!value;text(id,value||'');};
  show('task-detail-block-section','task-detail-block',d.blockReason);
  show('task-detail-evidence-section','task-detail-evidence',d.evidence);
  const review=d.review?(d.review.decision==='pass'?'검수 통과':'보완 요청')+' · '+(d.review.reason||'사유 미기록')+' · '+fmtDate(d.review.at):'';
  show('task-detail-review-section','task-detail-review',review);
  const transitionSection=$('task-detail-transition-section'),transitionSelect=$('task-transition-target');transitionSelect.replaceChildren();const noTransition=el('option','','변경할 상태를 선택하세요');noTransition.value='';transitionSelect.append(noTransition);for(const target of d.allowedTransitions??[]){const option=el('option','',taskTransitionLabels[target]??taskStates[target]??target);option.value=target;transitionSelect.append(option);}transitionSection.hidden=!d.canTransition||!d.allowedTransitions?.length;$('task-transition-submit').disabled=transitionSection.hidden;
  const assignmentSection=$('task-detail-assignment-section'),assignmentEligible=d.canGrant||d.activeGrant||['open','in_progress','rework'].includes(d.status);assignmentSection.hidden=!assignmentEligible;$('task-project-chat').href='/messenger?portal=1&projectId='+encodeURIComponent(d.projectId);const candidates=Array.isArray(d.candidateEmployees)?d.candidateEmployees:[],employeeSelect=$('task-grant-employee');employeeSelect.replaceChildren();const emptyOption=el('option','','적격 직원을 선택하세요');emptyOption.value='';employeeSelect.append(emptyOption);for(const candidate of candidates){const option=el('option','',candidate.employeeId+' · '+candidate.roleSlot);option.value=candidate.employeeId;employeeSelect.append(option);} $('task-grant-controls').hidden=!d.canGrant;$('task-grant-submit').disabled=!d.canGrant||candidates.length===0;$('task-grant-revoke').hidden=!d.canRevoke;$('task-grant-revoke').disabled=false;$('task-grant-bulk-submit').disabled=false;const bulkCandidates=Array.isArray(d.bulkGrantCandidates)?d.bulkGrantCandidates:[],bulkSection=$('task-grant-bulk-section'),bulkList=$('task-grant-bulk-list');bulkList.replaceChildren();bulkSection.hidden=!d.canGrant||bulkCandidates.length===0;for(const candidate of bulkCandidates){const label=el('label','bulk-grant-option'),checkbox=el('input');checkbox.type='checkbox';checkbox.value=candidate.id;checkbox.dataset.version=String(candidate.version);label.append(checkbox,el('span','',candidate.title+' · '+candidate.status+' · v'+candidate.version+(candidate.dueDay?' · '+candidate.dueDay:'')));bulkList.append(label);}const grant=d.activeGrant;text('task-assignment-current',grant?'현재 배정: '+grant.employeeId+' · '+grant.roleSlot+' · 권한 만료 '+fmtDate(grant.expiresAt):candidates.length?'배정 가능한 적격 직원 '+candidates.length+'명 · 권한은 이 업무에만 적용됩니다.':'현재 직무에 맞는 적격 직원이 없습니다.');text('task-grant-status','');
  const reviewActions=$('task-detail-review-actions');reviewActions.hidden=!d.canReview;$('task-review-pass').disabled=!d.canApprove;$('task-review-rework').disabled=!d.canRequestRework;$('task-review-reason').value='';text('task-review-status','');text('task-review-guidance',d.reviewBlockers?.length?'전용 검수 경로가 필요한 항목이 있어 일반 승인할 수 없습니다. 보완 요청만 가능합니다. 제한: '+d.reviewBlockers.join(' · '):'제출된 결과와 완료 기준을 확인한 뒤 독립 검수 의견을 남겨 주세요.');const handoff=d.reviewHandoff?.markdown,handoffSection=$('task-review-handoff-section');handoffSection.hidden=typeof handoff!=='string'||!handoff;$('task-review-handoff-content').textContent=handoff??'';$('task-review-handoff-copy').disabled=handoffSection.hidden;text('task-review-handoff-status','');
  const runs=$('task-detail-runs');runs.replaceChildren();
  if(!d.runs?.length)runs.append(empty('실제 실행 기록이 없습니다. 업무 등록이나 대기 상태만으로 실행했다고 표시하지 않습니다.'));
  else for(const run of d.runs){const item=el('article','task-run-row'+(run.leaseExpired||run.versionStale?' is-stale':''));item.append(el('strong','',run.statusLabel),el('span','',run.id+' · 시도 '+run.attempts+'회 · '+fmtDate(run.updatedAt)));runs.append(item);}
  const events=$('task-detail-events');events.replaceChildren();
  if(!d.events?.length)events.append(empty('저장된 직원 실행 이벤트가 없습니다.'));
  else for(const event of d.events){const item=el('article','task-event-row');item.append(el('strong','',event.label),el('time','',fmtDate(event.at)));if(event.detail)item.append(el('p','',event.detail));events.append(item);}
  const history=$('task-detail-history');history.replaceChildren();
  if(!d.history?.length)history.append(empty('업무 변경 이력이 없습니다.'));
  else for(const entry of d.history){const item=el('article','task-history-row');item.append(el('strong','',entry.summary+' · v'+entry.version),el('span','',entry.title+' · '+entry.statusLabel+' · '+entry.roleSlot),el('time','',fmtDate(entry.at)));history.append(item);}
 }catch(e){if(g===generation&&request===detailRequest)text('task-detail-description','상세 정보를 불러오지 못했습니다. '+e.message);}
}
async function submitTaskGrant(){
 const d=currentTaskDetail;if(role!=='admin'||!d?.canGrant)return;const employeeId=$('task-grant-employee').value,evidence=$('task-grant-evidence').value.trim(),duration=Number($('task-grant-duration').value);
 if(!d.candidateEmployees?.some(x=>x.employeeId===employeeId)){text('task-grant-status','배정 가능한 직원을 선택해 주세요.');return;}
 if(evidence.length<20){text('task-grant-status','업무 범위와 배정 사유를 20자 이상 작성해 주세요.');$('task-grant-evidence').focus();return;}
 if(![3600000,14400000,43200000,86400000].includes(duration)){text('task-grant-status','허용되지 않은 권한 유효 기간입니다.');return;}
 const g=generation,request=detailRequest,button=$('task-grant-submit');button.disabled=true;text('task-grant-status','직원 자격과 업무 버전을 확인하고 권한을 부여하고 있습니다.');
 try{const result=await api('tasks/'+encodeURIComponent(d.id)+'/grants','POST',secret,{employeeId,expectedVersion:d.version,expiresAt:Date.now()+duration,evidence});if(g!==generation||request!==detailRequest)return;await openTaskDetail(d.id);const dashboard=await api('admin');if(g===generation){renderAdmin(dashboard);text('task-grant-status','업무 권한 부여 완료 · '+result.id+' · 만료 '+fmtDate(result.expiresAt));}}
 catch(error){if(g===generation&&request===detailRequest){text('task-grant-status','권한을 부여하지 못했습니다. '+error.message);button.disabled=false;}}
}
async function submitBulkTaskGrant(){
 const d=currentTaskDetail;if(role!=='admin'||!d?.canGrant)return;
 const employeeId=$('task-grant-employee').value,evidence=$('task-grant-evidence').value.trim(),duration=Number($('task-grant-duration').value),selected=[...$('task-grant-bulk-list').querySelectorAll('input[type="checkbox"]:checked')];
 const taskIds=[d.id,...selected.map(x=>x.value)];
 if(!d.candidateEmployees?.some(x=>x.employeeId===employeeId)){text('task-grant-status','배정 가능한 직원을 선택해 주세요.');return;}
 if(taskIds.length<2){text('task-grant-status','현재 업무 외에 함께 배정할 업무를 하나 이상 선택해 주세요.');return;}
 if(taskIds.length>5){text('task-grant-status','한 번에 최대 5개 업무까지 배정할 수 있습니다.');return;}
 if(evidence.length<20){text('task-grant-status','업무 범위와 배정 사유를 20자 이상 작성해 주세요.');$('task-grant-evidence').focus();return;}
 if(![3600000,14400000,43200000,86400000].includes(duration)){text('task-grant-status','허용되지 않은 권한 유효 기간입니다.');return;}
 const expectedVersions={[d.id]:d.version};for(const item of selected)expectedVersions[item.value]=Number(item.dataset.version);
 const labels=[d.title,...selected.map(item=>d.bulkGrantCandidates.find(x=>x.id===item.value)?.title??item.value)];
 if(!window.confirm('같은 직무의 업무 '+taskIds.length+'건을 '+employeeId+'에게 배정할까요?\n\n'+labels.join('\n')+'\n\n각 업무는 별도의 task-scoped 권한으로 등록됩니다.'))return;
 const g=generation,request=detailRequest,button=$('task-grant-bulk-submit');button.disabled=true;text('task-grant-status','선택한 업무의 직무·버전·프로젝트 권한을 일괄 검증하고 있습니다.');
 try{const result=await api('grants/bulk','POST',secret,{employeeId,taskIds,expectedVersions,expiresAt:Date.now()+duration,evidence});if(g!==generation||request!==detailRequest)return;await openTaskDetail(d.id);const dashboard=await api('admin');if(g===generation){renderAdmin(dashboard);text('task-grant-status','일괄 배정 완료 · '+result.grantedCount+'건 · 프로젝트 대화방 연결 완료 · 만료 '+fmtDate(result.expiresAt));}}
 catch(error){if(g===generation&&request===detailRequest){text('task-grant-status','일괄 배정하지 못했습니다. '+error.message);button.disabled=false;}}
}
async function revokeTaskGrant(){
 const d=currentTaskDetail;if(role!=='admin'||!d?.activeGrant||!d.canRevoke)return;const g=generation,request=detailRequest,button=$('task-grant-revoke');button.disabled=true;text('task-grant-status','업무 권한을 회수하고 있습니다.');
 try{await api('grants/'+encodeURIComponent(d.activeGrant.id)+'/revoke','POST',secret,{});if(g!==generation||request!==detailRequest)return;await openTaskDetail(d.id);const dashboard=await api('admin');if(g===generation){renderAdmin(dashboard);text('task-grant-status','업무 권한을 회수했습니다. 직원의 다음 작업 요청은 거부됩니다.');}}
 catch(error){if(g===generation&&request===detailRequest){text('task-grant-status','권한을 회수하지 못했습니다. '+error.message);button.disabled=false;}}
}
async function submitTaskTransition(){
 const d=currentTaskDetail;if(role!=='admin'||!d?.canTransition)return;
 const status=$('task-transition-target').value,reason=$('task-transition-reason').value.trim(),evidence=$('task-transition-evidence').value.trim();
 if(!d.allowedTransitions?.includes(status)){text('task-transition-status','허용된 다음 상태를 선택해 주세요.');return;}
 if(['blocked','cancelled'].includes(status)&&!reason){text('task-transition-status','막힘 또는 취소 사유를 입력해 주세요.');$('task-transition-reason').focus();return;}
 if(status==='in_review'&&evidence.length<20){text('task-transition-status','검수할 근거를 20자 이상 작성해 주세요.');$('task-transition-evidence').focus();return;}
 const g=generation,request=detailRequest,button=$('task-transition-submit');button.disabled=true;text('task-transition-status','업무 상태와 버전을 확인하고 변경 이력을 저장하고 있습니다.');
 try{await api('tasks/'+encodeURIComponent(d.id)+'/transition','POST',secret,{expectedVersion:d.version,status,reason,evidence});if(g!==generation||request!==detailRequest)return;await openTaskDetail(d.id);const dashboard=await api('admin');if(g===generation){renderAdmin(dashboard);text('task-transition-status','업무 상태를 변경했습니다. 실제 직원 실행이나 권한은 별도로 관리됩니다.');}}
 catch(error){if(g===generation&&request===detailRequest){text('task-transition-status','상태를 변경하지 못했습니다. '+error.message);button.disabled=false;}}
}
async function submitTaskReview(decision){
 const d=currentTaskDetail;if(role!=='admin'||!d?.canReview)return;
 const reason=$('task-review-reason').value.trim();if(reason.length<10){text('task-review-status','검수 의견을 10자 이상 작성해 주세요.');$('task-review-reason').focus();return;}
 const g=generation,request=detailRequest,button=$('task-review-'+(decision==='pass'?'pass':'rework'));button.disabled=true;$('task-review-pass').disabled=true;$('task-review-rework').disabled=true;text('task-review-status','검수 결과를 저장하고 있습니다.');
 try{const result=await api('tasks/'+encodeURIComponent(d.id)+'/review','POST',secret,{expectedVersion:d.version,decision,reason});if(g!==generation||request!==detailRequest)return;await openTaskDetail(d.id);const dashboard=await api('admin');if(g===generation)renderAdmin(dashboard);}
 catch(error){if(g===generation&&request===detailRequest){text('task-review-status','검수 결과를 저장하지 못했습니다. '+error.message);$('task-review-pass').disabled=!d.canApprove;$('task-review-rework').disabled=!d.canRequestRework;}}
}
async function copyReviewHandoff(){
 const d=currentTaskDetail,markdown=d?.reviewHandoff?.markdown;if(role!=='admin'||typeof markdown!=='string'||!markdown)return;
 const button=$('task-review-handoff-copy');button.disabled=true;
 try{
  if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(markdown);
  else{const area=document.createElement('textarea');area.value=markdown;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();const copied=document.execCommand('copy');area.remove();if(!copied)throw Error('clipboard unavailable');}
  if(currentTaskDetail===d)text('task-review-handoff-status','검수 인계 요약을 복사했습니다. 전달 전에 수신자와 공유 범위를 확인해 주세요.');
 }catch{if(currentTaskDetail===d)text('task-review-handoff-status','클립보드에 복사하지 못했습니다. 아래 내용을 직접 선택해 복사해 주세요.');}
 finally{if(currentTaskDetail===d)button.disabled=false;}
}
async function openProjectDetail(projectId){
 const request=++detailRequest,g=generation,dialog=$('project-detail-dialog');
 text('project-detail-title','프로젝트 상세');text('project-detail-subtitle',projectId);text('project-detail-notes','프로젝트 정보를 불러오고 있습니다.');
 $('project-detail-facts').replaceChildren();$('project-detail-source').replaceChildren();$('project-detail-tasks').replaceChildren(empty('관련 업무를 불러오고 있습니다.'));$('project-detail-history').replaceChildren();
 if(!dialog.open)dialog.showModal();
 try{
  const d=await api('projects/'+encodeURIComponent(projectId));if(g!==generation||request!==detailRequest)return;
  text('project-detail-title',d.title);text('project-detail-subtitle',d.id+' · '+d.kind+' · '+d.department+' 부서');
  $('project-detail-facts').replaceChildren(tag(d.statusLabel,'open'),miniStat('관련 업무',d.counts.total+'건'),miniStat('대기',d.counts.waiting),miniStat('진행 중',d.counts.inProgress),miniStat('검수 · 보완',d.counts.review),miniStat('완료',d.counts.completed),miniStat('생성',fmtDate(d.createdAt)),miniStat('최근 변경',fmtDate(d.updatedAt)));
  text('project-detail-notes',d.notes||'프로젝트 목표와 메모가 아직 등록되지 않았습니다.');
  const sourceUrl=safeHttps(d.sourceUrl),source=$('project-detail-source');
  if(sourceUrl){const link=el('a','project-source-link','공식 원문 열기');link.href=sourceUrl;link.target='_blank';link.rel='noopener noreferrer';source.append(link);}
  else source.append(empty('등록된 HTTPS 원문 자료가 없습니다.'));
  const tasks=$('project-detail-tasks');tasks.replaceChildren();
  if(!d.tasks?.length)tasks.append(empty('아직 연결된 업무가 없습니다.'));
  else for(const task of d.tasks){const row=el('button','project-task-row'),body=el('span'),right=el('span');row.type='button';body.append(el('strong','',task.title),el('small','',task.id+' · '+task.roleSlot+' · '+(task.hasActiveGrant?'업무 권한 연결':'담당자·권한 확인 전')));if(task.prerequisites?.length){const waiting=task.prerequisites.filter(x=>x.status!=='completed');body.append(el('small','',waiting.length?'선행 업무 완료 대기: '+waiting.map(x=>x.title).join(', '):'선행 업무 완료'));}right.append(tag(task.statusLabel,taskStateClass[task.status]??'open'));row.append(body,right);row.addEventListener('click',()=>{if(dialog.open)dialog.close();openTaskDetail(task.id);});tasks.append(row);}
  const history=$('project-detail-history');history.replaceChildren();
  if(!d.history?.length)history.append(empty('프로젝트 변경 이력이 없습니다.'));
  else for(const entry of d.history){const item=el('article','project-history-row');item.append(el('strong','',entry.summary+' · v'+entry.version),el('span','',entry.title+' · '+entry.status),el('time','',fmtDate(entry.at)));history.append(item);}
 }catch(e){if(g===generation&&request===detailRequest)text('project-detail-notes','프로젝트 정보를 불러오지 못했습니다. '+e.message);}
}
function renderProjects(d){
 const root=$('project-list'),rows=d?.work?.projects??[];root.replaceChildren();text('project-list-count',rows.length+'개');
 if(!rows.length){root.append(empty('등록된 프로젝트가 없습니다.'));return;}
 for(const project of rows){const row=el('button','project-row'),body=el('span'),right=el('span');row.type='button';row.setAttribute('aria-label',project.title+' 프로젝트 상세 보기');body.append(el('span','project-title',project.title),el('span','project-meta',project.id+' · '+project.kind+' · 최근 변경 '+fmtDate(project.updatedAt)));right.append(tag(projectStates[project.status]??project.status,'open'));row.append(body,right);row.addEventListener('click',()=>openProjectDetail(project.id));root.append(row);}
}
function renderEmployees(d){
 const root=$('employee-list'),rows=d?.employees?.items??[];root.replaceChildren();
 if(!rows.length){root.append(empty('등록된 AI 직원이 없습니다.'));return;}
 for(const person of rows){const row=el('article','employee-row'),body=el('div'),right=el('div'),state=person.serviceActive?'실제 가동 중':person.state==='qualified'?'자격 확인 완료':'후보 · 교육/검수 중';body.append(el('div','project-title',person.roleSlot+' · '+person.department+' 부서'),el('div','employee-meta','등록 '+fmtDate(person.createdAt)+' · 유효 업무 권한 '+person.activeGrants+'건'));const pill=el('span','employee-state'+(person.serviceActive?' is-active':''));pill.append(el('span','status-dot'),document.createTextNode(state));right.append(pill);row.append(body,right);root.append(row);}
}
function renderAutomation(a={}){
 const states={ACTIVE_OBSERVED:'최근 실행 기록 확인',STALE_REVIEW_REQUIRED:'최근 실행 기록이 오래됨 · 확인 필요',FAILED_REVIEW_REQUIRED:'실행 실패 · 검토 필요',ATTENTION_REQUIRED:'주의가 필요한 상태',WAITING_FOR_FIRST_CYCLE:'첫 실행 대기',NOT_INSTALLED:'예약 실행 없음'};
 const last=a.lastCycleAt?fmtDate(a.lastCycleAt):'실행 기록 없음';
 const summary=a.state==='NOT_INSTALLED'?'예약 실행은 꺼져 있습니다. 창립자가 운영 화면에서 직접 시작해야 실행됩니다.':(states[a.state]??'상태 확인 필요')+' · 최근 실행 '+last;
 text('auto-status',summary);
 $('auto-metrics').replaceChildren(
  miniStat('실행 방식',a.trigger==='manual_start_only'?'수동 시작':'예약 실행'),
  miniStat('실행 간격',a.intervalMinutes?a.intervalMinutes+'분':'없음'),
  miniStat('실제 연결 직원',(a.availableWorkers??0)+' / '+(a.configuredWorkers??0)),
  miniStat('검수 대기 공고',a.intakeReviewCount??0),
  miniStat('트렌드 후보',a.trendCandidates??0),
  miniStat('새 사업 후보',a.opportunitiesCreated??0),
  miniStat('경영 브리프',a.briefMatchesLastCycle?'기록과 일치':'확인 필요')
 );
}
function renderAutonomous(a){
 const states={autonomous_research_work_created:'새로운 자율 조사 업무를 등록했습니다.',paused_for_founder_priority:'창립자 요청 업무가 남아 있어 자율 조사 등록을 기다리고 있습니다.',autonomous_wip_limit:'자율 조사 업무가 허용된 진행 한도에 도달했습니다.',no_relevant_candidates:'이번 조사에서 등록 기준을 만족한 후보가 없습니다.',no_current_opportunity_report:'이번 조사 주기의 후보 보고서가 없습니다.',disabled_no_founder_work_principal:'자율 업무 등록 권한이 연결되지 않았습니다.',cancelled:'운영 중지 요청으로 조사를 취소했습니다.'};
 if(!a){text('autonomous-summary','아직 저장된 조사 기록이 없습니다. 운영을 시작하면 공개 트렌드 자료부터 확인합니다.');$('autonomous-metrics').replaceChildren(miniStat('상태','시작 전'));return;}
 const prefix=a.source==='stored'?'마지막 저장 기록 '+fmtDate(a.recordedAt)+' · ':'이번 운영 세션 · ';text('autonomous-summary',prefix+(states[a.status]??'조사 상태를 확인해야 합니다.')+' 트렌드 신호는 시장 수요 검증 결과가 아닙니다.');
 $('autonomous-metrics').replaceChildren(miniStat('트렌드 관측',a.trendCandidates??0),miniStat('후보 생성',a.opportunitiesCreated??0),miniStat('새 프로젝트',a.projectsCreated??0),miniStat('새 업무',a.tasksCreated??0),miniStat('창립자 우선 대기',a.founderOpenTasks??0),miniStat('진행 중 조사',a.openAutonomousProjects??0));
}
function renderAdmin(d){
 const o=d.operation??{},c=d.company??{},dashboard=d.dashboard??null;
 latestDashboard=dashboard;latestOperation=o;renderOperation(o,dashboard);renderStats(dashboard,c);renderLiveWork(dashboard,o);renderAttention(dashboard,c,o);renderActivity(dashboard?.activity??[]);
 renderTasks(dashboard);renderProjects(dashboard);renderEmployees(dashboard);if(!$('reports-view').hidden)renderActivityAudit();
 renderAutomation(d.automation??{});const saved=d.automation?.lastCycleAt?{status:d.automation.opportunityStatus,trendStatus:d.automation.trendStatus,trendCandidates:d.automation.trendCandidates,opportunitiesCreated:d.automation.opportunitiesCreated,recordedAt:d.automation.lastCycleAt,source:'stored'}:null;renderAutonomous(o.lastResult?.autonomous??saved);
 text('last-updated','갱신 '+fmtTime(Date.now()));setConnection(true);renderExecutionTruth(o,dashboard,true);
}
function renderInstructions(rows){
 const root=$('instruction-list');root.replaceChildren();
 if(!rows?.length){root.append(empty('접수한 업무 요청이 없습니다.'));return;}
 for(const item of rows){
  const article=el('article','instruction-card'),head=el('div','instruction-head'),h=el('h4','',item.workOrderNo+' · '+item.title);
  const tasks=item.plan.tasks,completed=tasks.filter(x=>x.status==='completed').length,active=tasks.filter(x=>['in_progress','in_review','rework'].includes(x.status)).length,waiting=tasks.filter(x=>['open','blocked','not_created','not_created_duplicate_check'].includes(x.status)).length;
  head.append(h,tag(instructionStates[item.status]??item.status,'open'));article.append(head,el('p','instruction-meta',(instructionKinds[item.classification]??item.classification)+' · '+fmtDate(item.createdAt)+' · 완료 '+completed+'/'+tasks.length+' · 진행/검수 '+active+' · 대기/차단 '+waiting));
  const progress=el('div','instruction-progress'),bar=el('span');bar.style.width=(tasks.length?Math.round(completed/tasks.length*100):0)+'%';progress.append(bar);article.append(progress);
  if(item.links.length){const links=el('div','instruction-links');for(const u of item.links){const a=el('a','',u.host);a.href=u.url;a.target='_blank';a.rel='noopener noreferrer';links.append(a);}article.append(links);}
  const details=el('details','instruction-details'),summary=el('summary','', '세부 업무와 담당 직무 보기');details.append(summary);
  for(const task of tasks){
   const candidates=task.assignment?.candidateCount??0,owner=task.assignment?.employeeId?'담당 '+task.assignment.employeeId:candidates?'자격 후보 '+candidates+'명 · 작업 권한 승인 필요':'담당자·권한 확인 대기';
   const waiting=(task.prerequisites??[]).filter(x=>x.status!=='completed'),dependency=waiting.length?' · 선행 업무 대기: '+waiting.map(x=>x.title).join(', '):'';
   const p=el('p','instruction-task',(task.order??'')+'. '+task.title+' · '+task.roleSlot+' '+task.alias+' · '+(taskStates[task.status]??task.status)+' · '+owner+dependency);details.append(p);
  }
  if(tasks.some(task=>task.status==='blocked'&&task.dependsOn?.length)){
   const reconcile=el('button','button button-quiet button-small','선행 업무 확인 및 대기 해제');reconcile.type='button';
   reconcile.addEventListener('click',async()=>{const g=generation;reconcile.disabled=true;try{const result=await api('instructions/'+encodeURIComponent(item.id)+'/reconcile','POST',secret,{});if(g!==generation)return;await loadInstructions();const count=result.reconciliation?.releasedTaskIds?.length??0;text('instruction-status',count?'선행 업무 확인 완료 · '+count+'개 후속 업무가 대기 해제되었습니다.':'완료된 선행 업무가 없어 대기 상태를 유지했습니다.');}catch(e){if(g===generation){text('instruction-status','선행 업무 상태를 갱신하지 못했습니다. '+e.message);reconcile.disabled=false;}}});
   details.append(reconcile);
  }
  const audit=el('button','button button-quiet button-small','접수 기록 보기');audit.type='button';audit.addEventListener('click',async()=>{try{const d=await api('instructions/'+encodeURIComponent(item.id)+'/audit'),log=el('pre','instruction-audit');log.textContent=d.history.map(x=>fmtDate(x.at)+' · '+x.action+' · '+JSON.stringify(x.detail)).join('\n')||'접수 기록이 없습니다.';article.append(log);}catch(e){text('instruction-status',e.message);}});details.append(audit);article.append(details);root.append(article);
 }
}
async function loadInstructions(){if(role!=='admin')return;const g=generation;$('instruction-refresh').disabled=true;try{const d=await api('instructions');if(g===generation)renderInstructions(d.instructions);}catch(e){if(g===generation)text('instruction-status','요청 목록을 불러오지 못했습니다. '+e.message);}finally{if(g===generation)$('instruction-refresh').disabled=false;}}
async function loadBrief(){if(role!=='admin')return;const g=generation;$('brief-refresh').disabled=true;try{const d=await api('brief');if(g===generation)text('brief-content',d.available?d.content:'아직 생성된 경영 브리프가 없습니다.');}catch{if(g===generation)text('brief-content','경영 브리프를 불러오지 못했습니다.');}finally{if(g===generation)$('brief-refresh').disabled=false;}}
async function refreshStaff(g,message=''){
 const data=await api('staff','GET',secret);
 if(g!==generation||role!=='staff')return;
 renderStaff(data);if(message)text('staff-task-status',message);
}
function renderStaff(d){
 const employeeState={candidate:'직원 후보',qualified:'자격 확인 완료',active:'실제 직원',service:'서비스 직원'};
 $('staff-info').replaceChildren(stat('내 직무',d.roleSlot),stat('현재 상태',employeeState[d.state]??d.state),stat('교육 통과',d.passed.length+' / 7'),stat('다음 교육 단계',d.nextStage??'검토 대기'));
 const notices=$('staff-notification-list'),notifications=Array.isArray(d.notifications)?d.notifications:[];notices.replaceChildren();text('staff-notification-count',notifications.length+'건');
 if(!notifications.length)notices.append(empty('현재 확인이 필요한 알림이 없습니다.'));
 for(const notice of notifications){const item=el('article','staff-notification-item '+(notice.severity??'info')),body=el('div'),open=el('button','button button-quiet button-small','업무 보기');body.append(el('strong','',notice.kind==='review_feedback'?'검수 의견':notice.kind==='review_wait'?'검수 대기':notice.kind==='overdue'?'마감 초과':'마감 임박'),el('p','',notice.title+' · '+notice.detail),el('small','',fmtDate(notice.at)));open.type='button';open.addEventListener('click',()=>{const target=document.getElementById('staff-task-'+notice.taskId);target?.scrollIntoView({behavior:'smooth',block:'center'});target?.classList.add('is-highlighted');setTimeout(()=>target?.classList.remove('is-highlighted'),1400);});item.append(body,open);notices.append(item);}
 const root=$('staff-task-list'),tasks=Array.isArray(d.tasks)?d.tasks:[];root.replaceChildren();text('staff-task-count',tasks.length+'건');
 if(!tasks.length){root.append(empty('현재 유효한 업무 권한이 연결된 업무가 없습니다. 권한이 승인되고 업무가 배정되면 이곳에 표시됩니다.'));return;}
 for(const task of tasks){
  const card=el('article','staff-task-card'),head=el('div','staff-task-head'),body=el('div');card.id='staff-task-'+task.id;
  head.append(el('strong','',task.title),tag(task.statusLabel,task.status==='completed'?'completed':task.status==='in_review'?'in_review':task.status==='rework'?'rework':task.status==='in_progress'?'in_progress':'open'));
  body.append(el('div','staff-task-meta',task.projectTitle+' · '+task.projectId+' · '+task.roleSlot+' · '+task.id));
  if(task.description)body.append(el('p','',task.description));
  if(task.acceptance)body.append(el('p','', '완료 기준: '+task.acceptance));
  if(task.reviewFeedback){const feedback=el('section','staff-review-feedback');feedback.append(el('strong','',task.reviewFeedback.decision==='rework'?'검수 의견 · 보완 요청':'검수 의견 · 승인'),el('p','',task.reviewFeedback.reason||'검수 의견이 기록되었습니다.'),el('small','',fmtDate(task.reviewFeedback.at)));body.append(feedback);}
  if(task.history?.length){const details=el('details','staff-task-history'),summary=el('summary','', '업무 진행 이력 '+task.history.length+'건');details.append(summary);for(const entry of task.history.slice(0,8)){const row=el('article','staff-history-row');row.append(el('strong','',entry.statusLabel+' · v'+entry.version),el('time','',fmtDate(entry.at)));if(entry.evidence)row.append(el('p','',entry.evidence));if(entry.review?.reason)row.append(el('small','', '검수: '+entry.review.reason));details.append(row);}body.append(details);}
  const chat=el('a','button button-quiet button-small','프로젝트 대화');chat.href='/messenger?portal=1&projectId='+encodeURIComponent(task.projectId);chat.target='_blank';chat.rel='noopener';body.append(chat);
  body.append(el('small','staff-task-expiry','업무 권한 만료 '+fmtDate(task.grantExpiresAt)+' · 최근 변경 '+fmtDate(task.updatedAt)));
  if(task.canStart){
   const actions=el('div','staff-task-actions'),start=el('button','button button-primary button-small','업무 시작');start.type='button';
   start.addEventListener('click',async()=>{const g=generation;start.disabled=true;text('staff-task-status','업무 권한과 버전을 확인하고 있습니다.');try{const result=await api('staff/tasks/'+encodeURIComponent(task.id)+'/start','POST',secret,{expectedVersion:task.version});if(g!==generation)return;await refreshStaff(g,'업무 시작 완료 · '+result.id+' · 버전 '+result.version);}catch(error){if(g===generation){text('staff-task-status','업무를 시작하지 못했습니다. '+error.message);start.disabled=false;}}});
   actions.append(start);body.append(actions);
  }else if(task.canSubmit){
   const actions=el('div','staff-task-actions'),evidence=el('textarea','staff-task-evidence'),submit=el('button','button button-primary button-small','검수 요청');
   evidence.rows=4;evidence.maxLength=2000;evidence.placeholder='수행한 작업, 확인한 근거, 결과와 남은 문제를 20자 이상 작성해 주세요.';evidence.setAttribute('aria-label','업무 결과 및 근거');
   submit.type='button';submit.addEventListener('click',async()=>{const value=evidence.value.trim();if(value.length<20){text('staff-task-status','검수 요청 전 결과와 근거를 20자 이상 작성해 주세요.');evidence.focus();return;}const g=generation;submit.disabled=true;text('staff-task-status','결과를 저장하고 독립 검수 대기열에 전달하고 있습니다.');try{const result=await api('staff/tasks/'+encodeURIComponent(task.id)+'/submit','POST',secret,{expectedVersion:task.version,evidence:value});if(g!==generation)return;await refreshStaff(g,'결과 제출 완료 · 독립 검수 대기 · '+result.id);}catch(error){if(g===generation){text('staff-task-status','결과를 제출하지 못했습니다. '+error.message);submit.disabled=false;}}});
   actions.append(submit);body.append(evidence,actions);
  }else{
   body.append(el('p','staff-task-action-note',task.status==='in_review'?'결과를 제출했습니다. 독립 검수자의 확인을 기다리고 있습니다.':'현재 상태에서는 직원이 직접 변경할 수 없습니다.'));
  }
  card.append(head,body);root.append(card);
 }
}
function logout(){
 studioLaunch.reset();
 workspaceHome.reset();
 $('collection-status-rows').replaceChildren();text('collection-status-summary','');
 // Browser logout only ends the viewing session. Foreground operation expires by heartbeat; background operation survives.
 generation++;detailRequest++;calendarRequest++;calendarPreviewRequest++;currentTaskDetail=null;calendarData=null;calendarSelection=null;clearTimeout(timer);idleSession.stop();secret='';role='';latestDashboard=null;latestOperation=null;taskView='list';if($('task-detail-dialog').open)$('task-detail-dialog').close();if($('project-detail-dialog').open)$('project-detail-dialog').close();$('task-detail-facts').replaceChildren();$('task-detail-runs').replaceChildren();$('task-detail-events').replaceChildren();$('task-detail-history').replaceChildren();$('task-review-handoff-section').hidden=true;$('task-review-handoff-content').textContent='';$('task-review-handoff-copy').disabled=true;text('task-review-handoff-status','');$('task-detail-block-section').hidden=true;$('task-detail-evidence-section').hidden=true;$('task-detail-review-section').hidden=true;$('task-detail-review-actions').hidden=true;$('task-detail-transition-section').hidden=true;$('task-transition-target').replaceChildren();$('task-transition-reason').value='';$('task-transition-evidence').value='';text('task-transition-status','');$('task-detail-assignment-section').hidden=true;$('task-grant-controls').hidden=true;$('task-grant-bulk-section').hidden=true;$('task-grant-bulk-list').replaceChildren();$('task-grant-revoke').hidden=true;$('task-grant-employee').replaceChildren();$('task-grant-evidence').value='';text('task-assignment-current','');text('task-grant-status','');$('task-review-reason').value='';text('task-review-status','');text('task-review-guidance','');text('task-detail-block','');text('task-detail-evidence','');text('task-detail-review','');$('project-detail-facts').replaceChildren();$('project-detail-source').replaceChildren();$('project-detail-tasks').replaceChildren();$('project-detail-history').replaceChildren();text('task-detail-title','업무 상세');text('task-detail-subtitle','');text('task-detail-description','');text('task-detail-acceptance','');text('project-detail-title','프로젝트 상세');text('project-detail-subtitle','');text('project-detail-notes','');$('task-filter').value='all';$('task-department-filter').value='all';$('task-assignment-filter').value='all';$('secret').value='';$('admin').hidden=true;$('staff').hidden=true;$('admin-nav').hidden=false;
 $('start').disabled=true;$('stop').disabled=true;$('metrics').replaceChildren();$('employee-metrics').replaceChildren();$('employee-list').replaceChildren();$('task-list').replaceChildren();$('task-board').replaceChildren();$('task-board').hidden=true;$('task-list').hidden=false;$('task-view-list').classList.add('is-active');$('task-view-board').classList.remove('is-active');$('task-view-list').setAttribute('aria-pressed','true');$('task-view-board').setAttribute('aria-pressed','false');$('work-flow-summary').replaceChildren();$('project-list').replaceChildren();$('activity-list').replaceChildren();$('current-work').replaceChildren();$('attention-list').replaceChildren();
 $('auto-metrics').replaceChildren();$('activity-audit-list').replaceChildren();text('activity-audit-count','0건');$('activity-period').value='7d';$('activity-type').value='all';$('activity-search').value='';text('auto-status','');text('brief-content','');$('brief-refresh').disabled=false;$('instruction-list').replaceChildren();text('instruction-status','');$('instruction-text').value='';$('autonomous-metrics').replaceChildren();text('autonomous-summary','');$('instruction-submit').disabled=false;$('instruction-refresh').disabled=false;$('staff-info').replaceChildren();$('staff-task-list').replaceChildren();$('staff-notification-list').replaceChildren();$('calendar-grid').replaceChildren();$('calendar-pending').replaceChildren();$('calendar-events').replaceChildren();$('calendar-history').replaceChildren();$('dashboard-calendar-upcoming').replaceChildren();$('dashboard-calendar-pending').replaceChildren();text('dashboard-calendar-count','-');text('dashboard-calendar-pending-count','0건');$('calendar-form').reset();$('calendar-editor').open=false;text('calendar-status','');text('calendar-form-status','');text('calendar-count','0건');text('calendar-pending-count','0건');text('calendar-editor-summary','새 일정 등록');text('calendar-month','-');$('calendar-refresh').disabled=false;$('calendar-save').disabled=false;text('staff-notification-count','0건');text('staff-task-count','0건');text('staff-task-status','');text('workspace-kicker','창립자 워크스페이스');text('private-title','회사 현황');setConnection(false);text('last-updated','아직 갱신되지 않음');
 for(const id of ['arch-summary','arch-groups','arch-docs','arch-document','arch-status']){const n=$(id);if(n)n.replaceChildren();}
  architectureMap.clear();
 view('public-header');$('public').hidden=false;$('login').hidden=true;$('private').hidden=true;
}
function renderOfficialDiscovery(d){
 const sources=d?.sources??[],captures=d?.captures??[],plan=d?.plan??{};
 text('official-source-count','등록 출처 '+sources.length+'곳');
 text('official-capture-count',captures.length+'건');
 text('official-query-count',(plan.queryCount??0)+'개');
 $('official-discovery-summary').replaceChildren(
  miniStat('공식 도메인',sources.length+'곳'),
  miniStat('보존된 원문',captures.length+'건'),
  miniStat('검색 계획',String(plan.queryCount??0)+'개'),
  miniStat('검증 완료 공고','0건')
 );
 const sourceRoot=$('official-source-list');sourceRoot.replaceChildren();
 if(!sources.length)sourceRoot.append(empty('등록된 공식 출처가 없습니다.'));
 for(const source of sources){
  const card=el('article','official-source-card'),top=el('div','official-source-top'),title=el('h4','',source.organizer),state=tag(source.registryStatus==='organizer_notice_resolution_required'?'공고 위치 확인 필요':'최신성 재확인 필요','warning');
  top.append(title,state);
  const host=el('p','official-source-host',source.host);
  const note=el('p','official-source-note',source.notes);
  const link=document.createElement('a');link.className='text-link';link.href=safeHttps(source.defaultUrl)??'#';link.target='_blank';link.rel='noopener noreferrer';link.textContent='공식 사이트 열기';
  card.append(top,host,note,link);sourceRoot.append(card);
 }
 const captureRoot=$('official-capture-list');captureRoot.replaceChildren();
 if(!captures.length)captureRoot.append(empty('아직 원문 스냅샷이 없습니다. 위의 병렬 수집 버튼으로 등록된 공식 출처를 확인할 수 있습니다.'));
 for(const item of captures){
  const card=el('article','official-capture-card'),top=el('div','official-capture-top'),title=el('strong','',item.title||item.organizer||item.sourceId),time=el('span','muted',fmtDate(item.observedAt));
  top.append(title,time);
  const meta=el('p','official-capture-meta',item.organizer+' · '+item.sourceId+' · '+({first_capture:'최초 수집',content_changed:'원문 변경 감지',unchanged:'변경 없음'}[item.changeDetection]??'수집됨'));
  const digest=el('code','official-capture-digest',item.contentDigest.slice(0,24)+'…');
  const facts=el('p','official-capture-meta','첨부 후보 '+(item.attachmentCandidates?.length??0)+'개 · 본문 검증 대기 · 참가 자격/마감 미확인');
  const signals=(item.keywordSignals??[]).filter(x=>x.present).map(x=>x.term);
  const signalLine=el('p','official-capture-meta','본문 검색 신호: '+(signals.join(' · ')||'탐지된 키워드 없음')+' · 사실 확정 아님');
  const factDetails=el('details','technical-detail official-candidate-facts'),factSummary=el('summary','','원문에서 자동 추출한 검토 후보');
  const factLabels={deadline:'접수 마감 후보',eligibility:'참가 자격 후보',prize:'시상·상금 후보',aiPolicy:'AI 사용 규정 단서',copyright:'저작권 규정 단서'};
  const factRoot=el('div','official-candidate-fact-list');
  for(const [key,fact] of Object.entries(item.candidateFacts??{})){
   const factCard=el('article','official-candidate-fact'),head=el('div','official-candidate-fact-head'),label=el('strong','',factLabels[key]??key),state=tag(fact.status==='candidate_unverified'?'검토 전 후보':'미발견','warning');
   head.append(label,state);factCard.append(head,el('p','official-capture-meta',fact.value??'본문에서 후보를 찾지 못했습니다.'));
   if(fact.evidence)factCard.append(el('p','official-candidate-evidence','근거 문구: '+fact.evidence));
   factRoot.append(factCard);
  }
  factDetails.append(factSummary,factRoot);
  const attachments=el('div','official-attachment-list');
  for(const attachment of (item.attachmentCandidates??[])){
   const a=document.createElement('a');a.className='text-link';a.href=safeHttps(attachment.url)??'#';a.target='_blank';a.rel='noopener noreferrer';a.textContent=attachment.label||'첨부 후보 열기';attachments.append(a);
  }
  const bodyDetails=el('details','technical-detail official-capture-body'),bodySummary=el('summary','','수집 본문 텍스트 미리보기'),body=el('pre','brief-content',item.bodyText??'본문 텍스트 없음');
  bodyDetails.append(bodySummary,body);
  const link=document.createElement('a');link.className='text-link';link.href=safeHttps(item.canonicalUrl??item.requestedUrl)??'#';link.target='_blank';link.rel='noopener noreferrer';link.textContent='원문 열기';
  card.append(top,meta,digest,facts,signalLine,factDetails,attachments,bodyDetails,link);captureRoot.append(card);
 }
 $('official-query-plan').textContent=(plan.queries??[]).map((x,i)=>(i+1)+'. '+x.query).join('\n')||'검색 계획이 없습니다.';
}
const collectionLabels={completed:'완료',partial:'부분 성공',failed:'실패',not_run:'미실행',missing:'기록 없음'};
let collectionRequest=0;
async function loadCollectionStatus(){
 if(role!=='admin')return;
 const g=generation,request=++collectionRequest,button=$('collection-status-refresh'),rows=$('collection-status-rows');
 const current=()=>g===generation&&request===collectionRequest;
 rows.replaceChildren();
 button.disabled=true;
 text('collection-status-summary','수집 상태를 불러오고 있습니다.');
 try{
  const report=await api('collection-status');
  if(!current())return;
  text('collection-status-summary',report.latestRunAt?'최근 수집 기록 '+fmtDate(report.latestRunAt):'수집 기록이 없습니다.');
  for(const source of report.sources){
   const row=el('tr'),heading=el('th','',source.label);
   heading.scope='row';
   row.append(heading,...[collectionLabels[source.status]??'확인 불가',fmtDate(source.lastAttemptAt),fmtDate(source.lastSuccessAt),source.pagesFetched??'미확인',source.candidateCount??'미확인'].map(value=>el('td','',value)));
   rows.append(row);
  }
 }catch{
  if(current())text('collection-status-summary','수집 기록을 불러오지 못했습니다.');
 }finally{
  if(current())button.disabled=false;
 }
}
async function loadOfficialDiscovery(){
 if(role!=='admin')return;
 const g=generation,button=$('official-discovery-refresh');button.disabled=true;
 try{
  const data=await api('official-discovery');if(g!==generation)return;
  renderOfficialDiscovery(data);
  text('official-discovery-status','마지막 상태 확인 '+fmtDate(Date.now())+' · 원문 '+(data.capturedCount??0)+'건 · 최신 공고 검증 0건');
 }catch(error){if(g===generation)text('official-discovery-status','공식 출처 상태를 불러오지 못했습니다. '+error.message);}
 finally{if(g===generation)button.disabled=false;}
}
async function captureOfficialDiscovery(){
 if(role!=='admin')return;
 const button=$('official-capture-all'),g=generation;
 button.disabled=true;text('official-discovery-status','등록된 공식 출처 4곳을 병렬로 확인하고 원문 스냅샷을 저장하고 있습니다.');
 try{
  const result=await api('official-discovery/capture','POST',secret,{sourceIds:['mpb-budget-ideas-2026','smartcity-ai-2026','seoul-tourism-prompt-2026','fipa-3s-2026']});
  if(g!==generation)return;
  await loadOfficialDiscovery();
  text('official-discovery-status','원문 수집 완료 · 성공 '+result.succeeded+'곳 · 실패 '+result.failed+'곳 · 참가 자격/마감 검증은 별도 검토 필요');
 }catch(error){if(g===generation)text('official-discovery-status','원문 수집 실패 · '+error.message);}
 finally{if(g===generation)button.disabled=false;}
}
async function loadBlueprints(){
 if(role!=='admin')return;const g=generation,button=$('blueprint-refresh');if(button)button.disabled=true;
 try{
  const d=await api('architecture');if(g!==generation)return;
  const b=d.blueprints;if(!b||!Array.isArray(b.views))throw Error('설계 지도 데이터가 없습니다.');
  architectureMap.render(b,d);
  const overview=b.views.find(v=>v.id==='overview'),nodes=overview?.nodes??[];
  $('architecture-map-summary').replaceChildren(
   miniStat('구조 지도',b.views.length+'종'),
   miniStat('현재 확인',nodes.filter(n=>n.status==='observed').length+'개'),
   miniStat('설계 목표',nodes.filter(n=>n.status==='proposed').length+'개'),
   miniStat('차단·승인 필요',nodes.filter(n=>['blocked','approval'].includes(n.status)).length+'개'),
   miniStat('정적 소스 모듈',d.moduleCount+'개')
  );
  text('architecture-map-status','분석 '+fmtDate(d.observedAt)+' · 정적 import '+d.edgeCount+'개 · 순환 '+d.cycles.length+'개');
 }catch(error){if(g===generation)text('architecture-map-status','설계 지도를 불러오지 못했습니다. '+error.message);}
 finally{if(g===generation&&button)button.disabled=false;}
}
async function loadArchitecture(){
 if(role!=='admin')return;const g=generation;$('arch-refresh').disabled=true;
 try{
  const d=await api('architecture');if(g!==generation)return;
  text('arch-status','마지막 확인 '+fmtDate(d.observedAt)+' · 소스 모듈 '+d.moduleCount+'개');
  $('arch-summary').replaceChildren(miniStat('소스 모듈',d.moduleCount),miniStat('연결된 import',d.edgeCount),miniStat('순환 의존성',d.cycles.length),miniStat('누락 import',d.missing.length));
  const details=el('details','technical-detail'),summary=el('summary','', '정적 분석 상세 보기'),pre=el('pre','brief-content',JSON.stringify({cycles:d.cycles,missing:d.missing,highFanOut:d.highFanOut},null,2));details.append(summary,pre);$('arch-groups').replaceChildren(details);
  for(const group of d.groups){const x=el('details','technical-detail'),h=el('summary','',group.name),p=el('pre','brief-content',group.modules.map(m=>m.file+(m.present?'':' [missing]')+' -> '+m.imports.join(', ')).join('\n'));x.append(h,p);$('arch-groups').append(x);}
  const all=el('details','technical-detail'),allTitle=el('summary','', '전체 모듈 연결 ('+d.modules.length+')'),allBody=el('pre','brief-content',d.modules.map(m=>m.file+' -> '+m.imports.join(', ')).join('\n'));all.append(allTitle,allBody);$('arch-groups').append(all);
  if(d.runtime){const runtime=el('details','technical-detail'),h=el('summary','', '운영 안전·출시 준비 상태'),panel=el('div');runtime.append(h,panel);renderRuntime(document,panel,d.runtime);$('arch-groups').append(runtime);}
  $('arch-docs').replaceChildren();for(const doc of d.documents){const b=el('button','',doc.title);b.type='button';b.addEventListener('click',async()=>{try{const r=await api('architecture/'+encodeURIComponent(doc.id));if(g===generation)text('arch-document',r.body);}catch{if(g===generation)text('arch-document','문서를 불러오지 못했습니다.');}});$('arch-docs').append(b);}
 }catch{if(g===generation)text('arch-status','시스템 정보를 불러오지 못했습니다.');}
 finally{if(g===generation)$('arch-refresh').disabled=false;}
}
function showLogin(){logout();$('public').hidden=true;$('public-header').hidden=true;$('login').hidden=false;text('error','');}
$('login-open').addEventListener('click',showLogin);$('public-login').addEventListener('click',showLogin);$('cancel').addEventListener('click',logout);$('logout').addEventListener('click',logout);
for(const button of document.querySelectorAll('[data-view]'))button.addEventListener('click',()=>setPanel(button.dataset.view));
for(const button of document.querySelectorAll('[data-view-link]'))button.addEventListener('click',()=>setPanel(button.dataset.viewLink));
$('activity-period').addEventListener('change',renderActivityAudit);$('activity-type').addEventListener('change',renderActivityAudit);$('activity-search').addEventListener('input',renderActivityAudit);
$('task-filter').addEventListener('change',()=>renderTasks(latestDashboard));$('task-department-filter').addEventListener('change',()=>renderTasks(latestDashboard));$('task-assignment-filter').addEventListener('change',()=>renderTasks(latestDashboard));
$('task-detail-close').addEventListener('click',()=>{if($('task-detail-dialog').open)$('task-detail-dialog').close();});$('task-transition-submit').addEventListener('click',submitTaskTransition);$('task-grant-submit').addEventListener('click',submitTaskGrant);$('task-grant-bulk-submit').addEventListener('click',submitBulkTaskGrant);$('task-grant-revoke').addEventListener('click',revokeTaskGrant);$('task-review-pass').addEventListener('click',()=>submitTaskReview('pass'));$('task-review-rework').addEventListener('click',()=>submitTaskReview('rework'));$('task-review-handoff-copy').addEventListener('click',copyReviewHandoff);
$('task-detail-dialog').addEventListener('click',e=>{if(e.target===$('task-detail-dialog'))$('task-detail-dialog').close();});
$('project-detail-close').addEventListener('click',()=>{if($('project-detail-dialog').open)$('project-detail-dialog').close();});
$('project-detail-dialog').addEventListener('click',e=>{if(e.target===$('project-detail-dialog'))$('project-detail-dialog').close();});
$('task-view-list').addEventListener('click',()=>{taskView='list';renderTasks(latestDashboard);});
$('task-view-board').addEventListener('click',()=>{taskView='board';renderTasks(latestDashboard);});
$('task-view-schedule').addEventListener('click',()=>{taskView='schedule';renderTasks(latestDashboard);});
$('calendar-new-event').addEventListener('click',()=>editCalendarEvent());
$('dashboard-calendar-open').addEventListener('click',()=>setPanel('calendar'));
$('calendar-prev').addEventListener('click',()=>{const [y,m]=currentCalendarMonth.split('-').map(Number);currentCalendarMonth=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7);loadCalendar();});
$('calendar-next').addEventListener('click',()=>{const [y,m]=currentCalendarMonth.split('-').map(Number);currentCalendarMonth=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7);loadCalendar();});
$('calendar-refresh').addEventListener('click',loadCalendar);
$('calendar-search').addEventListener('input',()=>{if(calendarData)renderCalendar();});
$('calendar-status-filter').addEventListener('change',()=>{if(calendarData)renderCalendar();});
$('calendar-form').addEventListener('submit',e=>{e.preventDefault();saveCalendarEvent();});
$('calendar-form').elements.dateKind.addEventListener('change',()=>{const fields=$('calendar-form').elements;fields.start.value='';fields.end.value='';setCalendarDateMode();});
$('calendar-form').elements.kind.addEventListener('change',()=>{const fields=$('calendar-form').elements;if(fields.kind.value==='finalist_event'){fields.condition.value='finalist';if(fields.attendance.value==='not_required')fields.attendance.value='pending';}if(fields.kind.value==='milestone'&&fields.sourceType.value==='portal'){fields.sourceType.value='internal';fields.status.value='confirmed';fields.condition.value='none';fields.attendance.value='not_required';if(fields.dateKind.value==='unknown'){fields.dateKind.value='day';setCalendarDateMode();}}});
$('calendar-form').elements.sourceType.addEventListener('change',()=>{const fields=$('calendar-form').elements;if(fields.sourceType.value==='portal'&&fields.status.value==='confirmed')fields.status.value='tentative';});
$('calendar-cancel').addEventListener('click',()=>{calendarSelection=null;$('calendar-editor').open=false;$('calendar-form').reset();setCalendarDateMode();text('calendar-form-status','');text('calendar-editor-summary','새 일정 등록');});
$('login-form').addEventListener('submit',async e=>{
 e.preventDefault();const g=++generation,r=$('role').value,k=$('secret').value;$('secret').value='';text('error','');
 try{
  const d=await api(r,'GET',k);if(g!==generation)return;secret=k;role=r;idleSession.start();$('private').hidden=false;$('public').hidden=true;$('public-header').hidden=true;$('login').hidden=true;
  if(r==='admin'){$('admin-nav').hidden=false;$('admin').hidden=false;$('staff').hidden=true;text('workspace-kicker','창립자 워크스페이스');setPanel('dashboard');renderAdmin(d);workspaceHome.start();loadInstructions();timer=setTimeout(()=>poll(g),2000);}
  else{$('admin-nav').hidden=true;$('admin').hidden=true;$('staff').hidden=false;text('workspace-kicker','직원 워크스페이스');text('private-title','내 업무');renderStaff(d);setConnection(true);text('last-updated','갱신 '+fmtTime(Date.now()));}
 }catch{if(g===generation)text('error','로그인에 실패했습니다. 계정 유형과 인증 정보를 확인해 주세요.');}
});
for(const action of ['start','stop'])$(action).addEventListener('click',async()=>{
 if(role!=='admin')return;const g=generation;$('start').disabled=true;$('stop').disabled=true;
 try{await api(action,'POST');const d=await api('admin');if(g===generation)renderAdmin(d);}
 catch{if(g===generation){setConnection(false);renderExecutionTruth(latestOperation,latestDashboard,false);text('operation','요청에 실패했습니다. 서버 연결과 운영 상태를 다시 확인해 주세요.');}}
});
for(const event of ['pointerdown','keydown','touchstart','wheel','scroll'])window.addEventListener(event,touchSession,{passive:true});
window.addEventListener('pagehide',logout);
$('collection-status-refresh').addEventListener('click',loadCollectionStatus);
$('arch-refresh').addEventListener('click',loadArchitecture);$('blueprint-refresh').addEventListener('click',loadBlueprints);$('official-discovery-refresh').addEventListener('click',loadOfficialDiscovery);$('official-capture-all').addEventListener('click',captureOfficialDiscovery);$('brief-refresh').addEventListener('click',loadBrief);$('instruction-refresh').addEventListener('click',loadInstructions);
$('staff-refresh').addEventListener('click',async()=>{if(role!=='staff')return;const g=generation,button=$('staff-refresh');button.disabled=true;try{await refreshStaff(g,'업무와 알림을 새로고침했습니다.');}catch(error){if(g===generation)text('staff-task-status','새로고침하지 못했습니다. '+error.message);}finally{if(g===generation)button.disabled=false;}});
$('instruction-form').addEventListener('submit',async e=>{
 e.preventDefault();if(role!=='admin')return;const instruction=$('instruction-text').value.trim();
 if(!instruction){text('instruction-status','요청 내용을 입력하거나 HTTPS 링크를 붙여 넣어 주세요.');return;}
 const g=generation;$('instruction-submit').disabled=true;text('instruction-status','요청을 저장하고 업무 계획을 만들고 있습니다. 잠시만 기다려 주세요.');
 try{const r=await api('instructions','POST',secret,{requestKey:crypto.randomUUID(),instruction,links:[]});if(g!==generation)return;$('instruction-text').value='';text('instruction-status','접수 완료 · '+r.workOrderNo+' · 업무 '+r.plan.tasks.length+'건이 생성되었습니다.');await loadInstructions();const d=await api('admin');if(g===generation)renderAdmin(d);}
 catch(err){if(g===generation)text('instruction-status','접수하지 못했습니다. '+err.message);}
 finally{if(g===generation)$('instruction-submit').disabled=false;}
});
async function poll(g){
 if(g!==generation||role!=='admin')return;
 try{const d=await api('admin');if(g!==generation)return;renderAdmin(d);}
 catch{if(g===generation){setConnection(false);renderExecutionTruth(latestOperation,latestDashboard,false);$('start').disabled=true;$('stop').disabled=true;}}
 if(g===generation)timer=setTimeout(()=>poll(g),2000);
}
