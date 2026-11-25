const $=id=>document.getElementById(id);
const el=(tag,v)=>{const e=document.createElement(tag);if(v!=null)e.textContent=v;return e;};
const status={queued:'대기',running:'실행 중',retry_wait:'재시도 대기',result_ready:'초안 결과 대기',failed:'실패',stale:'업무 변경으로 무효',blocked_unknown:'결과 불명 · 확인 필요'};
export function initOps(getToken){
 let generation=0;
 async function api(path,method='GET',body){
  const res=await fetch(path,{method,headers:{Authorization:'Bearer '+getToken(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
  const data=await res.json();if(!res.ok)throw Error(data.error+' ('+res.status+')');return data;
 }
 async function refresh(){
  const g=++generation;
  $('ops').hidden=true;$('reminder-list').replaceChildren();$('run-list').replaceChildren();$('observation-list').replaceChildren();$('ops-status').textContent='';
  try{
   const reminders=await api('/api/reminders');
   if(g!==generation)return;
   const labels={verify_date:'날짜 확인',past:'날짜 경과 · 결과 확인',today:'오늘', 'D-1':'D-1','D-3':'3일 이내','D-7':'7일 이내'};
   for(const r of reminders.reminders){
    const card=el('article');card.className='event';card.append(el('strong',labels[r.bucket]+' · '+r.title),el('p',(r.day??'미정')+' · '+(r.status==='tentative'?'잠정 / 공식 확인 필요':'등록 상태 '+r.status)+(r.condition==='finalist'?' · 본선 조건부':'')+(r.precision==='day'?' · 시각 미정':'')));
    if(r.sourceUrl){const a=el('a','출처');a.href=r.sourceUrl;a.target='_blank';a.rel='noopener noreferrer';card.append(a);}
    const b=el('button',r.acknowledgedAt?'확인 완료':'확인 표시');b.type='button';b.disabled=!!r.acknowledgedAt;b.addEventListener('click',async()=>{try{await api('/api/reminders/ack','POST',{key:r.key});await refresh();}catch(e){$('ops-status').textContent=e.message;}});card.append(b);$('reminder-list').append(card);
   }
   if(!reminders.reminders.length)$('reminder-list').append(el('p','확인할 일정 없음'));
   $('ops').hidden=false;
   // Calendar-only principals can see reminders but not work or run records.
   try{
    const runs=await api('/api/runs');if(g!==generation)return;
    for(const r of runs.runs){
     const card=el('article');card.className='event';card.append(el('strong',r.task_id+' · '+(status[r.status]??r.status)),el('p','시도 '+r.attempts+' / 3 · 업무 버전 '+r.task_version+' · 우선순위 '+r.priority));
     if(r.checkpoint)card.append(el('p','체크포인트: '+r.checkpoint));if(r.result)card.append(el('p','초안 결과: '+r.result));if(r.last_error)card.append(el('p','상태 근거: '+r.last_error));$('run-list').append(card);
    }
    if(!runs.runs.length)$('run-list').append(el('p','등록된 실행 요청 없음'));
    const projects=await api('/api/projects');if(g!==generation)return;
    for(const p of projects.projects){
     const data=await api('/api/projects/'+p.id+'/observations');if(g!==generation)return;
     for(const o of data.observations){
      const card=el('article');card.className='event';card.append(el('strong',p.id+' · '+o.title),el('p',o.deadlineDay+' '+(o.deadlineTime??'시각 미확인')+' · 공식 검색 추출 / 상세 원문 미열람'),el('p',o.notes));
      const a=el('a','공식 출처');a.href=o.sourceUrl;a.rel='noopener noreferrer';a.target='_blank';card.append(a);$('observation-list').append(card);
     }
    }
   }catch(e){if(g===generation)$('ops-status').textContent=e.message;}
  }catch(e){if(g===generation)$('ops-status').textContent=e.message;}
 }
 return {refresh};
}
