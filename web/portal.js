const $=id=>document.getElementById(id);
let secret='',role='',generation=0,timer=null;
const labels={manual_start_required:'\uc2dc\uc791 \ub300\uae30',manual_start:'\uc6b4\uc601 \uc911',manual_stop:'\uc218\ub3d9 \uc911\uc9c0',clock_or_sleep_gap:'\uc808\uc804 \ub610\ub294 \uc2e4\ud589 \uacf5\ubc31 \uac10\uc9c0',session_expired:'\uc6b4\uc601 \uc2dc\uac04 \ub9cc\ub8cc',cycle_failed:'\uad00\ub9ac \uc8fc\uae30 \uc624\ub958',server_closed:'\uc11c\ubc84 \uc885\ub8cc',shutdown:'\uc11c\ubc84 \uc885\ub8cc'};
function view(id){for(const k of ['public','login','private'])$(k).hidden=k!==id;}
function text(id,v){$(id).textContent=v;}
function block(title,value){const n=document.createElement('article'),h=document.createElement('h3'),p=document.createElement('p');h.textContent=title;p.textContent=String(value);n.append(h,p);return n;}
async function api(path,method='GET',credential=secret){
 const r=await fetch('/api/portal/'+path,{method,headers:{Authorization:'Bearer '+credential,...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:'{}'}:{}),cache:'no-store',redirect:'error'});
 if(!r.ok)throw Error('\uc694\uccad \uac70\ubd80');return r.json();
}
function renderAdmin(d){const o=d.operation,c=d.company;text('operation',(o.state==='running'?'\uc6b4\uc601 \uc911':'\uc6b4\uc601 \uc911\uc9c0')+' \u00b7 '+(labels[o.reason]??o.reason)+' \u00b7 \uad00\ub9ac \uc8fc\uae30 '+o.cycles+'\ud68c');$('start').disabled=o.state==='running'||o.busy;$('stop').disabled=o.state!=='running';$('metrics').replaceChildren(block('\uc9c1\uc6d0 \ud6c4\ubcf4',c.staff),block('\ud65c\uc131 \uc9c1\uc6d0',c.active),block('\ud504\ub85c\uc81d\ud2b8',c.projects),block('\ubbf8\ud574\uacb0 \uc774\uc288',c.openIssues),block('\ubaa8\ub378 \uc2e4\ud589',c.noGo?'\ubbf8\uc2b9\uc778':'\uac80\ud1a0 \ud544\uc694'));}
function renderStaff(d){$('staff-info').replaceChildren(block('\uc9c1\ubb34',d.roleSlot),block('\uc0c1\ud0dc',d.state),block('\uad50\uc721 \ud1b5\uacfc',d.passed.length+' / 7'),block('\ub2e4\uc74c \uad50\uc721',d.nextStage??'\uac80\ud1a0 \ub300\uae30'));}
function logout(){generation++;clearTimeout(timer);secret='';role='';$('secret').value='';$('admin').hidden=true;$('staff').hidden=true;$('start').disabled=true;$('stop').disabled=true;$('metrics').replaceChildren();$('staff-info').replaceChildren();for(const id of ['arch-summary','arch-groups','arch-docs','arch-document','arch-status'])$(id).replaceChildren();view('public');}
async function poll(g){if(g!==generation||role!=='admin')return;try{const d=await api('admin');if(g!==generation)return;renderAdmin(d);}catch{if(g===generation){$('start').disabled=true;$('stop').disabled=true;text('operation','\uc11c\ubc84 \uc0c1\ud0dc \ud655\uc778 \ubd88\uac00');}}if(g===generation)timer=setTimeout(()=>poll(g),2000);}
$('login-open').addEventListener('click',()=>{logout();view('login');text('error','');});$('cancel').addEventListener('click',logout);$('logout').addEventListener('click',logout);
$('login-form').addEventListener('submit',async e=>{e.preventDefault();const g=++generation,r=$('role').value,k=$('secret').value;$('secret').value='';try{const d=await api(r,'GET',k);if(g!==generation)return;secret=k;role=r;view('private');text('private-title',r==='admin'?'\ucc3d\ub9bd\uc790 \uc6b4\uc601 \ucf58\uc194':'\ud68c\uc0ac \uad6c\uc131\uc6d0 \uc5c5\ubb34 \uacf5\uac04');$(r).hidden=false;if(r==='admin'){renderAdmin(d);loadArchitecture();timer=setTimeout(()=>poll(g),2000);}else renderStaff(d);}catch{if(g===generation)text('error','\ub85c\uadf8\uc778 \uc2e4\ud328. \uacc4\uc815 \uc720\ud615\uacfc \uc778\uc99d \uc815\ubcf4\ub97c \ud655\uc778\ud558\uc138\uc694.');}});
for(const action of ['start','stop'])$(action).addEventListener('click',async()=>{if(role!=='admin')return;const g=generation;$('start').disabled=true;$('stop').disabled=true;try{await api(action,'POST');const d=await api('admin');if(g===generation)renderAdmin(d);}catch{if(g===generation)text('operation','\uc694\uccad \uc2e4\ud328. \uc0c1\ud0dc\ub97c \ub2e4\uc2dc \ud655\uc778\ud558\uc138\uc694.');}});
window.addEventListener('pagehide',logout);

async function loadArchitecture(){
 if(role!=='admin')return;const g=generation;$('arch-refresh').disabled=true;
 try{
  const d=await api('architecture');if(g!==generation)return;
  text('arch-status',d.method+' | '+new Date(d.observedAt).toLocaleString());
  $('arch-summary').replaceChildren(block('Modules',d.moduleCount),block('Static imports',d.edgeCount),block('Cyclic groups',d.cycles.length),block('Missing imports',d.missing.length));
  const details=document.createElement('pre');details.textContent=JSON.stringify({cycles:d.cycles,missing:d.missing,highFanOut:d.highFanOut},null,2);
  $('arch-groups').replaceChildren(details);
  for(const group of d.groups){const x=document.createElement('details'),h=document.createElement('summary'),p=document.createElement('pre');h.textContent=group.name;p.textContent=group.modules.map(m=>m.file+(m.present?'':' [missing]')+' -> '+m.imports.join(', ')).join('\n');x.append(h,p);$('arch-groups').append(x);}
  const all=document.createElement('details'),allTitle=document.createElement('summary'),allBody=document.createElement('pre');allTitle.textContent='All module dependencies ('+d.modules.length+')';allBody.textContent=d.modules.map(m=>m.file+' -> '+m.imports.join(', ')).join('\n');all.append(allTitle,allBody);$('arch-groups').append(all);
  if(d.runtime){const runtime=document.createElement('details'),h=document.createElement('summary'),p=document.createElement('pre');h.textContent='Current operational status and unresolved release gates';p.textContent=JSON.stringify(d.runtime,null,2);runtime.append(h,p);$('arch-groups').append(runtime);}
  $('arch-docs').replaceChildren();for(const doc of d.documents){const b=document.createElement('button');b.textContent=doc.title;b.addEventListener('click',async()=>{try{const r=await api('architecture/'+encodeURIComponent(doc.id));if(g===generation)text('arch-document',r.body);}catch{if(g===generation)text('arch-document','Document unavailable');}});$('arch-docs').append(b);}
 }catch{if(g===generation)text('arch-status','Architecture report unavailable');}
 finally{if(g===generation)$('arch-refresh').disabled=false;}
}
$('arch-refresh').addEventListener('click',loadArchitecture);
