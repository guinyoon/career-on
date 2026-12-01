import {parseGptResultImport,importGptResults} from './gpt-result-import.mjs';
const $=id=>document.getElementById(id);
const stateLabel={prepared:'ChatGPT 결과 대기',submitted_for_review:'독립 검수 대기',accepted:'독립 검수 통과 · 최종 승인 대기',rejected:'수정 요청',stale:'업무 버전 변경',integrity_error:'무결성 확인 실패 · 관리자 확인 필요'};
const providerLabel={chatgpt_manual:'GPT · ChatGPT Plus 수동 전달',openai_api:'OpenAI API (잠금)',codex:'Codex (추후)',claude:'Claude (추후)',unassigned:'미배정'};
const auditLabel={assignment_changed:'AI 직원 배정 변경',prepared:'GPT 업무 프롬프트 생성',result_submitted:'GPT 결과 등록',reviewed:'독립 검수',final_approved:'최종 승인',stale:'업무 버전 변경으로 만료'};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};

export function initGptWorkbench({api,setStatus}){
 let people=[],assignments=[],tasks=[],handoffs=[],current=null,generation=0,refreshGeneration=0;
 const employees=()=>{const eligible=new Set(assignments.filter(a=>a.selectable===true).map(a=>a.employeeId));return people.filter(p=>p.employeeId&&p.state==='active'&&eligible.has(p.employeeId));};
 function fillEmployeeSelects(){
  const available=employees();
  for(const id of ['assignment-employee','handoff-employee']){
   const select=$(id);select.replaceChildren();
   for(const p of available){const option=el('option','',p.roleSlot+' · '+p.employeeId);option.value=p.employeeId;select.append(option);}
   select.disabled=!available.length;
  }
  $('ai-assignment-form').querySelector('button[type=submit]').disabled=!available.length;
 }
 function setPeople(next){people=Array.isArray(next)?next:[];fillEmployeeSelects();renderAssignments();renderTasks();}
 function fillHandoffEmployees(){
  const select=$('handoff-employee'),previous=select.value;select.replaceChildren();
  const available=assignments.filter(x=>x.provider==='chatgpt_manual'&&x.status==='active'&&x.principalActive!==false&&x.selectable===true);
  for(const p of available){const option=el('option','',p.roleSlot+' · '+p.employeeId);option.value=p.employeeId;select.append(option);}
  select.disabled=!available.length;if(available.some(x=>x.employeeId===previous))select.value=previous;
 }
 function assignmentFor(employeeId){return assignments.find(x=>x.employeeId===employeeId)??null;}
 function renderAudit(container,entries,kind){
  container.replaceChildren();container.hidden=false;
  container.append(el('h3','audit-heading',kind==='assignment'?'직원 AI 배정 변경 이력':'GPT 업무 처리 이력'));
  if(!entries.length){container.append(el('p','muted','아직 기록이 없습니다.'));return;}
  for(const entry of entries){
   const item=el('article','audit-item'),head=el('strong','',auditLabel[entry.action]??entry.action),meta=el('small','',new Date(entry.at).toLocaleString()+' · '+entry.actor),detail=el('p','',JSON.stringify(entry.detail));
   item.append(head,meta,detail);container.append(item);
  }
 }
 async function loadAssignmentAudit(employeeId){
  const g=generation,panel=$('ai-assignment-audit');panel.hidden=false;panel.replaceChildren(el('p','muted','배정 이력을 불러오는 중입니다.'));
  try{const data=await api('/api/ai-assignments/'+encodeURIComponent(employeeId)+'/audit');if(g!==generation)return;renderAudit(panel,data.history??[],'assignment');}
  catch(e){if(g===generation)panel.replaceChildren(el('p','error',e.message??'배정 이력을 불러오지 못했습니다.'));}
 }
 function renderAssignments(){
  const root=$('ai-assignment-list');if(!root)return;root.replaceChildren();
  const list=assignments.length?assignments:employees().map(p=>({employeeId:p.employeeId,roleSlot:p.roleSlot,provider:'unassigned',status:'disabled'}));
  if(!list.length){root.append(el('p','muted','배정할 수 있는 직원이 없습니다.'));return;}
  for(const a of list){
   const card=el('article','ai-assignment-card'),left=el('div'),right=el('div');
   left.append(el('strong','',a.roleSlot+' · '+a.employeeId),el('small','',providerLabel[a.provider]??a.provider));
   right.append(el('span','ai-state',a.status==='active'?(a.selectable?'배정됨':'배정 차단 · 자격 확인 필요'):(a.selectable?'미배정':'자격 검증 필요')));
   const history=el('button','quiet','기록');history.type='button';history.addEventListener('click',()=>{$('assignment-employee').value=a.employeeId;$('assignment-provider').value=a.provider??'unassigned';loadAssignmentAudit(a.employeeId);});
   const choose=el('button','quiet','선택');choose.type='button';choose.disabled=a.selectable!==true;choose.addEventListener('click',()=>{$('assignment-employee').value=a.employeeId;$('assignment-provider').value=a.provider??'unassigned';});
   right.append(history,choose);card.append(left,right);root.append(card);
  }
  const selected=$('assignment-employee').value;
  if(selected){const a=assignmentFor(selected);$('assignment-provider').value=a?.provider??'unassigned';}
 }
 function renderTasks(){
  const select=$('handoff-task');if(!select)return;
  const employee=employees().find(p=>p.employeeId===$('handoff-employee').value);
  const currentValue=select.value;select.replaceChildren();
  if(!employee){select.append(el('option','','자격 검증된 직원을 먼저 확보하세요.'));select.disabled=true;$('create-gpt-handoff').disabled=true;return;}
  const available=tasks.filter(t=>!t.roleSlot||t.roleSlot===employee.roleSlot);
  if(!available.length){select.append(el('option','',tasks.length?'선택한 직원 직무에 맞는 업무가 없습니다.':'전달 가능한 내부 업무가 없습니다.'));select.disabled=true;$('create-gpt-handoff').disabled=true;return;}
  select.disabled=false;$('create-gpt-handoff').disabled=false;select.append(el('option','','업무를 선택하세요'));
  for(const task of available){const option=el('option','',task.title+' · '+task.projectTitle+(task.roleSlot?' · '+task.roleSlot:''));option.value=task.id;select.append(option);}
  if(available.some(t=>t.id===currentValue))select.value=currentValue;
 }
 function renderHandoffs(){
  const root=$('gpt-handoff-history');root.replaceChildren();
  if(!handoffs.length){root.append(el('p','muted','아직 GPT 업무 전달 이력이 없습니다.'));return;}
  for(const h of handoffs){
   const card=el('article','gpt-handoff-card'),left=el('div'),right=el('div');
   left.append(el('strong','',h.taskTitle??h.taskId),el('small','',h.roleSlot+' · '+h.employeeId+' · '+new Date(h.createdAt).toLocaleString()));
   right.append(el('span','ai-state',h.approved?'최종 승인 완료':stateLabel[h.status]??h.status));
   const open=el('button','quiet','열기');open.type='button';open.addEventListener('click',()=>loadHandoff(h.id));right.append(open);
   card.append(left,right);root.append(card);
  }
 }
 async function loadHandoff(id){
  const g=generation;
  try{
   const [data,auditData]=await Promise.all([api('/api/gpt-handoffs/'+encodeURIComponent(id)),api('/api/gpt-handoffs/'+encodeURIComponent(id)+'/audit')]);if(g!==generation)return;current=data;
   renderAudit($('gpt-handoff-audit'),auditData.history??[],'handoff');
   $('gpt-handoff-detail').hidden=false;$('gpt-prompt').value=data.prompt??'';
   $('gpt-response').value=data.response??'';
   $('gpt-handoff-meta').textContent=data.id+' · '+data.employeeId+' · '+(data.approved?'최종 승인 완료':stateLabel[data.status]??data.status)+' · 모델 호출 없음';
   $('gpt-review-gate-note').hidden=data.status!=='submitted_for_review';
   $('gpt-result-form').hidden=data.status!=='prepared';
   setStatus('GPT 업무 전달을 불러왔습니다. ChatGPT 결과는 자동 반영되지 않습니다.');
  }catch(e){if(g===generation)setStatus(e.message??'GPT 업무를 불러오지 못했습니다.',true);}
 }
 async function refresh(){
  const g=generation,r=++refreshGeneration;
  const [a,p,h]=await Promise.all([api('/api/ai-assignments'),api('/api/projects'),api('/api/gpt-handoffs')]);if(g!==generation||r!==refreshGeneration)return;
  assignments=a.assignments??[];handoffs=h.handoffs??[];
  fillEmployeeSelects();fillHandoffEmployees();
  const projects=(p.projects??[]).filter(x=>['development','contest','business','research','internal'].includes(x.kind)&&['intake','active'].includes(x.status));
  const taskLists=await Promise.all(projects.map(x=>api('/api/projects/'+encodeURIComponent(x.id)+'/tasks')));if(g!==generation||r!==refreshGeneration)return;
  tasks=taskLists.flatMap((result,i)=>(result.tasks??[]).filter(t=>['open','in_progress','rework'].includes(t.status)).map(t=>({...t,projectTitle:projects[i].title,projectId:projects[i].id})));
  renderAssignments();renderTasks();renderHandoffs();
  if(current){const latest=handoffs.find(x=>x.id===current.id);if(!latest)current=null;}
 }
 async function clear(){
  if($('gpt-import-file'))$('gpt-import-file').value='';if($('gpt-import-button'))$('gpt-import-button').disabled=false;
  generation++;refreshGeneration++;people=[];assignments=[];tasks=[];handoffs=[];current=null;
  for(const id of ['ai-assignment-list','gpt-handoff-history','ai-assignment-audit','gpt-handoff-audit'])$(id)?.replaceChildren();
  $('ai-assignment-audit').hidden=true;$('gpt-handoff-audit').hidden=true;
  for(const id of ['assignment-employee','handoff-employee','handoff-task'])$(id)?.replaceChildren();
  $('gpt-handoff-detail').hidden=true;$('gpt-prompt').value='';$('gpt-response').value='';$('gpt-review-gate-note').hidden=true;
  $('ai-assignment-form').querySelector('button[type=submit]').disabled=false;$('create-gpt-handoff').disabled=false;$('gpt-result-form').querySelector('button[type=submit]').disabled=false;
 }
 $('ai-assignment-form').addEventListener('submit',async e=>{
  e.preventDefault();const employeeId=$('assignment-employee').value,provider=$('assignment-provider').value;
  if(!employeeId)return;
  const model=provider==='chatgpt_manual'?'chatgpt-selected-in-chat':null;
  const g=generation,button=$('ai-assignment-form').querySelector('button[type=submit]');button.disabled=true;
  try{await api('/api/ai-assignments','POST',{employeeId,provider,model});if(g!==generation)return;await refresh();setStatus('직원별 AI 배정을 저장했습니다. GPT는 ChatGPT Plus 수동 전달 모드입니다.');}
  catch(e){if(g===generation)setStatus(e.message??'AI 배정을 저장하지 못했습니다.',true);}
  finally{if(g===generation)button.disabled=false;}
 });
 $('handoff-employee').addEventListener('change',renderTasks);
 $('gpt-handoff-form').addEventListener('submit',async e=>{
  e.preventDefault();const employeeId=$('handoff-employee').value,task=tasks.find(x=>x.id===$('handoff-task').value);
  if(!employeeId||!task){setStatus('직원과 전달할 업무를 선택하세요.',true);return;}
  const g=generation,button=$('create-gpt-handoff');button.disabled=true;
  try{
   const result=await api('/api/gpt-handoffs','POST',{employeeId,taskId:task.id,expectedTaskVersion:task.version,requestKey:crypto.randomUUID()});if(g!==generation)return;
   await refresh();await loadHandoff(result.id);
   setStatus('GPT 업무 프롬프트를 만들었습니다. 복사해 ChatGPT에서 처리하세요. 모델은 호출하지 않았습니다.');
  }catch(e){if(g===generation)setStatus(e.message??'GPT 업무 전달을 만들지 못했습니다.',true);}
  finally{if(g===generation)button.disabled=false;}
 });
 $('copy-gpt-prompt').addEventListener('click',async()=>{
  const g=generation,value=$('gpt-prompt').value;if(!value)return;
  try{await navigator.clipboard.writeText(value);if(g===generation)setStatus('GPT 업무 프롬프트를 복사했습니다. ChatGPT에서 붙여넣으세요.');}
  catch{if(g===generation)setStatus('클립보드 접근이 차단되었습니다. 프롬프트 상자에서 직접 복사하세요.',true);}
 });
 $('gpt-result-form').addEventListener('submit',async e=>{
  e.preventDefault();if(!current)return;
  const responseText=$('gpt-response').value.trim();if(!responseText){setStatus('ChatGPT 결과를 붙여넣으세요.',true);return;}
  const g=generation,handoffId=current.id,button=$('gpt-result-form').querySelector('button[type=submit]');button.disabled=true;
  try{
   await api('/api/gpt-handoffs/'+encodeURIComponent(handoffId)+'/result','POST',{responseText,requestKey:crypto.randomUUID()});if(g!==generation)return;
   await refresh();await loadHandoff(handoffId);setStatus('GPT 결과를 독립 검수 대기열에 등록했습니다. 업무는 아직 완료되지 않았습니다.');
  }catch(e){if(g===generation)setStatus(e.message??'GPT 결과를 등록하지 못했습니다.',true);}
  finally{if(g===generation)button.disabled=false;}
 });

 $('gpt-import-button')?.addEventListener('click',async()=>{
  const file=$('gpt-import-file')?.files?.[0],button=$('gpt-import-button'),g=generation;if(!file||file.size>1360000){setStatus('결과 JSON 파일을 선택하세요. (최대 8건)',true);return;}
  button.disabled=true;try{const rows=parseGptResultImport(await file.text());const outcomes=await importGptResults(rows,{api,isCurrent:()=>g===generation,hash:async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('')});if(g!==generation)return;await refresh();setStatus('가져오기: 신규 '+outcomes.filter(x=>x.status==='registered').length+'건 · 기존 '+outcomes.filter(x=>x.status==='already_registered').length+'건 · 실패 '+outcomes.filter(x=>x.status==='not_registered').length+'건. 실제 모델 출처는 검증되지 않았습니다.');}catch(e){if(g===generation)setStatus(e.message,true);}finally{if(g===generation){button.disabled=false;$('gpt-import-file').value='';}}
 });
 $('refresh-gpt-handoffs').addEventListener('click',()=>refresh().catch(e=>setStatus(e.message??'GPT 이력을 새로고침하지 못했습니다.',true)));
 return {setPeople,refresh,clear};
}
