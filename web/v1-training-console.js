import {parseTrainingBatch,submitTrainingBatch} from './training-batch.mjs';
(()=>{
'use strict';
const $=id=>document.getElementById(id);
let token=null;
let candidates=[];
let requests=[];
const status=(message,kind='')=>{const node=$('status');node.textContent=message;node.dataset.kind=kind;};
const node=(tag,className,text)=>{const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=String(text);return e;};
async function api(path,body){
 if(!token)throw Error('관리자 연결이 필요합니다.');
 const response=await fetch(path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',redirect:'error'});
 let payload={};try{payload=await response.json();}catch{}
 if(!response.ok)throw Error(payload.error??('HTTP '+response.status));
 return payload;
}
function candidateState(c){
 if(c.state==='active')return '활성화 완료';
 if(c.pendingReviews>0)return '독립 검수 대기';
 if(c.nextStage===null)return '최종 역량 평가 대기';
 return '교육 '+c.passed.length+'/7';
}
function renderCandidates(data){
 candidates=data.candidates??[];
 const root=$('candidate-list');root.replaceChildren();
 for(const c of candidates){
  const card=node('article','candidate-card');
  const head=node('div','candidate-card-head');
  head.append(node('strong','',c.roleSlot+' · '+(c.role??'역할 미등록')));
  const state=node('span','candidate-state',candidateState(c));head.append(state);card.append(head);
  const progress=node('div','candidate-progress');
  const passed=Array.isArray(c.passed)?c.passed.length:0;
  progress.append(node('span','',passed+' / 7 단계 통과'));
  const bar=node('div','progress-track');const fill=node('span','progress-fill');fill.style.width=(Math.max(0,Math.min(7,passed))/7*100)+'%';bar.append(fill);progress.append(bar);card.append(progress);
  const details=node('dl','candidate-details');
  for(const [label,value] of [['직원 상태',c.state],['다음 단계',c.nextStage??'최종 평가'],['검수 대기',c.pendingReviews],['계정 활성',c.credentialActive?'예':'아니오']]){
   details.append(node('dt','',label),node('dd','',value));
  }
  card.append(details);root.append(card);
 }
 if(!candidates.length)root.append(node('p','empty-state','등록된 후보가 없습니다.'));
}
function renderQueue(data){
 requests=data.jobs??[];
 const summary=$('queue-summary');summary.replaceChildren();
 const skipped=data.skipped??[];
 summary.append(node('strong','',requests.length+'개 교육 요청 준비 · '+(data.created??0)+'개 신규 생성'));
 summary.append(node('p','',skipped.length?skipped.map(x=>x.roleSlot+': '+x.status).join(' / '):'대기 중인 후보 없음'));
 const root=$('queue-list');root.replaceChildren();
 if(!requests.length){
  root.append(node('p','empty-state','현재 새 교육 요청을 만들 수 있는 직원이 없습니다. 이전 단계의 독립 검수가 끝나면 다시 준비하세요.'));
  return;
 }
 for(const request of requests){
  const card=node('article','training-request');
  const title=node('h3','',request.roleSlot+' · '+request.stage+'단계 · '+request.attempt+'회차');
  card.append(title,node('p','request-meta','요청 ID '+request.id+' · '+(request.created?'새 요청':'기존 요청 재사용')));
  const promptLabel=node('label','','ChatGPT에 붙여넣을 교육 프롬프트');
  const prompt=node('textarea','prompt-text');prompt.readOnly=true;prompt.rows=14;prompt.value=request.prompt;
  const promptActions=node('div','request-actions');
  const copy=node('button','','프롬프트 복사');copy.type='button';
  copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(request.prompt);status(request.roleSlot+' '+request.stage+'단계 프롬프트를 복사했습니다.','success');}catch{prompt.focus();prompt.select();status('클립보드 접근이 차단되어 프롬프트를 선택했습니다. Ctrl+C로 복사하세요.','warning');}});
  const open=node('a','','ChatGPT 새 대화 열기');open.href='https://chatgpt.com/';open.target='_blank';open.rel='noopener noreferrer';
  promptActions.append(copy,open);card.append(promptLabel,prompt,promptActions);
  const providerLabel=node('label','','응답을 생성한 도구 (사용자 선언)');
  const provider=node('select','provider-select');
  for(const [value,label] of [['gpt','ChatGPT / GPT 수동 제출']]){const option=node('option','',label);option.value=value;provider.append(option);}
  const responseLabel=node('label','','실제 응답 붙여넣기');
  const response=node('textarea','response-text');response.rows=10;response.maxLength=7600;response.placeholder='ChatGPT 새 대화에서 생성된 실제 응답을 그대로 붙여넣으세요. 내용을 지어내거나 요약해서 제출하지 마세요.';
  const submit=node('button','','응답 제출');submit.type='button';
  const result=node('p','submission-result','제출 전: 모델 출처와 역량은 검증되지 않습니다.');
  submit.addEventListener('click',async()=>{
   if(!response.value.trim()){status('응답 내용을 붙여넣어 주세요.','warning');response.focus();return;}
   submit.disabled=true;result.textContent='현재 후보·단계·요청 해시를 재검증하고 제출 중입니다.';
   try{
    const saved=await api('/api/portal/training/'+request.id+'/submit',{provider:provider.value,body:response.value});
    result.textContent='제출 완료 · '+saved.status+' · 출처 미검증 · 독립 검수 대기';
    response.readOnly=true;provider.disabled=true;submit.textContent='제출 완료';
    status(request.roleSlot+' '+request.stage+'단계 응답을 후보 계정으로 등록했습니다.','success');
    await refreshCandidates();
   }catch(error){result.textContent='제출 실패: '+error.message;submit.disabled=false;status(error.message,'error');}
  });
  card.append(providerLabel,provider,responseLabel,response,submit,result);root.append(card);
 }
}
async function refreshCandidates(){
 const data=await api('/api/portal/training/candidates');renderCandidates(data);return data;
}
$('login').addEventListener('submit',async event=>{
 event.preventDefault();token=$('admin-token').value;
 try{await refreshCandidates();$('dashboard').hidden=false;$('logout').disabled=false;$('admin-token').value='';$('admin-token').disabled=true;$('login').querySelector('button').disabled=true;status('관리자 연결 완료. 후보 자격과 검수 상태를 확인할 수 있습니다.','success');}
 catch(error){token=null;status('연결 실패: '+error.message,'error');}
});
$('logout').addEventListener('click',()=>{
 token=null;candidates=[];requests=[];$('dashboard').hidden=true;$('logout').disabled=true;$('admin-token').disabled=false;$('login').querySelector('button').disabled=false;$('admin-token').value='';$('candidate-list').replaceChildren();$('queue-list').replaceChildren();status('연결을 해제했습니다. 관리자 토큰은 브라우저 저장소에 보관하지 않습니다.');
});
$('refresh').addEventListener('click',async()=>{try{await refreshCandidates();status('직원 교육 현황을 새로고침했습니다.','success');}catch(error){status(error.message,'error');}});
$('prepare').addEventListener('click',async()=>{
 $('prepare').disabled=true;
 try{const result=await api('/api/portal/training/prepare',{});renderQueue(result);await refreshCandidates();status('교육 요청 준비 완료. 실제 모델 응답을 별도 대화에서 생성해 제출하세요.','success');}
 catch(error){status('교육 요청 준비 실패: '+error.message,'error');}
 finally{$('prepare').disabled=false;}
});
$('batch-export').addEventListener('click',()=>{
 if(!token||!requests.length){status('먼저 교육 요청을 준비하세요.','warning');return;}
 const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,requests:requests.map(r=>({requestId:r.id,roleSlot:r.roleSlot,stage:r.stage,prompt:r.prompt}))},null,2)],{type:'application/json'}));
 const a=node('a');a.href=url;a.download='guinyoon-academy-requests.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
$('batch-import').addEventListener('click',async()=>{
 const file=$('batch-file').files?.[0],session=token,button=$('batch-import');if(!session||!file||file.size>260000){status('교육 응답 JSON 파일을 선택하세요.','warning');return;}
 button.disabled=true;try{const rows=parseTrainingBatch(await file.text(),requests);const results=await submitTrainingBatch(rows,{api,isCurrent:()=>token===session});if(token!==session)return;await refreshCandidates();const n=results.filter(x=>x.submitted).length;status('등록 '+n+'건 · 실패 '+(results.length-n)+'건 · 독립 검수 필요','success');}
 catch(e){if(token===session)status(e.message,'error');}finally{button.disabled=false;$('batch-file').value='';}
});
window.addEventListener('pagehide',()=>{token=null;candidates=[];requests=[];});
})();
