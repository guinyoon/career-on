import {inspectArchitecture,architectureDocument} from './architecture-inspection.mjs';
import {createServer} from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
const assets=Object.fromEntries([['/','portal.html','text/html'],['/portal.js','portal.js','text/javascript'],['/portal.css','portal.css','text/css']].map(([url,file,type])=>[url,[readFileSync(new URL('../web/'+file,import.meta.url)),type+'; charset=utf-8']]));
const digest=v=>createHash('sha256').update(v).digest();
export class ManualOperation{
 constructor({run,clock=Date.now,interval=300000,maxGap=5000,maxSession=8*3600000}){
  if(typeof run!=='function'||!Number.isSafeInteger(interval)||interval<1000||!Number.isSafeInteger(maxGap)||maxGap<1000||!Number.isSafeInteger(maxSession)||maxSession<interval)throw Error('invalid operation config');
  Object.assign(this,{run,clock,interval,maxGap,maxSession});
  this.state='stopped';this.reason='manual_start_required';this.lastBeat=null;this.startedAt=null;this.nextAt=null;this.lastResult=null;this.busy=false;this.cycles=0;
 }
 status(){return {state:this.state,reason:this.reason,startedAt:this.startedAt,nextAt:this.nextAt,cycles:this.cycles,busy:this.busy,lastResult:this.lastResult,modelExecutionAuthorized:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};}
 start(){
  if(this.state!=='stopped'||this.busy)throw Error('already running');
  const now=this.clock();this.state='running';this.reason='manual_start';this.startedAt=now;this.lastBeat=now;this.nextAt=now;this.cycles=0;this.lastResult=null;return this.status();
 }
 stop(reason='manual_stop'){this.state='stopped';this.reason=reason;this.nextAt=null;return this.status();}
 pulse(){
  if(this.state!=='running')return;
  const now=this.clock();
  if(now<this.lastBeat||now-this.lastBeat>this.maxGap){this.stop('clock_or_sleep_gap');return;}
  if(now-this.startedAt>=this.maxSession){this.stop('session_expired');return;}
  this.lastBeat=now;
  if(now<this.nextAt||this.busy)return;
  this.busy=true;
  try{
   const r=this.run();
   if(!r||r.modelCalled!==false||r.externalAuthorized!==false||r.paidBudget!==0||r.productionAuthorized!==false)throw Error('unexpected result');
   this.lastResult={at:r.at,queued:r.queued,openIssues:r.openIssues,dispatchStatus:r.dispatch?.status??'idle',education:r.education??null};
   this.cycles++;this.nextAt=this.clock()+this.interval;
  }catch{this.stop('cycle_failed');}
  finally{this.busy=false;}
 }
}
export function makePortal({adminSecret,operation,readStatus,readStaff,readTechnicalStatus=()=>null}){
 if(typeof adminSecret!=='string'||! /^[A-Za-z0-9_-]{20,128}$/.test(adminSecret)||!operation||typeof readStatus!=='function'||typeof readStaff!=='function')throw Error('local portal configuration required');
 const expected=digest(adminSecret);
 const admin=t=>typeof t==='string'&&t.length<=128&&timingSafeEqual(digest(t),expected);
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  const reply=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
  try{
   const host='127.0.0.1:'+server.address().port;
   if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return reply(403,{error:'local_only'});
   const u=new URL(req.url,'http://'+host);
   if(req.method==='GET'&&Object.hasOwn(assets,u.pathname)){const [body,type]=assets[u.pathname];res.writeHead(200,{'Content-Type':type});res.end(body);return;}
   const token=/^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(req.headers.authorization??'')?.[1];
   if(req.method==='GET'&&u.pathname==='/api/portal/staff'){
    if(!token||admin(token))return reply(403,{error:'staff_required'});
    try{return reply(200,readStaff(token));}catch{return reply(403,{error:'staff_required'});}
   }
   if(!admin(token))return reply(403,{error:'admin_required'});
   if(req.method==='GET'&&u.pathname==='/api/portal/architecture')return reply(200,{...inspectArchitecture(),runtime:readTechnicalStatus()});
   if(req.method==='GET'&&u.pathname.startsWith('/api/portal/architecture/')){const d=architectureDocument(u.pathname.slice('/api/portal/architecture/'.length));return d?reply(200,d):reply(404,{error:'not_found'});}
   if(req.method==='GET'&&u.pathname==='/api/portal/admin')return reply(200,{operation:operation.status(),company:readStatus()});
   if(req.method==='POST'&&['/api/portal/start','/api/portal/stop'].includes(u.pathname)){
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'origin_required'});
    let size=0,parts=[];for await(const b of req){size+=b.length;if(size>16)return reply(413,{error:'body_limit'});parts.push(b);}
    if(Buffer.concat(parts).toString()!=='{}')return reply(400,{error:'empty_object_required'});
    try{return reply(200,u.pathname.endsWith('/start')?operation.start():operation.stop());}catch{return reply(409,{error:'operation_conflict'});}
   }
   return reply(404,{error:'not_found'});
  }catch{return reply(500,{error:'portal_unavailable'});}
 });
 server.requestTimeout=10000;server.headersTimeout=5000;
 return server;
}
