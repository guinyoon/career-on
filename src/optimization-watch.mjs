import os from 'node:os';
import {statfs} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {cpuDelta} from './resource-monitor.mjs';
import {optimizeReport} from './resource-optimization.mjs';
import {readLhmSensors} from './lhm-sensors.mjs';
const exec=promisify(execFile);
const mib=n=>Math.floor(n/1048576);
const totals=()=>os.cpus().reduce((r,c)=>({idle:r.idle+c.times.idle,total:r.total+Object.values(c.times).reduce((a,b)=>a+b,0)}),{idle:0,total:0});
export const WATCH_POLICY=Object.freeze({intervalMs:5000,staleMs:15000,detailIntervalMs:300000,pressureCooldownMs:120000,historyLimit:120,ramTargetMiB:4096,criticalRamMiB:2048,diskTargetMiB:5120});
export function fastProbe({diskPath=process.cwd()}={}){
 let previous=totals();
 return async()=>{
  const next=totals(),cpuPercent=cpuDelta(previous,next);previous=next;
  const total=mib(os.totalmem()),free=Math.min(total,mib(os.freemem()));
  let diskFreeMiB=null;try{const d=await statfs(diskPath);diskFreeMiB=mib(d.bavail*d.bsize);}catch{}
  const thermal=process.platform==='win32'?await readLhmSensors():{cpuTempC:null,cpuPackageC:null,coreMaxC:null,sensorAt:null};
  return {at:Date.now(),cpuPercent,ramTotalMiB:total,ramFreeMiB:free,diskFreeMiB,cpuTempC:thermal.cpuTempC,cpuPackageC:thermal.cpuPackageC,coreMaxC:thermal.coreMaxC,sensorAt:thermal.sensorAt};
 };
}
export async function detailProbe(){
 if(process.platform!=='win32')throw Error('Windows detail unavailable');
 const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('../scripts/resource-optimization.ps1',import.meta.url))],{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:65536});
 return optimizeReport(JSON.parse(stdout.replace(/^\uFEFF/,'')));
}
const num=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
function valid(s,n){
 return s&&Number.isSafeInteger(s.at)&&s.at<=n&&n-s.at<=WATCH_POLICY.staleMs&&num(s.ramTotalMiB,1,1e9)&&num(s.ramFreeMiB,0,s.ramTotalMiB)&&(s.cpuPercent===null||num(s.cpuPercent,0,100))&&(s.diskFreeMiB===null||num(s.diskFreeMiB,0,1e12));
}
function pressure(s){
 if(s.cpuTempC!=null&&s.cpuTempC>=75)return 'thermal_limit';
 if(s.ramFreeMiB<WATCH_POLICY.criticalRamMiB)return 'critical_ram';
 if(s.diskFreeMiB!==null&&s.diskFreeMiB<WATCH_POLICY.diskTargetMiB)return 'low_disk';
 if(s.ramFreeMiB<WATCH_POLICY.ramTargetMiB)return 'low_ram';
 if(s.cpuPercent!==null&&s.cpuPercent>=70)return 'cpu_busy';
 if(s.cpuPercent===null||s.diskFreeMiB===null)return 'telemetry_incomplete';
 return 'within_basic_limits';
}
// Explicit local process only. Fast polling never starts PowerShell; slower detail jobs never overlap.
export class OptimizationWatch{
 constructor({probe=fastProbe(),detail=detailProbe,clock=Date.now}={}){
  this.probe=probe;this.detail=detail;this.clock=clock;this.history=[];this.latest=null;this.report=null;this.detailAt=null;this.lastAttempt=null;this.detailError=false;this.failures=0;this.running=false;this.pending=null;this.busy=false;this.timer=null;this.pressureCount=0;this.lastPressure=null;this.events=[];
 }
 async tick(){
  if(!this.running||this.busy)return;
  this.busy=true;
  try{
   const s=await this.probe(),n=this.clock();
   if(!this.running)return;
   if(!valid(s,n)||this.latest&&s.at<=this.latest.at)throw Error('invalid sample');
   const level=pressure(s);
   this.pressureCount=level===this.lastPressure?this.pressureCount+1:1;
   if(level!==this.lastPressure){this.events.push({at:s.at,level});if(this.events.length>40)this.events.shift();}
   this.lastPressure=level;
   this.latest={...s,level};this.history.push(this.latest);if(this.history.length>WATCH_POLICY.historyLimit)this.history.shift();
   this.failures=0;
   const elapsed=this.lastAttempt===null?Infinity:n-this.lastAttempt;
   const urgent=['critical_ram','low_disk','low_ram','cpu_busy','thermal_limit'].includes(level)&&this.pressureCount>=3&&elapsed>=WATCH_POLICY.pressureCooldownMs;
   if(!this.pending&&(elapsed>=WATCH_POLICY.detailIntervalMs||urgent)){
    this.lastAttempt=n;this.detailError=false;
    this.pending=Promise.resolve().then(()=>this.detail()).then(r=>{
     if(this.running&&r?.readOnly===true&&r.automaticDeletion===false&&Number.isSafeInteger(r.observedAt)&&r.observedAt>=n-1000&&r.observedAt<=this.clock()){this.report=r;this.detailAt=r.observedAt;}else if(this.running)this.detailError=true;
    }).catch(()=>{if(this.running)this.detailError=true;}).finally(()=>{this.pending=null;});
   }
  }catch{if(this.running){this.failures++;this.pressureCount=0;}}
  finally{this.busy=false;}
 }
 start(){
  if(this.running)return;
  this.running=true;
  const cycle=async()=>{await this.tick();if(this.running)this.timer=setTimeout(cycle,WATCH_POLICY.intervalMs);};
  void cycle();
 }
 stop(){this.running=false;clearTimeout(this.timer);this.timer=null;}
 snapshot(){
  const now=this.clock(),stale=!this.running||!this.latest||now-this.latest.at>WATCH_POLICY.staleMs||now<this.latest.at||this.failures>0;
  const detailStale=this.detailAt===null||now-this.detailAt>WATCH_POLICY.detailIntervalMs+WATCH_POLICY.staleMs||now<this.detailAt||this.detailError||!this.running;
  return structuredClone({enabled:true,running:this.running,observedAt:now,stale,latest:this.latest,history:this.history,events:this.events,detail:this.report,detailStale,detailPending:!!this.pending,detailError:this.detailError,policy:WATCH_POLICY,automaticDeletion:false,automaticProcessTermination:false,executionAuthorized:false,thermalVerified:false});
 }
}
