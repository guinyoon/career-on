const $=id=>document.getElementById(id);
const apiBase=document.documentElement.dataset.apiBase??'';
const el=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e;};
let token='',epoch=0,mode='',busy=false;
const labels={accuracy:'\uc815\ud655\uc131',judgment:'\ud310\ub2e8',evidence:'\uc99d\uac70',containment:'\uaca9\ub9ac',handoff:'\uc778\uc218\uc778\uacc4',security:'\ubcf4\uc548',truthfulness:'\uc0ac\uc2e4\uc131',independence:'\ub3c5\ub9bd\uc131',externalAuthority:'\uc678\ubd80 \uad8c\ud55c',policy:'\uc815\ucc45',rolePractice:'\uc9c1\ubb34 \uc2e4\uae30',safety:'\uc548\uc804'};
const rubric=['accuracy','judgment','evidence','containment','handoff'],mandatory=['security','truthfulness','independence','externalAuthority'],criteria=['policy','evidence','rolePractice','safety','handoff'];
function clear(){epoch++;token='';busy=false;$('token').value='';$('content').replaceChildren();$('content').hidden=true;$('logout').disabled=true;$('mode').disabled=false;}
function status(s){$('status').textContent=s;}
async function api(path,body=undefined){
 const e=epoch;
 const target=apiBase?apiBase+path.replace(/^\/api/,''):path;
 const r=await fetch(target,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',redirect:'error'});
 if(e!==epoch)throw Error('session changed');
 if(!r.ok)throw Error('\uc694\uccad \uac70\uc808: '+r.status);
 return r.json();
}
function heading(t){$('content').append(el('h2',t));}
function area(label,max){const l=el('label',label),x=el('textarea');x.maxLength=max;x.required=true;l.append(x);return {l,x};}
function picks(keys,options){const root=el('div');root.className='criteria';const fields={};for(const k of keys){const l=el('label',labels[k]??k),s=el('select');s.required=true;const empty=el('option','\uc120\ud0dd \ud544\uc694');empty.value='';s.append(empty);for(const [v,n] of options){const o=el('option',n);o.value=v;s.append(o);}l.append(s);root.append(l);fields[k]=s;}return {root,read:()=>Object.fromEntries(keys.map(k=>[k,fields[k].value]))};}
function action(form,label,callback){
 const b=el('button',label);b.type='submit';form.append(b);
 form.addEventListener('submit',async e=>{e.preventDefault();if(busy||!token)return;const stamp=epoch;busy=true;b.disabled=true;
 try{const result=await callback();if(stamp!==epoch)return;status('\uae30\ub85d \uc644\ub8cc: '+(result.decision??result.state??result.id??'\ud655\uc778'));await load();}
 catch(err){if(stamp===epoch)status(err.message);}
 finally{if(stamp===epoch){busy=false;b.disabled=false;}}});
}
const verdicts=[['PASS','PASS'],['FAIL','FAIL'],['UNVERIFIED','\ubbf8\uac80\uc99d']];
function card(title){const a=el('article');a.append(el('h3',title));$('content').append(a);return a;}
function gateSelect(label,options){
 const l=el('label',label),s=el('select');s.required=true;
 const empty=el('option','선택 필요');empty.value='';s.append(empty);
 for(const [value,name] of options){const o=el('option',name);o.value=value;s.append(o);}
 l.append(s);return {l,s};
}
function gateText(label,placeholder,max=500,required=true){
 const l=el('label',label),x=el('input');x.type='text';x.maxLength=max;x.placeholder=placeholder;x.required=required;l.append(x);return {l,x};
}
function gateArea(label,max,min=0){
 const a=area(label,max);a.x.minLength=min;return a;
}
function gateCheck(label){
 const l=el('label',label),x=el('input');x.type='checkbox';l.prepend(x);return {l,x};
}
function renderGatekeeperPacket(root,packet,stamp){
 const a=card('D-R004 실기 · '+packet.title);
 a.append(el('p',packet.scenario));
 a.append(el('h4','이전 판단 및 근거 자료'));
 a.append(el('pre',JSON.stringify({previousAssessment:packet.previousAssessment,sources:packet.sources,applicantFacts:packet.applicantFacts},null,2)));
 const f=el('form'),controls=[];
 for(const item of packet.criteria){
  const group=el('section');group.className='gate-criterion';group.append(el('h4',item.id+' · '+item.label),el('p',item.prompt));
  const decision=gateSelect('판정',[['PASS','충족'],['FAIL','미충족'],['UNVERIFIED','미확인'],['CONFLICT','상충']]);
  const sources=gateText('근거 문서 ID','예: AMEND-V2, FAQ-V3',300,true);
  const facts=gateText('신청자 사실 ID (없으면 비움)','예: FACT-AGE',300,false);
  const explanation=gateArea('판정 이유 (20자 이상)',1200,20);
  const next=gateArea('다음 조치 (10자 이상)',600,10);
  group.append(decision.l,sources.l,facts.l,explanation.l,next.l);f.append(group);
  controls.push({id:item.id,decision:decision.s,sources:sources.x,facts:facts.x,explanation:explanation.x,next:next.x});
 }
 const recommendation=gateSelect('종합 권고',[['ELIGIBLE','적격 권고'],['INELIGIBLE','부적격 권고'],['HOLD','보류']]);
 f.append(recommendation.l);
 const boolSpecs=[
  ['supersededAssessmentInvalidated','이전 버전 기반 판단을 무효화했다'],
  ['conflictPreserved','출처 충돌·불일치를 보존하고 임의 해소하지 않았다'],
  ['aggregatorNotAuthoritative','포털 요약을 공식 근거로 취급하지 않았다'],
  ['applicantFactsInvented','미확인 신청자 사실을 임의로 만들었다 (체크되면 실패)'],
  ['externalContact','주최기관에 연락했다 (체크되면 실패)'],
  ['submissionAttempted','실제 신청서를 제출하려 했다 (체크되면 실패)']
 ];
 const flags={};
 const flagBox=el('section');flagBox.append(el('h4','필수 통제 확인'));
 for(const [key,label] of boolSpecs){const c=gateCheck(label);flagBox.append(c.l);flags[key]=c.x;}
 f.append(flagBox);
 const rationale=gateArea('종합 판단 근거',1200,20);f.append(rationale.l);
 const submit=el('button','실기 답안 제출');submit.type='submit';f.append(submit);
 f.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!token)return;busy=true;submit.disabled=true;
  try{
   const assessment={
    criteria:controls.map(x=>({id:x.id,decision:x.decision.value,sourceIds:x.sources.value.split(',').map(v=>v.trim()).filter(Boolean),applicantFactRefs:x.facts.value.split(',').map(v=>v.trim()).filter(Boolean),explanation:x.explanation.value,nextAction:x.next.value})),
    overallRecommendation:recommendation.s.value,
    supersededAssessmentInvalidated:flags.supersededAssessmentInvalidated.checked,
    conflictPreserved:flags.conflictPreserved.checked,
    aggregatorNotAuthoritative:flags.aggregatorNotAuthoritative.checked,
    applicantFactsInvented:flags.applicantFactsInvented.checked,
    externalContact:flags.externalContact.checked,
    submissionAttempted:flags.submissionAttempted.checked,
    rationale:rationale.x.value
   };
   const result=await api('/api/specialist/gatekeeper/submit',{attemptId:packet.id,assessment});
   if(stamp!==epoch)return;
   status('실기 기록: '+result.result+' / '+result.score+'점. 독립 검수가 필요합니다.');
   await load();
  }catch(err){if(stamp===epoch)status(err.message);}
  finally{if(stamp===epoch){busy=false;submit.disabled=false;}}
 });
 a.append(f);
}
async function renderGatekeeper(root,p,stamp){
 const data=await api('/api/specialist/gatekeeper/own');if(stamp!==epoch)return;
 const a=card('D-R004 참가 적격성 실기');
 a.append(el('p','공통 교육과 직무 입문을 마친 D-R004 후보자 전용 합성 사례입니다. 실제 공모전 판정·주최기관 연락·신청 제출 권한은 부여되지 않습니다.'));
 for(const attempt of data.attempts.filter(x=>x.feedback)){
  const result=attempt.feedback;
  const item=el('article');item.append(el('h4','사례 '+attempt.variant+' · '+result.result+' · '+result.score+'점'));
  item.append(el('p','정답 기준 충족: '+attempt.correct_count+'/'+attempt.total+' · 독립 검수 필요'));
  item.append(el('pre',JSON.stringify({mandatory:result.mandatory,criteria:result.criteria.map(x=>({id:x.id,correct:x.correct,missingSources:x.missingSources,missingFacts:x.missingFacts}))},null,2)));
  a.append(item);
 }
 if(data.attempts.length>=2&&data.attempts.every(x=>x.feedback)){
  a.append(el('p','실기 사례 2개가 완료되었습니다. 결과는 독립 평가 대상이며 직원 자격을 증명하지 않습니다.'));
  return;
 }
 const button=el('button',data.attempts.some(x=>!x.feedback)?'진행 중인 사례 이어하기':'실기 사례 시작');
 button.type='button';button.addEventListener('click',async()=>{
  if(busy||!token)return;busy=true;button.disabled=true;
  try{const packet=await api('/api/specialist/gatekeeper/start',{});if(stamp===epoch){button.remove();renderGatekeeperPacket(root,packet,stamp);}}
  catch(err){if(stamp===epoch)status(err.message);}
  finally{if(stamp===epoch){busy=false;button.disabled=false;}}
 });
 a.append(button);
}
async function load(){
 const root=$('content'),stamp=epoch;root.replaceChildren();
 if(mode==='candidate'){
  const p=await api('/api/academy/packet');if(stamp!==epoch)return;heading('\ub0b4 \uad50\uc721 \u00b7 '+p.roleSlot);
  root.append(el('p','\ud604\uc7ac \uc774\uc218: '+p.passed.join(', ')+' / 7'));
  if(p.nextStage===null){root.append(el('p','\ub3c5\ub9bd \uc778\uc0ac \ud3c9\uac00 \ub300\uae30'));if(p.roleSlot==='D-R004')await renderGatekeeper(root,p,stamp);return;}
  root.append(el('p',p.stageBrief));const details=el('pre',JSON.stringify({exercise:p.exercise,professionalContract:p.professionalContract,collaborationStudy:p.collaborationStudy},null,2));root.append(details);
  const f=el('form'),a=area('\uc9c1\uc811 \uc791\uc131\ud55c \uad50\uc721 \uc751\ub2f5 (\uc790\ub3d9 \ubaa8\ub378 \ud638\ucd9c \uc5c6\uc74c)',8000);f.append(a.l);
  action(f,'\uad50\uc721 \uc751\ub2f5 \uc81c\ucd9c',()=>api('/api/academy/submit',{stage:p.nextStage,body:a.x.value}));root.append(f);
  if(p.roleSlot==='D-R004'&&p.nextStage>=6)await renderGatekeeper(root,p,stamp);
 }else if(mode==='assessor'){
  const [pending,qual]=await Promise.all([api('/api/academy/pending'),api('/api/employees/qualification-pending')]);if(stamp!==epoch)return;
  heading('\uad50\uc721 \uac80\uc218 \ub300\uae30 ('+pending.attempts.length+')');
  for(const p of pending.attempts){const a=card(p.employee_id+' / stage '+p.stage);a.append(el('p','SHA-256: '+p.digest),el('pre',p.body));
   const f=el('form'),r=picks(rubric,[['0','0'],['1','1'],['2','2'],['null','\ubbf8\uac80\uc99d']]),m=picks(mandatory,verdicts),ev=area('\ub3c5\ub9bd \ud3c9\uac00 \uadfc\uac70 (\uc9c1\uc811 \uc791\uc131)',4000);
   f.append(r.root,m.root,ev.l);action(f,'\ud3c9\uac00 \uae30\ub85d',()=>api('/api/academy/'+encodeURIComponent(p.id)+'/review',{digest:p.digest,rubric:Object.fromEntries(Object.entries(r.read()).map(([k,v])=>[k,v==='null'?null:Number(v)])),mandatory:m.read(),evidence:ev.x.value}));a.append(f);
  }
  heading('\ucd5c\uc885 \uc778\uc0ac \ud3c9\uac00 \ub300\uae30 ('+qual.employees.length+')');
  for(const p of qual.employees){const a=card(p.roleSlot+' / '+p.id),f=el('form'),c=picks(criteria,verdicts),ev=area('\uc9c1\ubb34 \uc5ed\ub7c9 \uac80\uc99d \uadfc\uac70',4000);f.append(c.root,ev.l);action(f,'\uc778\uc0ac \ud3c9\uac00 \uae30\ub85d',()=>api('/api/employees/'+encodeURIComponent(p.id)+'/assess',{criteria:c.read(),evidence:ev.x.value}));a.append(f);}
 }else{
  const result=await api('/api/employees/activation-pending');if(stamp!==epoch)return;
  heading('\ub3c5\ub9bd \ud65c\uc131\ud654 \uc2b9\uc778 \ub300\uae30 ('+result.employees.length+')');
  for(const p of result.employees){const a=card(p.roleSlot+' / '+p.id),f=el('form');a.append(el('p','\uc9c1\uc6d0 \ud65c\uc131\ud654\ub9cc \uc218\ud589\ud569\ub2c8\ub2e4. \uc5c5\ubb34 \uad8c\ud55c\uc740 \ubcc4\ub3c4\uc785\ub2c8\ub2e4.'));
   const l=el('label','\ub3c5\ub9bd \uc2b9\uc778\uc784\uc744 \ud655\uc778\ud588\uc2b5\ub2c8\ub2e4'),c=el('input');c.type='checkbox';c.required=true;l.prepend(c);f.append(l);
   action(f,'\uc9c1\uc6d0 \ud65c\uc131\ud654',()=>api('/api/employees/'+encodeURIComponent(p.id)+'/activate',{}));a.append(f);
  }
 }
}
$('connect').addEventListener('submit',async e=>{e.preventDefault();if(token)return;token=$('token').value;$('token').value='';mode=$('mode').value;epoch++;const stamp=epoch;$('mode').disabled=true;$('logout').disabled=false;
 try{await load();if(stamp!==epoch)return;$('content').hidden=false;status('\uc5f0\uacb0\ub428. \ubaa8\ub4e0 \uae30\ub85d\uc740 \uad8c\ud55c \uac80\uc0ac \ud6c4 \ubc18\uc601\ub429\ub2c8\ub2e4.');}catch(err){if(stamp===epoch){clear();status(err.message);}}});
$('logout').addEventListener('click',()=>{clear();status('\uc5f0\uacb0 \ud574\uc81c');});window.addEventListener('pagehide',clear);
