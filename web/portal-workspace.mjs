// Native DOM workspace; all source text is rendered as text, never HTML.
const node=(tag,text='',className='')=>{const n=document.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;};
const button=(label,action,id='',secondary=false)=>{const n=node('button',label,'button '+(secondary?'button-secondary':'button-primary'));n.type='button';if(id)n.id=id;n.addEventListener('click',action);return n;};
const list=(values,format=x=>String(x))=>{const n=node('ul');for(const value of values??[])n.append(node('li',format(value)));return n;};
const date=value=>value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'}):'미확인';
const deadline=d=>({application:'접수 마감',school_nomination:'학교 추천 마감',guardian_consent:'보호자 동의 마감',document_submission:'서류 제출 마감',submission:'제출 마감',announcement:'결과 발표',other:'기타 기한'}[d.type]??'기한')+' · '+(d.state!=='confirmed'?'미확인':d.precision==='date'?d.date+' · 시각 미확인':date(d.datetime));
const messages={workspace_unavailable:'워크스페이스에 연결하지 못했습니다. 연결 상태를 확인한 뒤 새로고침해 주세요.',outcome_unknown:'요청 결과를 확인하지 못했습니다. 새 요청을 만들지 말고 같은 요청 번호로 다시 확인해 주세요.',revision_conflict:'공고가 변경되었습니다. 공고를 다시 선택해 최신 내용을 확인해 주세요.',version_conflict:'기획안 버전이 변경되었습니다. 준비 요청을 다시 열어 주세요.',stale_proposal:'공고 또는 기획안이 변경되었습니다. 최신 내용을 확인한 뒤 결정해 주세요.',already_decided:'이미 결정된 기획안입니다. 준비 요청을 다시 확인해 주세요.',forbidden:'이 작업을 사용할 권한이 없습니다.',scope_required:'이 작업에 필요한 권한을 확인해 주세요.',unauthorized:'워크스페이스 인증을 확인해 주세요.',not_found:'준비 요청 또는 공고를 찾지 못했습니다.',rule_violation:'현재 공고의 조건으로는 이 작업을 진행할 수 없습니다.',idempotency_conflict:'같은 요청 번호에 다른 내용이 있습니다. 원래 요청을 다시 확인해 주세요.'};
function planningView(kit){
 const section=node('section','','workspace-planning');
 section.append(node('h5','개발 프로젝트 · '+kit.projectName),node('p','부품 검색: '+({disabled:'비활성',ready:'확인됨',partial:'일부 확인',waiting:'대기',unavailable:'확인 불가'}[kit.searchStatus]??'미확인')+' · 공고 규정: '+({allowed:'확인됨',blocked:'금지 조건 있음',needs_review:'확인 필요'}[kit.ruleReview.status]??'미확인')));
 section.append(node('h5','기능별 오픈소스 후보'),list(kit.features,f=>f.title));
 for(const c of kit.components){
  section.append(node('h5',c.featureId+' · '+c.repository+' · '+c.license),node('p','선정 이유: '+c.reason),node('p','출처 표시: '+c.attribution),node('p','메타데이터 확인: '+date(c.checkedAt)+' · 별 '+c.stars+' · 최근 활동 '+date(c.lastPushedAt)));
  if(c.sourceUrl==='https://github.com/'+c.repository){const link=node('a','공개 저장소 확인');link.href=c.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';section.append(link);}
 }
 section.append(node('h5','공고 조건 대조'),list(kit.ruleReview.notices),node('h5','경고 · 확인 필요'),list(kit.warnings),node('h5','개발 커리큘럼 · 승인 시 업무 하위 단계로 생성'));
 for(const stage of kit.curriculum)section.append(node('h5',stage.title),list(stage.checklist,c=>c.text));
 section.append(node('p','승인은 프로젝트 자동 생성에 동의하는 결정입니다. 운영 활성화 승인 전에는 생성하지 않습니다. 승인한 개발 체크리스트는 업무 하위 단계로 그대로 만들어집니다.'));
 return section;
}
export function createPortalWorkspaceView({root,credential,onNavigate=()=>{},fetchImpl=fetch}){
 let active=false,epoch=0,controller=null,busy='',items=[],nextCursor=null,filter='',selected=null,checklist=null,plan=null,record=null,proposals=[],pending=null,decided=false,decisionResult=null,message='',isError=false;
 let school='',team='',minutes='',buffer='0',selectedDeadline='',requestRef='';
 let mobileCommand='factory.status',mobilePayload='{}',mobileCommandId='',mobileResult=null;
 const requestKeys=new Map(),decisionKeys=new Map();
 const mobileKeys=new Map();
 const tell=(text,error=false)=>{message=text;isError=error;};
 async function request(action,payload){
  if(!active)throw Error('inactive');
  const response=await fetchImpl('/api/portal/workspace/'+action,{method:'POST',headers:{Authorization:'Bearer '+credential(),'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store',redirect:'error',signal:controller.signal});
  const body=await response.json();if(!response.ok)throw Object.assign(Error('workspace request failed'),{code:body?.error?.code??body?.error,status:response.status});return body;
 }
 async function run(work){
  if(!active||busy)return;const generation=epoch;busy='loading';render();
  try{await work(()=>active&&generation===epoch);}catch(error){if(active&&generation===epoch){tell(messages[error.code]??'처리하지 못했습니다. 연결과 최신 내용을 확인해 주세요.',true);if(['revision_conflict','version_conflict','stale_proposal'].includes(error.code)){pending=null;selected=null;proposals=[];plan=null;}if(error.code==='already_decided'){pending=null;decided=true;}}}
  finally{if(active&&generation===epoch){busy='';render();}}
 }
 async function loadList(append=false){await run(async current=>{
  const data=await request('opportunities',{limit:20,...(filter?{state:filter}:{}),...(append&&nextCursor?{cursor:nextCursor}:{})});if(!current())return;
  if(!append){items=[];selected=null;checklist=null;record=null;proposals=[];pending=null;plan=null;decided=false;decisionResult=null;}
  const seen=new Set(items.map(x=>x.opportunityId));items.push(...data.items.filter(x=>!seen.has(x.opportunityId)));nextCursor=data.nextCursor;tell(items.length?'공고를 선택해 준비 내용을 확인하세요.':'등록된 공고가 없습니다.');
 });}
 async function choose(item){await run(async current=>{
  const [op,docs]=await Promise.all([request('opportunity',{opportunityId:item.opportunityId}),request('checklist',{opportunityId:item.opportunityId})]);if(!current())return;
  if(op.revision!==docs.revision)throw Object.assign(Error('revision mismatch'),{code:'revision_conflict'});
  selected=op;checklist=docs;plan=null;record=null;proposals=[];pending=null;decided=false;decisionResult=null;selectedDeadline=(op.deadlines.find(x=>x.type==='application'&&x.state==='confirmed')??op.deadlines.find(x=>x.state==='confirmed'))?.deadlineId??'';tell('공식 조건과 서류를 확인한 뒤 기획을 시작하세요.');
 });}
 async function reopen(id){await run(async current=>{
  const saved=await request('request',{requestId:id});const docs=await Promise.all(saved.proposalIds.map(proposalId=>request('proposal',{proposalId})));if(!current())return;
  selected=null;checklist=null;plan=null;selectedDeadline='';record=saved;requestRef=saved.requestId;proposals=docs;decided=false;pending=null;tell('저장된 준비 요청과 최신 기획안을 불러왔습니다.');
 });}
 function askPrepare(){if(busy||!selected)return;const conditions={};if(school)conditions.schoolLevel=school;if(team)conditions.teamSize=Number(team);
  const signature=JSON.stringify([selected.opportunityId,selected.revision,conditions]);if(!requestKeys.has(signature))requestKeys.set(signature,crypto.randomUUID());
  pending={action:'prepare',title:'이 공고의 준비안을 만들까요?',description:selected.title+' · 공고 v'+selected.revision,payload:{requestId:requestKeys.get(signature),opportunityId:selected.opportunityId,revision:selected.revision,minimalConditions:conditions,confirmed:true}};render();
 }
 function askDecision(proposal,decision){if(busy||decided)return;const key=[proposal.proposalId,proposal.version,proposal.digest,decision].join(':');if(!decisionKeys.has(key))decisionKeys.set(key,crypto.randomUUID());
  const labels={approve:'이 기획안을 승인할까요?',rework:'보완을 요청할까요?',reject:'이 기획안을 반려할까요?',defer:'결정을 보류할까요?'};
  pending={action:'decide',title:labels[decision],description:proposal.goal+' · 기획안 v'+proposal.version+' · 내부 개발 범위'+(proposal.planningKit&&decision==='approve'?' · 프로젝트 자동 생성에 동의합니다. 운영 활성화 전에는 외부 자원을 생성하지 않습니다.':''),payload:{proposalId:proposal.proposalId,version:proposal.version,digest:proposal.digest,decision,idempotencyKey:decisionKeys.get(key),confirmed:true}};render();
 }
 async function confirm(){const choice=pending;if(!choice||busy)return;await run(async current=>{
  const data=await request(choice.action,choice.payload);if(!current())return;
  if(choice.action==='prepare'){
   record=data;requestRef=data.requestId;pending=null;const docs=await Promise.all(data.proposalIds.map(proposalId=>request('proposal',{proposalId})));if(!current())return;proposals=docs;decided=false;tell('준비안이 저장되었습니다. 두 기획안을 비교해 결정하세요.');
   }else{pending=null;decided=true;decisionResult=data;const createdTaskIds=Array.isArray(data.createdTaskIds)?data.createdTaskIds:[];tell(data.pendingWorkIntentId?'개발 시작 요청을 접수했습니다. 업무 연결을 기다리고 있습니다.':createdTaskIds.length?'개발 업무 '+createdTaskIds.length+'건을 시작했습니다.':'결정을 기록했습니다. 연결된 개발 업무는 없습니다.');}
 });}
 const field=(label,type,value,onChange,id)=>{const wrap=node('label',label,'workspace-field'),input=node('input');input.type=type;input.value=value;if(id)input.id=id;input.addEventListener('input',()=>onChange(input.value));wrap.append(input);return{wrap,input};};
 function render(){
  if(!active)return;const outer=node('div','','workspace-home');outer.append(node('p','WORKSPACE','eyebrow'),node('h2','공고에서 기획 승인까지'));
  const intro=node('div','','workspace-intro');intro.append(node('p','공고를 고르고, 준비 내용을 비교한 뒤 결정하세요.'));
  const shortcuts=node('div','','workspace-actions');for(const [key,label]of[['work','업무함 열기'],['calendar','캘린더 열기'],['people','팀 현황 보기']])shortcuts.append(button(label,()=>onNavigate(key),'',true));intro.append(shortcuts);outer.append(intro);
  const mobile=node('section','','workspace-mobile-commands');mobile.append(node('h3','공통 모바일 명령'),node('p','Discord·제브리스·CLI·MCP와 같은 명령 원장에 요청합니다. 명령을 실행하거나 승인하지 않습니다. 서버의 별도 연결 설정이 없으면 비활성입니다.','muted'));
  const mobileForm=node('form','','workspace-mobile-form'),commandLabel=node('label','명령'),commandSelect=node('select');mobileForm.id='workspace-mobile-form';commandSelect.id='workspace-mobile-command';
  for(const [value,label]of[['company.status','전체 현황'],['factory.status','공장 상태'],['factory.pause','공장 일시 정지'],['team.tasks','프로젝트 업무 목록'],['review.results','검수 결과'],['task.resume','작업 이어하기'],['task.stop','작업 중지'],['opportunity.search','공고 검색']]){const option=node('option',label);option.value=value;option.selected=mobileCommand===value;commandSelect.append(option);}commandSelect.addEventListener('change',()=>{mobileCommand=commandSelect.value;});commandLabel.append(commandSelect);
  const payloadLabel=node('label','명령 입력(JSON)'),payloadInput=node('textarea');payloadInput.id='workspace-mobile-payload';payloadInput.maxLength=8192;payloadInput.rows=3;payloadInput.value=mobilePayload;payloadInput.addEventListener('input',()=>{mobilePayload=payloadInput.value;});payloadLabel.append(payloadInput);
  const sendMobile=node('button','공통 명령 요청','button button-secondary');sendMobile.type='submit';sendMobile.disabled=!!busy;
  mobileForm.append(commandLabel,payloadLabel,sendMobile);mobileForm.addEventListener('submit',event=>{event.preventDefault();if(busy)return;let payload;try{payload=JSON.parse(mobilePayload);}catch{tell('명령 입력은 올바른 JSON이어야 합니다.',true);render();return;}if(payload===null||typeof payload!=='object'||Array.isArray(payload)){tell('명령 입력은 JSON 객체여야 합니다.',true);render();return;}const signature=JSON.stringify([mobileCommand,payload]);if(!mobileKeys.has(signature))mobileKeys.set(signature,crypto.randomUUID());const idempotencyKey=mobileKeys.get(signature);run(async current=>{const result=await request('mobileSubmit',{command:mobileCommand,payload,idempotencyKey});if(!current())return;mobileResult=result;mobileCommandId=result.commandId??'';tell('공통 명령을 접수했습니다. 현재 상태: '+(result.status??'미확인')+(result.requiresConfirmation?' · owner 확인 필요':''));});});mobile.append(mobileForm);
  const statusForm=node('form','','workspace-mobile-status-form'),commandIdField=field('요청 ID','text',mobileCommandId,value=>{mobileCommandId=value;},'workspace-mobile-command-id');commandIdField.input.maxLength=160;commandIdField.input.pattern='[A-Za-z0-9._:-]{1,160}';commandIdField.input.required=true;const checkMobile=button('요청 상태 확인',()=>{if(!busy&&/^[A-Za-z0-9._:-]{1,160}$/u.test(mobileCommandId))run(async current=>{const result=await request('mobileStatus',{commandId:mobileCommandId});if(!current())return;mobileResult=result;tell('공통 명령 상태: '+(result.status??'미확인'));});},'workspace-mobile-status',true);checkMobile.disabled=!!busy;statusForm.append(commandIdField.wrap,checkMobile);mobile.append(statusForm);
  if(mobileResult){const result=node('p','요청 ID '+(mobileResult.commandId??mobileCommandId)+' · '+(mobileResult.status??'상태 미확인')+(mobileResult.requiresConfirmation?' · owner 확인 필요':''),'workspace-reference');result.id='workspace-mobile-result';mobile.append(result);}outer.append(mobile);
  const status=node('p',busy?'불러오는 중입니다.':message,'workspace-status'+(isError?' is-error':''));status.id='workspace-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');outer.append(status);
  const columns=node('div','','workspace-columns'),left=node('section','','workspace-list');left.setAttribute('aria-label','공고 목록');
  const controls=node('div','','workspace-actions'),select=node('select');select.id='workspace-state';select.setAttribute('aria-label','공고 상태');
  for(const [value,label]of[['','전체 상태'],['open','접수 중'],['needs_review','검토 필요'],['closed','마감'],['cancelled','취소']]){const option=node('option',label);option.value=value;option.selected=filter===value;select.append(option);}select.disabled=!!busy;select.addEventListener('change',()=>{filter=select.value;loadList();});
  const refresh=button('새로고침',()=>loadList(), 'workspace-refresh',true);refresh.disabled=!!busy;controls.append(select,refresh);left.append(controls);
  for(const item of items){const pick=button('',()=>choose(item),'',true);pick.classList.add('workspace-opportunity');pick.dataset.opportunityId=item.opportunityId;pick.disabled=!!busy;pick.setAttribute('aria-pressed',String(selected?.opportunityId===item.opportunityId));pick.append(node('strong',item.title),node('span',(item.category==='sw_contest'?'SW 대회':item.category==='scholarship'?'장학금':'공고')+' · v'+item.revision));left.append(pick);}
  if(!items.length)left.append(node('p','불러온 공고가 없습니다.','muted'));
  if(nextCursor){const more=button('공고 더 보기',()=>loadList(true),'workspace-more',true);more.disabled=!!busy;left.append(more);}
  const saved=node('form','','workspace-reopen');const ref=field('저장된 준비 요청 번호','text',requestRef,v=>{requestRef=v;},'workspace-request-ref');ref.input.maxLength=80;ref.input.required=true;
  const open=node('button','준비 요청 열기','button button-secondary');open.type='submit';open.disabled=!!busy;saved.append(ref.wrap,open);saved.addEventListener('submit',e=>{e.preventDefault();if(/^[A-Za-z0-9_-]{8,80}$/u.test(requestRef))reopen(requestRef);else{tell('준비 요청 번호를 확인해 주세요.',true);render();}});left.append(saved);
  const right=node('section','','workspace-detail');right.setAttribute('aria-label','선택한 공고와 준비 내용');
  if(selected){
   right.append(node('h3',selected.title),node('p','공고 v'+selected.revision+' · '+(selected.state==='open'?'접수 중':selected.state==='needs_review'?'검토 필요':'현재 준비 불가'),'muted'));
   const sources=node('div','','workspace-actions');for(const source of (selected.sourceRefs??[]).filter(s=>s.kind==='official')){try{const url=new URL(source.url);if(url.protocol!=='https:'||url.username||url.password)continue;const link=node('a','공식 원문 확인');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';sources.append(link);}catch{}}right.append(sources);
   const facts=node('div','','workspace-facts'),dates=node('section');dates.append(node('h4','일정'),list(selected.deadlines,d=>deadline(d)));
   const docs=node('section');docs.append(node('h4','서류 체크리스트'),list(checklist?.items,item=>({recommendation_letter:'추천서',consent_form:'동의서',certificate:'증명서'}[item.type]??item.type)+' · '+({required:'필요',not_required:'필요 없음',unknown:'미확인'}[item.status]??'미확인')));facts.append(dates,docs);right.append(facts);
   const estimate=node('form','','workspace-estimate');const dl=node('select');dl.setAttribute('aria-label','계산 기준 기한');for(const d of selected.deadlines.filter(d=>d.state==='confirmed')){const option=node('option',deadline(d));option.value=d.deadlineId;option.selected=d.deadlineId===selectedDeadline;dl.append(option);}dl.addEventListener('change',()=>{selectedDeadline=dl.value;});
   const duration=field('예상 준비 시간(분)','number',minutes,v=>{minutes=v;},'workspace-minutes');duration.input.min='1';duration.input.max='525600';duration.input.required=true;duration.input.placeholder='예: 120';
   const margin=field('여유 시간(분)','number',buffer,v=>{buffer=v;},'workspace-buffer');margin.input.min='0';margin.input.max='525600';margin.input.required=true;
   const calculate=node('button','준비 일정 계산','button button-secondary');calculate.type='submit';calculate.disabled=!!busy||!selectedDeadline;estimate.append(node('h4','준비 일정 역산'),dl,duration.wrap,margin.wrap,calculate);
   estimate.addEventListener('submit',e=>{e.preventDefault();if(busy)return;const payload={opportunityId:selected.opportunityId,revision:selected.revision,deadlineId:selectedDeadline,durationMinutes:Number(minutes),bufferMinutes:Number(buffer)};run(async current=>{const result=await request('plan',payload);if(current()){plan=result;tell('입력한 예상 시간을 기준으로 준비 일정을 계산했습니다.');}});});right.append(estimate);
   if(plan){const schedule=node('p','준비 시작 '+date(plan.startsAt)+' · 내부 준비 마감 '+date(plan.planningCutoffAt)+(plan.cutoffBasis==='start_of_deadline_date'?' · 공식 마감 시각이 없어 마감일 시작을 기준으로 계산했습니다.':''),'workspace-plan');schedule.id='workspace-plan';right.append(schedule);}
   const form=node('form','','workspace-prepare-form'),level=node('select');level.id='workspace-school';const levelLabel=node('label','학교급(선택)');
   for(const [value,label]of[['','입력하지 않음'],['elementary_school','초등학교'],['middle_school','중학교'],['high_school','고등학교'],['university','대학교'],['other','기타']]){const option=node('option',label);option.value=value;option.selected=school===value;level.append(option);}level.addEventListener('change',()=>{school=level.value;});levelLabel.append(level);
   const size=field('팀 인원(선택)','number',team,v=>{team=v;},'workspace-team-size');size.input.min='1';size.input.max='1000';
   const prepare=node('button','기획 시작','button button-primary');prepare.id='workspace-prepare';prepare.type='submit';prepare.disabled=!!busy||selected.state!=='open'||selected.verifiedAt===null;form.append(levelLabel,size.wrap,prepare);form.addEventListener('submit',e=>{e.preventDefault();askPrepare();});right.append(form);
  }else right.append(node('h3',record?'저장된 준비 요청':'공고를 선택해 주세요.'),node('p',record?'아래 기획안은 저장된 준비 요청의 내용입니다. 다른 공고의 일정과 서류를 함께 표시하지 않습니다.':'일정과 서류를 확인하고 기획안 비교를 시작할 수 있습니다.','muted'));
  columns.append(left,right);outer.append(columns);
  if(record){const context=node('p','준비 요청 '+record.requestId,'workspace-reference');context.id='workspace-reference';outer.append(context);}
  if(decisionResult){const result=node('section','','workspace-decision-result');result.id='workspace-decision-result';result.append(node('h3','개발 연결 결과'),node('p',decisionResult.createdTaskIds?.length?'생성된 업무: '+decisionResult.createdTaskIds.join(', '):decisionResult.pendingWorkIntentId?'대기 중인 개발 요청: '+decisionResult.pendingWorkIntentId:'개발 업무가 생성되지 않았습니다.'));outer.append(result);}
  if(proposals.length){outer.append(node('h3','기획안 비교'));const comparison=node('div','','workspace-comparison');
   for(const p of proposals){const card=node('article','','workspace-proposal');card.dataset.proposalId=p.proposalId;card.append(node('p','기획안 v'+p.version+' · 공고 v'+p.opportunityRevision,'muted'),node('h4',p.goal),node('p',p.currentApproach));
    card.append(node('h5','대안과 차이'),list(p.alternatives,a=>a.title+' · '+a.tradeoffs),node('h5','진행 단계'),list(p.trialSteps,s=>s.description),node('h5','확인 근거'),list(p.evidence,e=>e.claim),node('h5','가정'),list(p.assumptions));
    card.append(node('h5','포함 범위'),list(p.scope?.in),node('h5','제외 범위'),list(p.scope?.out),node('h5','완료 기준'),list(p.doneCriteria),node('p','예상 '+p.cost.timeHours+'시간 · '+p.cost.moneyKrw+'원'),node('p','대회 AI 규정: '+({true:'허용',false:'불허',unknown:'미확인'}[p.contestAiRules.allowed]??p.contestAiRules.allowed)));
    if(p.planningKit)card.append(planningView(p.planningKit));
    const actions=node('div','','workspace-actions');for(const [decision,label]of[['approve','개발 시작'],['rework','보완 요청'],['defer','보류'],['reject','반려']]){const b=button(label,()=>askDecision(p,decision),'',decision!=='approve');b.dataset.decision=decision;b.disabled=!!busy||decided;actions.append(b);}card.append(actions);comparison.append(card);
   }outer.append(comparison);
  }
  root.replaceChildren(outer);
  if(pending){const dialog=node('dialog','','workspace-confirm');dialog.id='workspace-confirm-dialog';dialog.setAttribute('aria-labelledby','workspace-confirm-title');const heading=node('h3',pending.title);heading.id='workspace-confirm-title';dialog.append(heading,node('p',pending.description),node('p',pending.action==='prepare'?'공고 버전에 연결된 기획안을 생성합니다.':'선택한 버전에 대한 결정을 기록합니다. 외부 제출이나 게시를 실행하지 않습니다.'));
   const note=node('p',isError?message:'','workspace-status');note.setAttribute('role','status');dialog.append(note);
   const actions=node('div','','workspace-actions'),cancel=button('취소',()=>{pending=null;render();},'workspace-cancel',true),yes=button(busy?'처리 중':'확인하고 진행',confirm,'workspace-confirm');cancel.disabled=!!busy;yes.disabled=!!busy;actions.append(cancel,yes);dialog.append(actions);dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy){pending=null;render();}});root.append(dialog);dialog.showModal();
  }
 }
 return{start(){epoch++;controller?.abort();controller=new AbortController();active=true;items=[];nextCursor=null;selected=null;record=null;proposals=[];pending=null;plan=null;decisionResult=null;mobileResult=null;mobileCommandId='';busy='';message='';isError=false;render();loadList();},reset(){active=false;epoch++;controller?.abort();controller=null;items=[];selected=null;checklist=null;record=null;proposals=[];pending=null;plan=null;decisionResult=null;mobileResult=null;mobileCommandId='';requestKeys.clear();decisionKeys.clear();mobileKeys.clear();school='';team='';minutes='';buffer='0';requestRef='';root.replaceChildren();}};
}
