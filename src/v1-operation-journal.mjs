import {lstatSync,realpathSync,readFileSync,writeFileSync,renameSync,unlinkSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(p,dir)=>{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);};
const check=(ok,m)=>{if(!ok)throw Error(m);};
const absent=p=>{try{lstatSync(p);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}};
const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
const eventKeys='at,cycles,hostId,kind,openIssues,queued,reason,stage,state';
const validCount=x=>x===null||Number.isSafeInteger(x)&&x>=0;
const code=x=>typeof x==='string'&&/^[a-z_]{1,64}$/.test(x)?x:'unknown';
const kinds=new Set(['started','cycle_started','progress','cycle_completed','stopped','interrupted']);
const MAX=200;
function validateEvent(e){
 return e&&Object.keys(e).sort().join(',')===eventKeys&&kinds.has(e.kind)&&typeof e.hostId==='string'&&/^[a-f0-9-]{36}$/.test(e.hostId)&&Number.isSafeInteger(e.at)&&e.at>=0&&['running','stopped'].includes(e.state)&&Number.isSafeInteger(e.cycles)&&e.cycles>=0&&validCount(e.queued)&&validCount(e.openIssues)&&code(e.reason)===e.reason&&code(e.stage)===e.stage;
}
export function openOperationJournal(root,workspace,{clock=Date.now}={}){
 const base=resolve(root),marker=join(base,'GUINYOON-V1-STAGING');
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace)&&ordinary(base,true)&&ordinary(marker,false)&&lstatSync(marker).size<=64&&readFileSync(marker,'utf8').trim()==='guinyoon-v1-staging-v1','isolated journal scope required');
 const folder=join(base,'operation-journal');try{mkdirSync(folder,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 check(ordinary(folder,true),'ordinary operation journal directory required');
 const file=join(folder,workspace+'.json'),lockFile=join(folder,workspace+'.lock.sqlite'),hostId=randomUUID();
 // SQLite's OS-backed write lock is released on process death. A second portal
 // must not revoke the first portal's principals or write its journal.
 for(const p of [lockFile,lockFile+'-journal',lockFile+'-wal',lockFile+'-shm'])check(absent(p)||ordinary(p,false),'unsafe operation lock file');
 const lock=new DatabaseSync(lockFile);
 let closed=false,events=[];
 try{
  lock.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE');
  if(!absent(file)){
   check(ordinary(file,false)&&lstatSync(file).size<=262144,'invalid operation journal file');
   const prior=JSON.parse(readFileSync(file,'utf8'));
   check(prior.version===1&&prior.workspace===workspace&&Array.isArray(prior.events)&&prior.events.length<=MAX&&prior.events.every(validateEvent),'invalid operation journal contents');
   events=prior.events;
  }
  const persist=next=>{
   check(!closed,'operation journal closed');
   check(absent(file)||ordinary(file,false),'unsafe operation journal file');
   const tmp=join(folder,workspace+'.'+randomUUID()+'.tmp');
   try{writeFileSync(tmp,JSON.stringify({version:1,workspace,events:next})+'\n',{flag:'wx',mode:0o600,flush:true});renameSync(tmp,file);}
   finally{if(!absent(tmp))unlinkSync(tmp);}
   events=next;
  };
  const last=events.at(-1);
  if(last?.state==='running'){
   const recovered={...last,kind:'interrupted',at:clock(),state:'stopped',reason:'previous_host_interrupted'};
   check(validateEvent(recovered),'invalid recovered journal event');
   persist([...events,recovered].slice(-MAX));
  }
  return {
   record(kind,status){
    check(kinds.has(kind)&&kind!=='interrupted','invalid journal event');
    const event={kind,hostId,at:clock(),state:status.state,reason:code(status.reason),stage:code(status.progress?.stage),cycles:count(status.cycles),queued:kind==='cycle_completed'?count(status.lastResult?.queued):null,openIssues:kind==='cycle_completed'?count(status.lastResult?.openIssues):null};
    check(validateEvent(event),'invalid operation journal event');
    persist([...events,event].slice(-MAX));
   },
   snapshot(){return {persistent:true,automaticResume:false,events:events.slice(-20).map(e=>({...e})),previousInterrupted:events.at(-1)?.kind==='interrupted'};},
   close(){if(closed)return;closed=true;try{lock.exec('ROLLBACK');}finally{lock.close();}}
  };
 }catch(e){lock.close();throw e;}
}
