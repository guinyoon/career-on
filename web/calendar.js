import { initWork } from './work.js';
import { initOps } from './ops.js';
const $=id=>document.getElementById(id);
let token='',current=new Date(Date.now()+9*3600000).toISOString().slice(0,7),generation=0;
function el(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;}
const labels={application_deadline:'접수 마감',result:'결과 발표',finalist_event:'본선',presentation_deadline:'발표자료 마감',briefing:'설명회',travel:'이동',internal_deadline:'내부 마감',meeting:'회의',other:'기타'};
function summary(e){return (e.origin==='task'?'업무 마감':labels[e.kind]??e.kind)+' · '+e.title;}
function card(e){
 const box=el('article',null,'event');box.append(el('strong',summary(e)));
 if(e.origin==='task'){box.append(el('p',e.start+' · '+e.projectId+' · 업무에서 수정 · 내부 마감'));const b=el('button','프로젝트 업무 열기');b.type='button';b.addEventListener('click',()=>work.openProject(e.projectId).catch(err=>{$('status').textContent=err.message;}));box.append(b);return box;}
 const condition=e.condition==='finalist'?' · 본선 진출 조건부':'';
 const state={tentative:'확인 필요',confirmed:'확정',cancelled:'취소'}[e.status];
 const fmt=v=>new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'}).format(new Date(v));
 const when=e.dateKind==='unknown'?'날짜 미정':e.dateKind==='day'?(e.start===e.end?e.start:e.start+' ~ '+e.end):(e.start===e.end?fmt(e.start):fmt(e.start)+' ~ '+fmt(e.end));
 box.append(el('p',when+' · '+state+condition));
 if(e.supersededByApprovedBrief)box.append(el('p','잠정 포털 기록 · 현재 승인된 공고 마감을 우선 확인하세요.'));
 if(e.origin==='contest_brief'){
  box.append(el('p','검수·승인된 공고 계획에서 연결된 마감 · '+(e.deadlineElapsed?'마감 경과':'진행 중')+' · 자동 사실 확인 아님'));
  for(const r of e.sourceReferences??[]){const a=el('a','검수 출처 '+r.sourceId);a.href=r.sourceUrl;a.target='_blank';a.rel='noopener noreferrer';box.append(a);}
  const b=el('button','프로젝트 업무 열기');b.type='button';b.addEventListener('click',()=>work.openProject(e.projectId).catch(err=>{$('status').textContent=err.message;}));box.append(b);return box;
 }
 if(e.venue)box.append(el('p','장소: '+e.venue));
 if(e.travelNote)box.append(el('p','이동: '+e.travelNote));
 box.append(el('p','참석: '+({pending:'확인 대기',accepted:'참석 예정',declined:'불참',attended:'참석 완료',not_required:'해당 없음'}[e.attendance]??e.attendance)));
 if(e.sourceUrl){const a=el('a','원본 출처 ('+e.sourceType+')');a.href=e.sourceUrl;a.target='_blank';a.rel='noopener noreferrer';box.append(a);}
 const editBtn=el('button','수정');editBtn.type='button';editBtn.addEventListener('click',()=>edit(e));box.append(editBtn);
 const historyBtn=el('button','변경 이력');historyBtn.type='button';historyBtn.addEventListener('click',()=>showHistory(e));box.append(historyBtn);
 return box;
}
function render(events){
 $('month').textContent=current.replace('-','년 ')+'월';$('grid').replaceChildren();$('pending').replaceChildren();$('details').replaceChildren();
 for(const name of ['일','월','화','수','목','금','토'])$('grid').append(el('div',name,'weekday'));
 const [y,m]=current.split('-').map(Number);const first=new Date(Date.UTC(y,m-1,1));const days=new Date(Date.UTC(y,m,0)).getUTCDate();
 for(let i=0;i<first.getUTCDay();i++)$('grid').append(el('div',null,'blank'));
 for(let d=1;d<=days;d++){
   const date=current+'-'+String(d).padStart(2,'0'),cell=el('div',null,'day');cell.append(el('span',String(d),'number'));
   for(const e of events.filter(e=>e.startDay&&e.startDay<=date&&e.endDay>=date)) cell.append(el('div',summary(e)+(e.supersededByApprovedBrief?' (이전 잠정 기록)':'')+(e.condition==='finalist'?' (조건부)':'')+(e.status==='confirmed'?'':e.status==='cancelled'?' (취소)':' (미확정)'),e.status==='confirmed'?'chip':'chip tentative'));
   $('grid').append(cell);
 }
 const pending=events.filter(e=>e.dateKind==='unknown'||e.status==='tentative');
 const dated=events.filter(e=>e.dateKind!=='unknown');
 if(!pending.length)$('pending').append(el('p','해당 일정 없음'));
 if(!dated.length)$('details').append(el('p','등록된 일정 없음'));
 pending.forEach(e=>$('pending').append(card(e)));dated.forEach(e=>$('details').append(card(e)));
}
async function load(){
 const g=++generation;$('calendar').hidden=true;$('status').textContent='조회 중…';
 try{
  const r=await fetch('/api/calendar?month='+encodeURIComponent(current),{headers:{Authorization:'Bearer '+token},cache:'no-store'});
  if(!r.ok)throw Error('조회 실패 ('+r.status+')');
  const data=await r.json();if(g!==generation)return;render(data.events);$('calendar').hidden=false;$('status').textContent='조회 완료 · 실제 등록된 일정만 표시';
 }catch(e){if(g===generation)$('status').textContent=e.message;}
}
const ops=initOps(()=>token);
const work=initWork(()=>token,async()=>{await load();await ops.refresh();});
$('refresh-ops').addEventListener('click',()=>ops.refresh());
$('connect').addEventListener('submit',e=>{e.preventDefault();token=$('token').value.trim();$('token').value='';$('editor').hidden=true;$('history').hidden=true;selected=null;load();work.refresh();ops.refresh();});
function move(n){const [y,m]=current.split('-').map(Number);current=new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);load();}
$('prev').addEventListener('click',()=>move(-1));$('next').addEventListener('click',()=>move(1));


const form=$('edit'),fields=form.elements;
let selected=null;
const toLocal=v=>new Date(Date.parse(v)+9*3600000).toISOString().slice(0,16);
function setMode(){
 const unknown=fields.dateKind.value==='unknown',timed=fields.dateKind.value==='time';
 for(const name of ['start','end']){
  fields[name].type=timed?'datetime-local':'date';
  fields[name].disabled=unknown;
 }
 fields.start.required=!unknown;
}
function edit(event=null){
 selected=event;form.reset();
 fields.status.value='tentative';fields.condition.value='none';fields.attendance.value='not_required';fields.dateKind.value='unknown';
 if(event){
  for(const name of ['projectId','title','kind','dateKind','sourceType','sourceUrl','condition','attendance','venue','travelNote','notes','status','evidence','resultEvidence'])fields[name].value=event[name]??'';
  setMode();fields.start.value=event.start?(event.dateKind==='time'?toLocal(event.start):event.start):'';
  fields.end.value=event.end?(event.dateKind==='time'?toLocal(event.end):event.end):'';
  fields.checkedAt.value=event.checkedAt?toLocal(event.checkedAt):'';
 }
 setMode();$('editor-title').textContent=event?'일정 수정 · v'+event.version:'새 일정 등록';$('editor').hidden=false;
 $('editor').scrollIntoView({block:'start'});fields.title.focus();
}
$('new-event').addEventListener('click',()=>edit());$('cancel-edit').addEventListener('click',()=>{$('editor').hidden=true;selected=null;});
fields.dateKind.addEventListener('change',()=>{fields.start.value='';fields.end.value='';setMode();});
fields.kind.addEventListener('change',()=>{if(fields.kind.value==='finalist_event'){fields.condition.value='finalist';fields.attendance.value='pending';}});
form.addEventListener('submit',async e=>{
 e.preventDefault();const event={};
 for(const name of ['projectId','title','kind','dateKind','sourceType','condition','attendance','status'])event[name]=fields[name].value;
 for(const name of ['sourceUrl','venue','travelNote','notes','evidence','resultEvidence'])event[name]=fields[name].value.trim()||null;
 event.checkedAt=fields.checkedAt.value?fields.checkedAt.value+':00+09:00':null;
 for(const name of ['start','end'])event[name]=event.dateKind==='unknown'||!fields[name].value?null:fields[name].value+(event.dateKind==='time'?':00+09:00':'');
 const before=selected,button=$('save-event');button.disabled=true;$('edit-status').textContent='저장 중…';
 try{
  const r=await fetch('/api/calendar'+(before?'/'+before.id:''),{method:before?'PUT':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(before?{expectedVersion:before.version,event}:event)});
  const data=await r.json();if(!r.ok)throw Error(data.error);
  $('editor').hidden=true;selected=null;$('edit-status').textContent='';await load();await ops.refresh();
 }catch(e){$('edit-status').textContent=e.message;}finally{button.disabled=false;}
});
async function showHistory(e){
 const root=$('history');root.replaceChildren(el('p','변경 이력 조회 중…'));root.hidden=false;
 try{
  const r=await fetch('/api/calendar/'+e.id+'/history',{headers:{Authorization:'Bearer '+token}});
  const data=await r.json();if(!r.ok)throw Error(data.error);
  root.replaceChildren(el('h2',e.title+' · 변경 이력'));
  for(const h of data.history){const d=el('article',null,'event');d.append(el('strong','v'+h.version+' · '+h.actor),el('p',h.at),el('p',h.data.start??'날짜 미정'),el('p',h.data.status+' / '+h.data.attendance));root.append(d);}
 }catch(e){root.replaceChildren(el('p',e.message));}
}
