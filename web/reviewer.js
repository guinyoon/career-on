const $=id=>document.getElementById(id);
let token='',current=null,generation=0,refreshGeneration=0;
const stateLabel={prepared:'GPT 결과 대기',submitted_for_review:'독립 검수 대기',accepted:'독립 검수 통과',rejected:'수정 요청',stale:'원본 업무 변경',integrity_error:'무결성 확인 실패 · 관리자 확인 필요',approved:'최종 승인'};
const el=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;};
function status(value,error=false){$('app-status').textContent=value??'';$('app-status').classList.toggle('error',error);}
function clearDetail(){
 current=null;$('review-detail').hidden=true;
 for(const id of ['review-meta','review-title','review-prompt','review-response','review-audit','capability-note'])$(id).textContent='';
 $('review-note').value='';$('approval-note').value='';
 $('review-controls').hidden=true;$('approval-controls').hidden=true;
}
async function api(path,method='GET',body){
 const response=await fetch(path.startsWith('/api/')?path:'/api'+path,{method,headers:{Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),cache:'no-store',redirect:'error'});
 if(!response.ok){let message='요청을 처리하지 못했습니다.';try{const error=(await response.json()).error;message=({'admin required':'관리자 권한이 필요합니다.','independent reviewer required':'작성자와 다른 독립 검수자 권한이 필요합니다.','independent approver required':'검수자와 다른 최종 승인자 권한이 필요합니다.','independent review must pass before final approval':'독립 검수 통과 후에만 최종 승인할 수 있습니다.','result already has a final approver':'이미 다른 최종 승인자가 승인했습니다.','task_or_project_version_changed':'원본 업무가 변경되어 다시 검수해야 합니다.'})[error]??error??message;}catch{}const e=Error(message);e.status=response.status;throw e;}
 return response.json();
}
function renderList(items){
 const root=$('review-list');root.replaceChildren();
 const pending=(items??[]).filter(item=>item.status==='submitted_for_review'||(item.status==='accepted'&&!item.approved));
 $('queue-count').textContent=String(pending.length);
 if(!pending.length){root.append(el('p','empty','현재 처리할 GPT 결과가 없습니다.'));return;}
 for(const item of pending){
  const card=el('article','queue-item'),body=el('div'),button=el('button','quiet','열기');
  body.append(el('strong','',item.taskTitle??item.taskId),el('small','',item.roleSlot+' · '+item.employeeId+' · '+(stateLabel[item.status]??item.status)));
  button.type='button';button.addEventListener('click',()=>loadHandoff(item.id));
  card.append(body,button);root.append(card);
 }
}
function renderAudit(entries){
 const root=$('review-audit');root.replaceChildren();
 if(!entries?.length){root.append(el('p','muted','기록이 없습니다.'));return;}
 for(const item of entries){
  const row=el('article','audit-item');
  row.append(el('strong','',({prepared:'프롬프트 생성',result_submitted:'GPT 결과 제출',reviewed:'독립 검수',final_approved:'최종 승인',stale:'원본 변경 감지'})[item.action]??item.action),el('small','',new Date(item.at).toLocaleString('ko-KR')+' · '+item.actor));
  const detail=item.detail??{};if(detail.note)row.append(el('p','',detail.note));
  root.append(row);
 }
}
async function loadHandoff(id){
 const g=generation;
 try{
  const [data,audit]=await Promise.all([api('/api/gpt-handoffs/'+encodeURIComponent(id)),api('/api/gpt-handoffs/'+encodeURIComponent(id)+'/audit')]);
  if(g!==generation)return;current=data;$('review-detail').hidden=false;
  $('review-meta').textContent=data.id+' · '+data.employeeId+' · '+(stateLabel[data.status]??data.status);
  $('review-title').textContent=data.taskId+' 결과 검수';
  $('review-prompt').textContent=data.prompt??'';$('review-response').textContent=data.response??'';
  $('review-note').value='';$('approval-note').value='';renderAudit(audit.history??[]);
  $('review-controls').hidden=!data.canReview;$('approval-controls').hidden=!data.canApprove;
  if(data.approved){$('capability-note').textContent='최종 승인 완료 · '+data.approvedBy+' · '+new Date(data.approvedAt).toLocaleString('ko-KR')+' · 업무 완료나 외부 제출은 별도 승인입니다.';}
  else if(data.canReview){$('capability-note').textContent='독립 검수 권한이 확인되었습니다. 작성자·직원 계정과 다른 권한입니다.';}
  else if(data.canApprove){$('capability-note').textContent='최종 승인 권한이 확인되었습니다. 독립 검수자와 다른 계정입니다.';}
  else if(data.status==='submitted_for_review'){$('capability-note').textContent='이 계정은 해당 업무의 독립 검수자가 아닙니다.';}
  else if(data.status==='accepted'){$('capability-note').textContent='독립 검수 통과 · 별도 최종 승인 권한이 필요합니다.';}
  else{$('capability-note').textContent='현재 계정으로 처리할 수 있는 단계가 아닙니다.';}
 }catch(error){if(g===generation)status(error.message,true);}
}
async function refresh(){
 const g=generation,r=++refreshGeneration;
 try{const data=await api('/api/gpt-handoffs');if(g!==generation||r!==refreshGeneration)return;renderList(data.handoffs??[]);if(current){const latest=(data.handoffs??[]).find(x=>x.id===current.id);if(!latest)clearDetail();}}
 catch(error){if(g===generation)status(error.message,true);}
}
async function submitReview(decision){
 if(!current)return;const note=$('review-note').value.trim();
 if(!note){status('검수 의견을 입력하세요.',true);$('review-note').focus();return;}
 const button=decision==='accept'?$ ('accept-result'):$('reject-result');button.disabled=true;
 try{await api('/api/gpt-handoffs/'+encodeURIComponent(current.id)+'/review','POST',{decision,note});await refresh();await loadHandoff(current.id);status(decision==='accept'?'독립 검수 통과를 기록했습니다. 최종 승인을 기다립니다.':'수정 요청을 기록했습니다.');}
 catch(error){status(error.message,true);}finally{button.disabled=false;}
}
async function submitApproval(){
 if(!current)return;const note=$('approval-note').value.trim();
 if(!note){status('최종 승인 근거를 입력하세요.',true);$('approval-note').focus();return;}
 const button=$('approve-result');button.disabled=true;
 try{await api('/api/gpt-handoffs/'+encodeURIComponent(current.id)+'/approve','POST',{note});await refresh();await loadHandoff(current.id);status('최종 승인을 기록했습니다. 원래 업무 상태와 외부 제출은 변경하지 않았습니다.');}
 catch(error){status(error.message,true);}finally{button.disabled=false;}
}
function logout(){
 generation++;refreshGeneration++;token='';clearDetail();$('review-token').value='';$('review-list').replaceChildren();$('queue-count').textContent='0';$('review-app').hidden=true;$('login-panel').hidden=false;$('logout').disabled=true;status('');
}
$('login-form').addEventListener('submit',async event=>{
 event.preventDefault();const candidate=$('review-token').value.trim();$('review-token').value='';$('login-error').textContent='';
 if(!/^[A-Za-z0-9_-]{43}$/.test(candidate)){$('login-error').textContent='토큰 형식이 올바르지 않습니다.';return;}
 token=candidate;
 try{await api('/api/gpt-handoffs');$('login-panel').hidden=true;$('review-app').hidden=false;$('logout').disabled=false;$('session-label').textContent='별도 검수·승인 권한 세션';await refresh();}
 catch(error){token='';$('login-error').textContent=error.message;}
});
$('refresh').addEventListener('click',refresh);
$('logout').addEventListener('click',logout);
$('accept-result').addEventListener('click',()=>submitReview('accept'));
$('reject-result').addEventListener('click',()=>submitReview('reject'));
$('approve-result').addEventListener('click',submitApproval);
window.addEventListener('pagehide',()=>{token='';current=null;});
