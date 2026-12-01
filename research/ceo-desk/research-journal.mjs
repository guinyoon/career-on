// Local research decision log, not production audit or authority evidence.
import {openSync,closeSync,writeFileSync,readFileSync,existsSync,renameSync,unlinkSync,fsyncSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {hash,boundary} from './planning.mjs';
const require=(v,m)=>{if(!v)throw Error(m)};
export function verifyJournal(events){
 require(Array.isArray(events)&&events.length<=10000,'invalid journal');
 const ids=new Set();
 let previous='GENESIS';
 for(let i=0;i<events.length;i++){
  const {digest,...core}=events[i];
  require(core.sequence===i+1&&core.previous===previous&&hash(core)===digest,'journal integrity mismatch');
  require(!ids.has(core.requestId),'duplicate event ID');ids.add(core.requestId);
  require(core.scope==='research_only'&&core.executionAuthorized===false,'journal boundary violation');
  previous=digest;
 }
 return {count:events.length,head:previous,authenticityVerified:false,...boundary};
}
export function appendEvent(events,{requestId,kind,projectId=null,reason,evidenceRefs=[]},at=new Date().toISOString()){
 verifyJournal(events);
 require(typeof requestId==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(requestId),'invalid request ID');
 require(['hold','reject','replan','research_note'].includes(kind),'unsupported decision kind');
 require(projectId===null||/^CP\d{2}$/.test(projectId),'invalid project ID');
 require(typeof reason==='string'&&reason.trim().length>0&&reason.length<=4000,'reason required');
 require(Array.isArray(evidenceRefs)&&evidenceRefs.length<=30&&evidenceRefs.every(x=>typeof x==='string'&&x.trim()&&x.length<=500),'invalid evidence references');
 require(typeof at==='string'&&Number.isFinite(Date.parse(at))&&/(Z|[+-]\d\d:\d\d)$/.test(at),'timestamp with timezone required');
 const payload={requestId,kind,projectId,reason,evidenceRefs};
 const existing=events.find(e=>e.requestId===requestId);
 if(existing){require(existing.payloadDigest===hash(payload),'duplicate request conflict');return {events,event:existing,replayed:true};}
 const core={sequence:events.length+1,previous:events.at(-1)?.digest??'GENESIS',at,...payload,payloadDigest:hash(payload),...boundary};
 const event={...core,digest:hash(core)};
 return {events:[...events,event],event,replayed:false};
}
export function loadJournal(path){
 if(!existsSync(path))return [];
 const events=JSON.parse(readFileSync(path,'utf8'));verifyJournal(events);return events;
}
export function persistEvent(path,payload,at){
 // Single writer. A stale lock fails closed; it is not silently removed.
 const lock=path+'.lock',tmp=path+'.'+randomUUID()+'.tmp';
 const fd=openSync(lock,'wx');
 try{
  const result=appendEvent(loadJournal(path),payload,at);
  if(!result.replayed){
   const out=openSync(tmp,'wx');
   try{writeFileSync(out,JSON.stringify(result.events,null,2)+'\n','utf8');fsyncSync(out);}finally{closeSync(out);}
   renameSync(tmp,path);
  }
  return {event:result.event,replayed:result.replayed,integrity:verifyJournal(result.events)};
 }finally{if(existsSync(tmp))unlinkSync(tmp);closeSync(fd);unlinkSync(lock);}
}
