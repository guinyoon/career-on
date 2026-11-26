import {join,resolve} from 'node:path';
import {lstatSync,realpathSync,openSync,fstatSync,readSync,closeSync} from 'node:fs';
const MAX=262144,AGE=25000;
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const blank=()=>({enabled:true,running:false,stale:true,latest:null,history:[],events:[],detail:null,detailStale:true,detailPending:false,detailError:false,executionAuthorized:false,source:'local_snapshot'});
const levels=new Set(['critical_ram','low_ram','low_disk','cpu_busy','thermal_limit','telemetry_incomplete','within_basic_limits']);
const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const nullable=(v,min,max)=>v===null||num(v,min,max);
const time=(v,now,age)=>Number.isSafeInteger(v)&&v>=now-age&&v<=now+1000;
function sample(s,now){
 if(!s||!time(s.at,now,AGE)||!num(s.ramTotalMiB,1,1e9)||!num(s.ramFreeMiB,0,s.ramTotalMiB)||!nullable(s.cpuPercent,0,100)||!nullable(s.diskFreeMiB,0,1e12)||!levels.has(s.level))return null;
 const freshThermal=time(s.sensorAt,now,AGE)&&num(s.cpuTempC,1,150)&&num(s.cpuPackageC,1,150)&&num(s.coreMaxC,1,150)&&s.cpuTempC===Math.max(s.cpuPackageC,s.coreMaxC);
 return {at:s.at,ramTotalMiB:s.ramTotalMiB,ramFreeMiB:s.ramFreeMiB,cpuPercent:s.cpuPercent,diskFreeMiB:s.diskFreeMiB,level:s.level,cpuTempC:freshThermal?s.cpuTempC:null,cpuPackageC:freshThermal?s.cpuPackageC:null,coreMaxC:freshThermal?s.coreMaxC:null,sensorAt:freshThermal?s.sensorAt:null};
}
export function readWatchSnapshot(root,now=Date.now()){
 let fd;
 try{
  root=resolve(root);const rs=lstatSync(root);if(!rs.isDirectory()||rs.isSymbolicLink()||!same(realpathSync(root),root))return blank();
  const path=join(root,'resource-watch-status.json'),s=lstatSync(path);
  if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||!same(realpathSync(path),path)||!time(Math.floor(s.mtimeMs),now,AGE)||s.size<1||s.size>MAX)return blank();
  fd=openSync(path,'r');const f=fstatSync(fd);if(f.ino!==s.ino||f.dev!==s.dev||f.size!==s.size||f.nlink!==1)return blank();
  const b=Buffer.alloc(f.size);if(readSync(fd,b,0,b.length,0)!==b.length)return blank();
  const r=JSON.parse(b.toString('utf8')),latest=sample(r.latest,now);
  if(r.enabled!==true||r.running!==true||r.stale!==false||r.executionAuthorized!==false||r.automaticDeletion!==false||r.automaticProcessTermination!==false||r.snapshotIntervalMs!==15000||!time(r.observedAt,now,AGE)||!latest||latest.at>r.observedAt)return blank();
  // Only fixed numeric telemetry/enum fields cross the local snapshot boundary.
  return {...blank(),running:true,stale:false,observedAt:r.observedAt,latest,events:Array.isArray(r.events)?r.events.slice(-40).filter(e=>time(e?.at,now,600000)&&levels.has(e.level)).map(e=>({at:e.at,level:e.level})):[],detailPending:r.detailPending===true,detailError:r.detailError===true,detailAvailable:!!r.detail,snapshotIntervalMs:15000};
 }catch{return blank();}finally{if(fd!==undefined)closeSync(fd);}
}
