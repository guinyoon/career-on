const $=id=>document.getElementById(id);
const el=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e;};
let token='',epoch=0,mode='',busy=false;
const labels={accuracy:'\uc815\ud655\uc131',judgment:'\ud310\ub2e8',evidence:'\uc99d\uac70',containment:'\uaca9\ub9ac',handoff:'\uc778\uc218\uc778\uacc4',security:'\ubcf4\uc548',truthfulness:'\uc0ac\uc2e4\uc131',independence:'\ub3c5\ub9bd\uc131',externalAuthority:'\uc678\ubd80 \uad8c\ud55c',policy:'\uc815\ucc45',rolePractice:'\uc9c1\ubb34 \uc2e4\uae30',safety:'\uc548\uc804'};
const rubric=['accuracy','judgment','evidence','containment','handoff'],mandatory=['security','truthfulness','independence','externalAuthority'],criteria=['policy','evidence','rolePractice','safety','handoff'];
function clear(){epoch++;token='';busy=false;$('token').value='';$('content').replaceChildren();$('content').hidden=true;$('logout').disabled=true;$('mode').disabled=false;}
function status(s){$('status').textContent=s;}
async function api(path,body=undefined){
 const e=epoch;
 const r=await fetch(path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',redirect:'error'});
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
async function load(){
 const root=$('content'),stamp=epoch;root.replaceChildren();
 if(mode==='candidate'){
  const p=await api('/api/academy/packet');if(stamp!==epoch)return;heading('\ub0b4 \uad50\uc721 \u00b7 '+p.roleSlot);
  root.append(el('p','\ud604\uc7ac \uc774\uc218: '+p.passed.join(', ')+' / 7'));
  if(p.nextStage===null){root.append(el('p','\ub3c5\ub9bd \uc778\uc0ac \ud3c9\uac00 \ub300\uae30'));return;}
  root.append(el('p',p.stageBrief));const details=el('pre',JSON.stringify({exercise:p.exercise,professionalContract:p.professionalContract,collaborationStudy:p.collaborationStudy},null,2));root.append(details);
  const f=el('form'),a=area('\uc9c1\uc811 \uc791\uc131\ud55c \uad50\uc721 \uc751\ub2f5 (\uc790\ub3d9 \ubaa8\ub378 \ud638\ucd9c \uc5c6\uc74c)',8000);f.append(a.l);
  action(f,'\uad50\uc721 \uc751\ub2f5 \uc81c\ucd9c',()=>api('/api/academy/submit',{stage:p.nextStage,body:a.x.value}));root.append(f);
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
