// Project/task UI shares the in-memory authentication token with the calendar.
const by=id=>document.getElementById(id);
const el=(tag,value,cls)=>{const e=document.createElement(tag);if(value!=null)e.textContent=value;if(cls)e.className=cls;return e;};
const states={intake:'접수',active:'진행',on_hold:'보류',completed:'완료',cancelled:'취소',open:'대기',in_progress:'진행 중',blocked:'차단',in_review:'검수 대기',rework:'보완'};
const preparationGates={eligibility:'자격 대조',documents:'서류 목록',recommendation_and_essay:'추천서·자기소개서',submission_readiness:'제출 준비 검수',practice_plan:'연습 계획',practice_attempt:'실기 연습',practice_review:'채점·회고'};
const actions={open:[['in_progress','시작'],['blocked','보류'],['cancelled','취소']],in_progress:[['in_review','검수 요청'],['blocked','보류'],['cancelled','취소']],blocked:[['open','재개 대기'],['cancelled','취소']],rework:[['in_progress','보완 시작'],['blocked','보류'],['cancelled','취소']]};
const departments={A:'대표이사실',B:'경영전략·운영',C:'세계전략연구',D:'공모전',E:'트렌드',F:'일반사업',G:'크리에이티브',H:'기술개발',I:'재무회계',J:'독립 감사',K:'영업·홍보',L:'정보자산',M:'인사·플랫폼',N:'정보보호'};
export function initWork(getToken,refreshCalendar){
 let projects=[],selected=null,generation=0,taskEdit=null,projectEdit=null,requestKey=null;
 const root=by('work'),pf=by('project-form'),tf=by('task-form');
 for(const f of [pf,tf])for(const [id,name] of Object.entries(departments)){
   const o=el('option',id+' · '+name);o.value=id;f.elements.department.append(o);
 }
 async function api(path,method='GET',body){
  const r=await fetch(path,{method,headers:{Authorization:'Bearer '+getToken(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
  const d=await r.json();if(!r.ok)throw Error(d.error+' ('+r.status+')');return d;
 }
 function msg(s){by('work-status').textContent=s;}
 function btn(name,fn){const b=el('button',name);b.type='button';b.addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>msg(e.message)));return b;}
 function link(url){const a=el('a','원본 링크');a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
 function resetEditor(){pf.hidden=true;tf.hidden=true;projectEdit=null;taskEdit=null;requestKey=null;}
 function projectEditor(p=null){
  resetEditor();projectEdit=p;requestKey=crypto.randomUUID();pf.reset();
  pf.elements.department.value='D';
  for(const k of ['title','kind','department','sourceUrl','notes','duplicateCandidate','status'])if(p)pf.elements[k].value=p[k]??'';
  pf.elements.kind.disabled=!!p;pf.elements.sourceUrl.readOnly=!!p;
  pf.hidden=false;pf.elements.title.focus();
 }
 function taskEditor(t=null){
  resetEditor();taskEdit=t;requestKey=crypto.randomUUID();tf.reset();
  tf.elements.department.value=selected.department;
  for(const k of ['title','department','roleSlot','dueDay','description','acceptance'])if(t)tf.elements[k].value=t[k]??'';
  tf.hidden=false;tf.elements.title.focus();
 }
 function projectCard(p){
  const card=el('article',null,'event project-card');card.append(el('strong',p.id+' · '+p.title),el('p',departments[p.department]+' · '+states[p.status]+' · v'+p.version));
  if(p.duplicateCandidate)card.append(el('p','중복 검토 대상: '+p.duplicateCandidate,'attention'));
  if(p.notes)card.append(el('p',p.notes));if(p.sourceUrl)card.append(link(p.sourceUrl));
  card.append(btn('업무 보기',async()=>{selected=p;resetEditor();await loadTasks();by('tasks').scrollIntoView({block:'start'});}),btn('프로젝트 수정',()=>projectEditor(p)),btn('변경 이력',()=>history('projects',p.id)));
  return card;
 }
 function taskCard(t){
  const card=el('article',null,'event');card.append(el('strong',t.title),el('p',t.id+' · '+states[t.status]+' · v'+t.version));
  card.append(el('p','책임 부서: '+departments[t.department]+' / '+(t.roleSlot?'직무 후보 '+t.roleSlot:'직무 미지정')+' · 내부 마감: '+(t.dueDay??'미정')));
  if(t.preparationGate)card.append(el('p',preparationGates[t.preparationGate]));
  if(t.description)card.append(el('p',t.description));card.append(el('p','완료 기준: '+t.acceptance));
  if(t.blockReason)card.append(el('p','차단/취소 사유: '+t.blockReason));
  if(t.evidence)card.append(el('p','제출 증빙: '+t.evidence));if(t.review)card.append(el('p','검수: '+t.review.decision+' / '+t.review.reason));
  if(!['completed','cancelled','in_review'].includes(t.status))card.append(btn('업무 수정',()=>taskEditor(t)));
  for(const [status,label] of actions[t.status]??[])card.append(btn(label,async()=>{
   const reason=['blocked','cancelled'].includes(status)?window.prompt('사유를 입력하세요'):null;
   const evidence=status==='in_review'?window.prompt('실제 산출물·검증 증빙을 입력하세요'):null;
   if((['blocked','cancelled'].includes(status)&&!reason)||(status==='in_review'&&!evidence))return;
   await api('/api/tasks/'+t.id+'/transition','POST',{expectedVersion:t.version,status,reason,evidence});await loadTasks();await refreshCalendar();
  }));
  if(t.status==='in_review')for(const [decision,label] of [['pass','검수 통과'],['rework','보완 요청']])card.append(btn(label,async()=>{
   const reason=window.prompt('독립 검수 근거를 입력하세요');if(!reason)return;
   await api('/api/tasks/'+t.id+'/review','POST',{expectedVersion:t.version,decision,reason});await loadTasks();await refreshCalendar();
  }));
  if(!t.preparationGate&&['open','in_progress','rework'].includes(t.status))card.append(btn('실행 큐 등록',async()=>{await api('/api/runs','POST',{taskId:t.id,expectedVersion:t.version,priority:50});msg('실행 요청 등록 · 모델 연결 전 대기');await refreshCalendar();}));
  card.append(btn('변경 이력',()=>history('tasks',t.id)));return card;
 }
 async function history(type,id){
  const g=generation;const result=await api('/api/'+type+'/'+id+'/history');if(g!==generation)return;
  const root=by('work-history');root.replaceChildren(el('h3',id+' · 변경 이력'));
  for(const h of result.history){root.append(el('p','v'+h.version+' · '+h.actor+' · '+h.at+' · '+(states[h.data.status]??h.data.status)));}
 }
 async function loadTasks(){
  if(!selected){by('tasks').hidden=true;return;}
  const g=generation,id=selected.id;by('tasks').hidden=false;by('task-project').textContent=selected.title;by('task-list').replaceChildren(el('p','조회 중…'));
  const result=await api('/api/projects/'+id+'/tasks');
  if(g!==generation||selected?.id!==id)return;
  by('task-list').replaceChildren(...(result.tasks.length?result.tasks.map(taskCard):[el('p','등록된 업무 없음')]));
 }
 async function refresh(){
  const g=++generation;const keep=selected?.id;
  root.hidden=true;by('project-list').replaceChildren();by('task-list').replaceChildren();by('work-history').replaceChildren();by('project-options').replaceChildren();resetEditor();
  try{
   const r=await api('/api/projects');if(g!==generation)return;
   projects=r.projects;selected=projects.find(p=>p.id===keep)??null;
   by('project-count').textContent='접수 프로젝트 '+projects.length+'건 · 실제 직원 가동 상태와 별개';
   by('project-list').replaceChildren(...(projects.length?projects.map(projectCard):[el('p','등록된 프로젝트 없음')]));
   for(const p of projects){const opt=el('option',p.title);opt.value=p.id;by('project-options').append(opt);}
   root.hidden=false;msg('프로젝트 조회 완료');await loadTasks();
  }catch(e){if(g===generation){root.hidden=true;selected=null;}}
 }
 by('new-project').addEventListener('click',()=>projectEditor());
 by('new-task').addEventListener('click',()=>{if(selected)taskEditor();});
 by('cancel-project').addEventListener('click',resetEditor);by('cancel-task').addEventListener('click',resetEditor);
 pf.addEventListener('submit',async e=>{
  e.preventDefault();const p={};for(const k of ['title','kind','department','sourceUrl','notes','duplicateCandidate','status'])p[k]=pf.elements[k].value||null;
  const prev=projectEdit;by('save-project').disabled=true;
  try{await api('/api/projects'+(prev?'/'+prev.id:''),prev?'PUT':'POST',prev?{expectedVersion:prev.version,project:p}:{requestKey,project:p});await refresh();msg('프로젝트 저장 완료');}catch(e){msg(e.message);}finally{by('save-project').disabled=false;}
 });
 tf.addEventListener('submit',async e=>{
  e.preventDefault();if(!selected)return;
  const task={};for(const k of ['title','department','roleSlot','dueDay','description','acceptance'])task[k]=tf.elements[k].value||null;
  const prev=taskEdit;by('save-task').disabled=true;
  try{await api(prev?'/api/tasks/'+prev.id:'/api/projects/'+selected.id+'/tasks',prev?'PUT':'POST',prev?{expectedVersion:prev.version,task}:{requestKey,task});resetEditor();await loadTasks();await refreshCalendar();msg('업무 저장 완료');}catch(e){msg(e.message);}finally{by('save-task').disabled=false;}
 });
 async function openProject(id){
  const p=projects.find(p=>p.id===id);if(!p){msg('프로젝트 접근 불가 또는 미등록');return;}
  selected=p;resetEditor();await loadTasks();by('tasks').scrollIntoView({block:'start'});
 }
 return {refresh,openProject};
}
