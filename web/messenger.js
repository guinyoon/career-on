import {initGptWorkbench} from './gpt-workbench.js';
const $=id=>document.getElementById(id);
let token='',people=[],channels=[],activeChannel=null,messageMap=new Map(),canLoadOlder=false,pollTimer=null,lastReadId=null,founderSession=false;
const portalMode=new URLSearchParams(location.search).get('portal')==='1',initialProjectId=new URLSearchParams(location.search).get('projectId');
const departments='ABCDEFGHIJKLMN'.split('');
const channelLabels={general:'전체',department:'부서',project:'프로젝트',direct:'1:1'};
const statusLabels={pending_connection:'연결 대기',connected:'연결됨(검증 기록)',suspended:'중지',revoked:'해지',expired:'만료'};
function node(tag,className,text){const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=String(text);return n;}
function setStatus(message,error=false){$('app-status').textContent=message;$('app-status').classList.toggle('error',error);}
function errorMessage(e){return ({400:'입력값을 확인하세요.',401:'인증 토큰이 만료되었거나 올바르지 않습니다.',403:'이 작업을 수행할 권한이 없습니다.',404:'대상 항목을 찾을 수 없습니다.',409:'상태가 변경되었거나 권한 조건이 충족되지 않았습니다.',413:'요청 크기가 너무 큽니다.',415:'JSON 요청만 허용됩니다.'})[e.status]??e.message??'요청을 처리하지 못했습니다.';}
async function api(path,method='GET',body){
 const response=await fetch(path,{method,headers:{Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',redirect:'error'});
 const data=await response.json().catch(()=>({}));
 if(!response.ok){const error=new Error(data.error??'request failed');error.status=response.status;throw error;}
 return data;
}
function showApp(connected){
 $('login-panel').hidden=connected;$('app').hidden=!connected;$('logout').disabled=!connected;
}
const gptWorkbench=initGptWorkbench({api,setStatus});
function selectedPeople(){return [...$('channel-members').selectedOptions].map(x=>x.value);}
function renderPeople(){
 const channelSelect=$('channel-members'),accountSelect=$('account-employee');
 founderSession=people.some(x=>x.self&&!x.employeeId);
 if(portalMode){const employeeOnly=!founderSession;document.querySelector('.tabs').hidden=employeeOnly;$('accounts-panel').hidden=employeeOnly;$('ai-staff-panel').hidden=employeeOnly;document.querySelector('.create-box').hidden=employeeOnly;document.querySelectorAll('.header-actions a[href="/command"],.header-actions a[href="/company"]').forEach(x=>x.hidden=true);$('account-provider').querySelector('option[value="codex"]').disabled=true;for(const option of $('assignment-provider').options)option.disabled=!['chatgpt_manual','unassigned'].includes(option.value);}
 channelSelect.replaceChildren();accountSelect.replaceChildren();
 const employees=people.filter(x=>x.employeeId&&x.state==='active'||x.employeeId&&x.state==='service');
 if(!employees.length){channelSelect.append(node('option','','활성 직원이 없습니다'));accountSelect.append(node('option','','등록 가능한 직원이 없습니다'));accountSelect.disabled=true;$('account-form').querySelector('button[type=submit]').disabled=true;}
 else{
  for(const p of employees){const label=p.employeeId+' · '+p.roleSlot+(p.state==='service'?' · 서비스 직원':'');const a=node('option','',label);a.value=p.principalId;channelSelect.append(a);const b=node('option','',label);b.value=p.employeeId;accountSelect.append(b);}
  accountSelect.disabled=false;$('account-form').querySelector('button[type=submit]').disabled=false;
 }
 $('channel-department').replaceChildren(...departments.map(d=>{const o=node('option','',d+' 부서');o.value=d;return o;}));
 const roster=$('roster-list');roster.replaceChildren();
 for(const person of people){
  const item=node('div','roster-item');
  item.append(node('strong','',person.self?(person.employeeId?'내 계정 · '+person.roleSlot:'창립자'):person.roleSlot),node('small','',person.self?(person.employeeId?'현재 로그인 직원':'최종 승인자'):person.state==='service'?'서비스 직원':'직원'));
  roster.append(item);
 }
 $('people-count').textContent=people.length+'명';
 gptWorkbench.setPeople(people);
}
function renderChannels(){
 const root=$('channel-list');root.replaceChildren();$('channel-count').textContent=channels.length;
 if(!channels.length){root.append(node('p','muted','아직 채널이 없습니다. 새 채널을 만들어 시작하세요.'));return;}
 for(const channel of channels){
  const b=node('button','channel-button');b.type='button';b.classList.toggle('active',activeChannel?.id===channel.id);
  const title=node('span','',channel.name);const meta=node('small','',(channelLabels[channel.kind]??channel.kind)+(channel.unreadCount?' · '+channel.unreadCount:''));
  b.append(title,meta);b.addEventListener('click',()=>selectChannel(channel.id));root.append(b);
 }
}
function channelById(id){return channels.find(x=>x.id===id)??null;}
function sortedMessages(){return [...messageMap.values()].sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id));}
function renderMessages({keepPosition=true}={}){
 const root=$('messages'),nearBottom=root.scrollHeight-root.scrollTop-root.clientHeight<100;
 root.replaceChildren();
 const items=sortedMessages();
 if(!items.length)root.append(node('p','muted','아직 메시지가 없습니다. 첫 메시지를 보내보세요.'));
 for(const m of items){
  const article=node('article','message'+(m.authorId===selfId()?' mine':''));
  const head=node('div','message-head');
  const who=m.employeeId?(m.roleSlot??m.employeeId):m.authorId===selfId()?'창립자':'회사 구성원';
  head.append(node('strong','',who),node('time','',new Date(m.createdAt).toLocaleString()));
  article.append(head,node('p','message-body',m.body));root.append(article);
 }
 if(!keepPosition||nearBottom)root.scrollTop=root.scrollHeight;
 $('load-older').hidden=!canLoadOlder||!activeChannel;
}
function selfId(){return people.find(x=>x.self)?.principalId??'';}
function renderActiveChannel(){
 if(!activeChannel){$('active-channel-name').textContent='채널을 선택하세요';$('active-channel-meta').textContent='';$('message-state').textContent='왼쪽에서 채널을 선택하세요.';$('messages').replaceChildren();$('message-body').disabled=true;$('send-message').disabled=true;$('archive-channel').disabled=true;$('archive-channel').hidden=portalMode&&!founderSession;return;}
 $('active-channel-name').textContent=activeChannel.name;
 $('active-channel-meta').textContent=(channelLabels[activeChannel.kind]??activeChannel.kind)+' · '+activeChannel.memberCount+'명';
 $('message-state').textContent='텍스트 메시지 · 로컬 데이터베이스 저장';
 $('message-body').disabled=false;$('send-message').disabled=false;$('archive-channel').disabled=portalMode&&!founderSession;$('archive-channel').hidden=portalMode&&!founderSession;
 renderMessages({keepPosition:false});
}
async function loadChannels(){
 const previousId=activeChannel?.id??null,data=await api('/api/chat/channels');channels=data.channels??[];
 if(activeChannel){const current=channelById(activeChannel.id);if(current)activeChannel=current;else{activeChannel=null;messageMap.clear();}}
 renderChannels();
 if(!activeChannel)renderActiveChannel();
 else if(previousId!==activeChannel.id)renderActiveChannel();
 else{$('active-channel-name').textContent=activeChannel.name;$('active-channel-meta').textContent=(channelLabels[activeChannel.kind]??activeChannel.kind)+' · '+activeChannel.memberCount+'명';}
}
async function fetchMessages({older=false}={}){
 if(!activeChannel)return;
 const id=activeChannel.id;
 const url=new URL('/api/chat/channels/'+encodeURIComponent(id)+'/messages',location.origin);url.searchParams.set('limit','50');
 if(older){
  const first=sortedMessages()[0];if(!first)return;
  url.searchParams.set('beforeAt',String(first.createdAt));url.searchParams.set('beforeId',first.id);
 }
 const root=$('messages'),oldHeight=root.scrollHeight,oldTop=root.scrollTop;
 const data=await api(url.pathname+url.search);
 if(!activeChannel||activeChannel.id!==id)return;
 const wasEmpty=messageMap.size===0;
 const incoming=data.messages??[];
 for(const m of incoming)messageMap.set(m.id,m);
 if(older||wasEmpty)canLoadOlder=incoming.length===50;
 renderMessages({keepPosition:older});
 if(older)root.scrollTop=root.scrollHeight-oldHeight+oldTop;
 const latest=sortedMessages().at(-1);
 if(latest&&latest.authorId!==selfId()&&latest.id!==lastReadId){
  lastReadId=latest.id;
  api('/api/chat/channels/'+encodeURIComponent(id)+'/messages/'+encodeURIComponent(latest.id)+'/read','POST').catch(()=>{});
 }
}
async function selectChannel(id){
 const selected=channelById(id);if(!selected)return;
 activeChannel=selected;messageMap.clear();canLoadOlder=false;lastReadId=null;renderChannels();renderActiveChannel();$('message-state').textContent='메시지 불러오는 중';
 try{await fetchMessages();$('message-state').textContent='';}catch(e){$('message-state').textContent=errorMessage(e);setStatus(errorMessage(e),true);}
}
function renderAccounts(accounts){
 const root=$('account-list');root.replaceChildren();
 if(!accounts.length){root.append(node('p','muted','등록된 공급자 계정 메타데이터가 없습니다.'));return;}
 for(const account of accounts){
  const card=node('article','account-card'),left=node('div'),right=node('div');
  left.append(node('strong','',account.accountLabel+' · '+account.provider),node('small','',account.employeeId+' · '+(statusLabels[account.status]??account.status)+' · '+(account.credentialStored?'자격 증명 저장됨':'자격 증명 미저장')));
  right.append(node('small','',account.providerHandshakeVerified?'CLI 로그인 확인 기록 있음':'공급자 인증 미검증'));
  if(account.provider==='codex'&&account.status!=='revoked'&&!portalMode){
   const command='npm.cmd run provider:codex:account -- login '+account.employeeId+' '+account.id;
   const commandBox=node('code','account-command',command);left.append(commandBox);
   const copy=node('button','quiet','로그인 명령 복사');copy.type='button';
   copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(command);setStatus('Codex 로그인 명령을 복사했습니다. 프로젝트 루트 PowerShell에서 실행하세요.');}catch{setStatus(command,true);}});
   right.append(copy);
   const check=node('button','quiet','연결 상태 확인');check.type='button';
   check.addEventListener('click',async()=>{check.disabled=true;try{const result=await api('/api/agent-accounts/'+encodeURIComponent(account.id)+'/cli-status','POST',{});await refreshAccounts();setStatus(result.account.connected?'Codex ChatGPT 로그인이 확인됐습니다. 모델은 호출하지 않았습니다.':'로그인 대기 상태입니다. 복사한 명령을 PowerShell에서 실행하세요.');}catch(e){setStatus(errorMessage(e),true);}finally{check.disabled=false;}});
   right.append(check);
   if(account.connected){
    const usage=node('button','quiet','사용량 조회');usage.type='button';
    usage.addEventListener('click',async()=>{usage.disabled=true;try{const result=await api('/api/agent-accounts/'+encodeURIComponent(account.id)+'/cli-usage','POST',{});const u=result.usage;const text=u.usageKnown?u.windows.map(w=>(w.windowDurationMins===300?'5시간':'7일')+' '+w.usedPercent+'%').join(' · '):'사용량 미확인';setStatus(text+' · 추가 결제 승인 0원 · 모델 호출 없음');}catch(e){setStatus(errorMessage(e),true);}finally{usage.disabled=false;}});
    right.append(usage);
   }
   const disconnect=node('button','quiet danger','로컬 로그인 삭제');disconnect.type='button';
   disconnect.addEventListener('click',async()=>{if(!window.confirm('이 직원의 격리된 Codex 로그인 프로필을 삭제할까요? 공급자 웹사이트 계정 자체는 해지되지 않습니다.'))return;disconnect.disabled=true;try{await api('/api/agent-accounts/'+encodeURIComponent(account.id)+'/cli-disconnect','POST',{});await refreshAccounts();setStatus('이 PC의 직원별 Codex 로그인 프로필을 삭제했습니다. 공급자 계정 자체는 유지됩니다.');}catch(e){setStatus(errorMessage(e),true);disconnect.disabled=false;}});
   right.append(disconnect);
  }else if(account.status!=='revoked'){
   const b=node('button','quiet danger','기록 해지');b.type='button';b.addEventListener('click',async()=>{b.disabled=true;try{await api('/api/agent-accounts/'+encodeURIComponent(account.id)+'/revoke','POST',{});await refreshAccounts();setStatus('계정 메타데이터를 해지했습니다. 외부 공급자 자격 증명은 변경하지 않았습니다.');}catch(e){setStatus(errorMessage(e),true);b.disabled=false;}});right.append(b);
  }
  card.append(left,right);root.append(card);
 }
}
async function refreshAccounts(){
 try{const data=await api('/api/agent-accounts');renderAccounts(data.accounts??[]);}
 catch(e){$('account-list').replaceChildren(node('p','error','계정 조회 권한이 없거나 API를 사용할 수 없습니다: '+errorMessage(e)));}
}
async function refreshAll(){
 try{await loadChannels();if(!portalMode||founderSession){await refreshAccounts();await gptWorkbench.refresh();}if(activeChannel)await fetchMessages();setStatus(portalMode?'회사 포털 메신저 연결됨 · 프로젝트 권한으로 접근 제어':'로컬 회사 서비스 연결됨 · ChatGPT Plus 수동 전달 · 외부 API 호출 없음');}
 catch(e){setStatus(errorMessage(e),true);if(e.status===401)logout();}
}
function updateChannelFields(){
 const kind=$('channel-kind').value;
 $('department-field').hidden=kind!=='department';$('project-field').hidden=kind!=='project';
}
function startPolling(){clearTimeout(pollTimer);const tick=async()=>{if(!token||document.hidden)return;try{await loadChannels();if(activeChannel)await fetchMessages();}catch(e){if(e.status===401)logout();else setStatus(errorMessage(e),true);}pollTimer=setTimeout(tick,5000);};pollTimer=setTimeout(tick,5000);}
function logout(){
 clearTimeout(pollTimer);gptWorkbench.clear();token='';people=[];channels=[];activeChannel=null;messageMap.clear();canLoadOlder=false;lastReadId=null;founderSession=false;
 $('token').value='';$('channel-list').replaceChildren();$('roster-list').replaceChildren();$('people-count').textContent='0';$('messages').replaceChildren();$('account-list').replaceChildren();$('channel-members').replaceChildren();$('account-employee').replaceChildren();$('message-body').value='';$('login-error').textContent='';setStatus('');showApp(false);
}
$('login-form').addEventListener('submit',async e=>{
 e.preventDefault();const candidate=$('token').value.trim();$('token').value='';$('login-error').textContent='';
 if(!(portalMode?/^[A-Za-z0-9_-]{32,128}$/:/^[A-Za-z0-9_-]{43}$/).test(candidate)){$('login-error').textContent='토큰 형식이 올바르지 않습니다.';return;}
 token=candidate;
 try{
  const [channelData,peopleData]=await Promise.all([api('/api/chat/channels'),api('/api/chat/people')]);
  channels=channelData.channels??[];people=peopleData.people??[];renderPeople();renderChannels();
  $('session-label').textContent='인증 계정 · '+(people.find(x=>x.self)?.principalId??'회사 구성원');
  showApp(true);if(!portalMode||founderSession){await refreshAccounts();await gptWorkbench.refresh();}if(!portalMode)setStatus('연결 완료 · ChatGPT Plus 수동 전달 · API 비밀정보 미저장');else{setStatus(founderSession?'창립자 메신저 연결 완료 · AI 직원과 채널 관리 가능':'직원 메신저 연결 완료 · 유효한 업무 권한의 프로젝트 채널만 표시');if(initialProjectId){const target=channels.find(x=>x.kind==='project'&&x.projectId===initialProjectId);if(target)await selectChannel(target.id);}}startPolling();
 }catch(err){token='';$('login-error').textContent=errorMessage(err);}
});
$('logout').addEventListener('click',logout);
$('refresh').addEventListener('click',refreshAll);
$('channel-kind').addEventListener('change',updateChannelFields);
$('account-provider').addEventListener('change',()=>{
 const codex=$('account-provider').value==='codex',method=$('account-method');
 if(codex&&method.value!=='oauth')method.value='oauth';
 method.querySelector('option[value="api_key_reference"]').disabled=codex;
 method.querySelector('option[value="service_account"]').disabled=codex;
});
$('create-channel-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!token)return;
 const kind=$('channel-kind').value,body={name:$('channel-name').value.trim(),kind,department:kind==='department'?$ ('channel-department').value:null,projectId:kind==='project'?$ ('channel-project').value.trim():null,memberPrincipalIds:selectedPeople()};
 try{const created=await api('/api/chat/channels','POST',body);$('channel-name').value='';$('create-channel-form').reset();updateChannelFields();await loadChannels();await selectChannel(created.id);setStatus('채널을 생성했습니다.');}
 catch(err){setStatus(errorMessage(err),true);}
});
$('send-form').addEventListener('submit',async e=>{
 e.preventDefault();const body=$('message-body').value;if(!activeChannel||!body.trim())return;
 const id=activeChannel.id;$('send-message').disabled=true;
 try{await api('/api/chat/channels/'+encodeURIComponent(id)+'/messages','POST',{body,requestKey:crypto.randomUUID(),replyToId:null});$('message-body').value='';await fetchMessages();setStatus('메시지를 저장했습니다.');}
 catch(err){setStatus(errorMessage(err),true);}
 finally{$('send-message').disabled=!activeChannel;}
});
$('message-body').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('send-form').requestSubmit();}});
$('load-older').addEventListener('click',async()=>{if(!canLoadOlder)return;$('load-older').disabled=true;try{await fetchMessages({older:true});}catch(e){setStatus(errorMessage(e),true);}finally{$('load-older').disabled=false;}});
$('archive-channel').addEventListener('click',async()=>{if(!activeChannel)return;const id=activeChannel.id;$('archive-channel').disabled=true;try{await api('/api/chat/channels/'+encodeURIComponent(id)+'/archive','POST',{});activeChannel=null;messageMap.clear();await loadChannels();setStatus('채널을 보관했습니다.');}catch(e){setStatus(errorMessage(e),true);$('archive-channel').disabled=false;}});
$('account-form').addEventListener('submit',async e=>{
 e.preventDefault();const employeeId=$('account-employee').value;if(!employeeId){setStatus('활성 직원이 있어야 계정 메타데이터를 등록할 수 있습니다.',true);return;}
 const requestedScopes=$('account-scopes').value.split(',').map(x=>x.trim()).filter(Boolean);
 const body={employeeId,provider:$('account-provider').value,accountLabel:$('account-label').value.trim(),accountRef:$('account-ref').value.trim()||null,authMethod:$('account-method').value,requestedScopes};
 try{await api('/api/agent-accounts','POST',body);$('account-label').value='';$('account-ref').value='';$('account-scopes').value='';await refreshAccounts();setStatus('연결 대기 메타데이터를 저장했습니다. 실제 공급자 인증은 수행하지 않았습니다.');}
 catch(err){setStatus(errorMessage(err),true);}
});
for(const button of document.querySelectorAll('[data-tab]'))button.addEventListener('click',()=>{
 for(const tab of document.querySelectorAll('[data-tab]')){const active=tab===button;tab.classList.toggle('active',active);tab.setAttribute('aria-pressed',String(active));}
 $('chat-panel').hidden=button.dataset.tab!=='chat-panel';$('accounts-panel').hidden=button.dataset.tab!=='accounts-panel';$('ai-staff-panel').hidden=button.dataset.tab!=='ai-staff-panel';
});
$('logout').addEventListener('click',logout);
window.addEventListener('pagehide',logout);
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(pollTimer);else if(token)startPolling();});
updateChannelFields();showApp(false);
