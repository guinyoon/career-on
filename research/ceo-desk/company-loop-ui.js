const $=id=>document.getElementById(id);
let token=location.hash.slice(1);history.replaceState(null,'','/');
let connected=false,busy=false,detailSeq=null;
const names={stopped:'중지됨',running:'연구 운영 중',stopping:'중지 처리 중',result_received:'결과 저장',discarded:'중지로 폐기',failed:'실패',interrupted:'이전 실행 중단',schedule:'일정 관리',quality_audit:'품질 점검',official_source_capture:'공식 공고 수집',opportunity_discovery:'연관 공고 조사',project_evidence_audit:'프로젝트 근거 점검'};
async function api(path,method='GET'){const r=await fetch(path,{method,headers:{Authorization:'Bearer '+token},cache:'no-store'});if(!r.ok)throw Error('연결 또는 요청 실패 ('+r.status+')');return r.json()}
function waitLabel(ms){if(!Number.isFinite(ms))return '다음 작업 시각을 계산 중';const seconds=Math.ceil(ms/1000);return seconds>=60?'다음 예약 작업까지 '+Math.ceil(seconds/60)+'분':'다음 예약 작업까지 '+seconds+'초'}
function render(s){
 $('state').textContent=names[s.state]??s.state;
 $('summary').textContent='동시 작업 '+s.active+' / '+s.limit+' · 이번 실행 최고 '+s.peak+' · '+s.totals.map(t=>(names[t.state]??t.state)+' '+t.n+'건').join(' · ');
 $('waiting').textContent=s.state==='running'&&s.active===0&&s.scheduledDelayMs!==null?waitLabel(s.scheduledDelayMs):s.state==='running'&&s.active===0?'새 작업 또는 다음 예약 시각을 기다리는 중':'';
 $('progress').value=s.active;$('start').disabled=busy||s.state!=='stopped';$('stop').disabled=busy||s.state!=='running';
 $('active').replaceChildren(...s.activeKeys.map(k=>{const n=document.createElement('li');n.textContent=k;return n}));
 $('history').replaceChildren(...s.recent.map(r=>{const b=document.createElement('button');b.className='record';b.textContent=(names[r.kind]??r.kind)+' · '+r.key+' · '+(names[r.state]??r.state);b.onclick=async()=>{try{const result=await api('/api/result/'+r.seq);$('detail').hidden=false;$('detail').textContent=JSON.stringify(result,null,2);detailSeq=r.seq}catch(e){$('message').textContent=e.message}};return b}));
}
async function refresh(){if(!connected)return;try{render(await api('/api/status'));$('message').textContent=''}catch(e){connected=false;$('panel').hidden=true;$('login').hidden=false;$('message').textContent=e.message}}
async function connect(){try{await api('/api/status');connected=true;$('login').hidden=true;$('panel').hidden=false;$('token').value='';await refresh()}catch(e){$('message').textContent=e.message}}
$('connect').onclick=()=>{token=$('token').value.trim();connect()};for(const id of ['start','stop'])$(id).onclick=async()=>{if(busy)return;busy=true;$('start').disabled=true;$('stop').disabled=true;try{render(await api('/api/'+id,'POST'))}catch(e){$('message').textContent=e.message}finally{busy=false;await refresh()}};
if(token)connect();setInterval(refresh,1500);
