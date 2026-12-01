const $=id=>document.getElementById(id);
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined&&value!==null)n.textContent=value;if(cls)n.className=cls;return n;};
const states={plan_created:'업무 계획 생성',awaiting_official_review:'공식 공고 확인 대기',duplicate_review:'중복 검토 필요'};
let token='',items=[],generation=0;
async function api(path,method='GET',body){
 const r=await fetch(path,{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});
 const data=await r.json();if(!r.ok)throw Error(data.error+' ('+r.status+')');return data;
}
function linkNode(item){
 const a=el('a',item.host||item.url);a.href=item.url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function taskNode(task){
 const box=el('article',null,'task'),head=el('div',null,'task-head');
 const candidateCount=task.assignment?.candidateCount??0;
 const owner=task.assignment?.employeeId?'담당 직원 '+task.assignment.employeeId:candidateCount?'자격 확인 후보 '+candidateCount+'명 · 업무 권한 승인 필요':'직무 후보 '+task.roleSlot+' · 담당자 대기';
 head.append(el('strong',(task.order??'')+' '+task.title),el('span',owner,'state'));
 box.append(head,el('p',task.roleSlot+' · '+task.alias+' · '+task.status));
 box.append(el('p','완료 기준: '+task.acceptance));
 if(task.prerequisites?.length){
  const waiting=task.prerequisites.filter(x=>x.status!=='completed');
  box.append(el('p',waiting.length?'선행 업무 완료 대기: '+waiting.map(x=>x.title).join(', '):'선행 업무 모두 완료','dependency-state'));
 }
 if(task.assignment?.reason)box.append(el('p',task.assignment.reason));
 return box;
}
function detail(item){
 const root=$('detail');root.hidden=false;root.replaceChildren();
 const head=el('div',null,'detail-head');head.append(el('span',item.workOrderNo+' · '+(states[item.status]??item.status),'tag'),el('h2',item.title),el('p','프로젝트 '+item.projectId+' · 분류 '+item.classification+' · 접수 '+new Date(item.createdAt).toLocaleString('ko-KR')));
 root.append(head,el('p','창립자 원문: '+item.originalText));
 const urls=el('div',null,'links');for(const u of item.links)urls.append(linkNode(u));if(item.links.length)root.append(el('h3','제공 링크'),urls);
 root.append(el('h3','자동 구성된 업무 · '+item.plan.tasks.length+'건'));
 const list=el('div',null,'task-list');for(const t of item.plan.tasks)list.append(taskNode(t));root.append(list);
 const reconcile=el('button','선행 업무 확인 및 대기 해제');reconcile.type='button';reconcile.disabled=!item.plan.tasks.some(t=>t.status==='blocked'&&t.dependsOn?.length);
 reconcile.addEventListener('click',async()=>{const g=generation;reconcile.disabled=true;$('submit-status').textContent='선행 업무 완료 여부와 작업 버전을 확인하고 있습니다…';try{const r=await api('/api/special-instructions/'+encodeURIComponent(item.id)+'/reconcile','POST',{});if(g!==generation)return;detail(r);const count=r.reconciliation?.releasedTaskIds?.length??0;$('submit-status').textContent=count?'선행 업무 확인 완료 · '+count+'개 후속 업무를 대기 해제했습니다.':'아직 완료된 선행 업무가 없습니다. 기존 업무 상태는 유지했습니다.';}catch(e){if(g===generation){$('submit-status').textContent='업무 대기 상태를 갱신하지 못했습니다. '+e.message;reconcile.disabled=false;}}});
 root.append(reconcile);
 if(item.reconciliation)root.append(el('p',item.reconciliation.releasedTaskIds?.length?'dependency-success':'muted',item.reconciliation.releasedTaskIds?.length?'이번 확인에서 '+item.reconciliation.releasedTaskIds.length+'개 업무가 대기 해제되었습니다.':'선행 업무가 완료되면 다시 확인할 수 있습니다.'));
 const links=el('div',null,'work-links'),messenger=el('a','', 'AI 직원 · GPT 업무 작업대 열기');messenger.href='/messenger';links.append(messenger);root.append(links);
 const warning=el('div','업무는 선행 업무 완료 후 순서대로 열립니다. 실제 직원 배정은 유효한 자격과 작업별 권한이 확인된 경우에만 확정됩니다. GPT Plus는 수동 전달이며 외부 제출·연락·결제는 별도 승인 전까지 차단됩니다.','warning');root.append(warning);
 const audit=el('button','감사 이력 보기');audit.type='button';audit.addEventListener('click',async()=>{const g=generation;try{const r=await api('/api/special-instructions/'+item.id+'/audit');if(g!==generation)return;const box=el('div',null,'task-list');for(const h of r.history)box.append(el('p',h.action+' · '+new Date(h.at).toLocaleString('ko-KR')+' · '+JSON.stringify(h.detail)));root.append(box);}catch(e){if(g===generation)$('submit-status').textContent=e.message;}});root.append(audit);
 root.scrollIntoView({behavior:'smooth',block:'start'});
}
function card(item){
 const box=el('article',null,'instruction-card');box.append(el('strong',item.workOrderNo+' · '+item.title));
 box.append(el('div',(states[item.status]??item.status)+' · '+item.classification+' · 업무 '+item.plan.tasks.length+'건','instruction-meta'));
 box.append(el('p','프로젝트 '+item.projectId+' · 링크 '+item.links.length+'개'));
 const b=el('button','업무 분해 결과 보기');b.type='button';b.addEventListener('click',()=>detail(item));box.append(b);return box;
}
function render(){
 $('count').textContent=items.length+'건';
 $('instruction-list').replaceChildren(...(items.length?items.map(card):[el('p','접수된 특별 지시가 없습니다.','muted')]));
}
async function refresh(){
 const g=++generation;$('connection-status').textContent='접수함 조회 중…';
 try{const r=await api('/api/special-instructions');if(g!==generation)return;items=r.instructions;$('desk').hidden=false;render();$('connection-status').textContent='연결 완료 · 특별 지시 접수함';}
 catch(e){if(g===generation)$('connection-status').textContent=e.message;}
}
$('connect').addEventListener('submit',e=>{e.preventDefault();token=$('token').value.trim();$('token').value='';$('logout').disabled=false;$('refresh').disabled=false;refresh();});
$('refresh').addEventListener('click',refresh);
$('logout').addEventListener('click',()=>{generation++;token='';items=[];$('desk').hidden=true;$('token').value='';$('instruction').value='';$('instruction-list').replaceChildren();$('detail').replaceChildren();$('detail').hidden=true;$('submit-status').textContent='';$('submit-instruction').disabled=false;$('logout').disabled=true;$('refresh').disabled=true;$('connection-status').textContent='연결 해제됨';});
$('instruction-form').addEventListener('submit',async e=>{
 e.preventDefault();const instruction=$('instruction').value.trim();if(!instruction){$('submit-status').textContent='지시 내용 또는 HTTPS 링크를 입력해 주세요.';return;}
 const g=generation,button=$('submit-instruction');button.disabled=true;$('submit-status').textContent='원문 보존 · 링크 추출 · 업무 유형 분류 · 프로젝트와 업무 생성 중…';
 try{const r=await api('/api/special-instructions','POST',{requestKey:crypto.randomUUID(),instruction,links:[]});if(g!==generation)return;$('instruction').value='';detail(r);$('submit-status').textContent='접수 완료 · '+r.workOrderNo+' · 업무 '+r.plan.tasks.length+'건';button.disabled=false;await refresh();}
 catch(err){if(g===generation)$('submit-status').textContent=err.message;}finally{if(g===generation)button.disabled=false;}
});
window.addEventListener('pagehide',()=>{token='';});
