import os from 'node:os';
import {statfs} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {validateSample,recommend} from './resource-policy.mjs';
import {readLhmSensors} from './lhm-sensors.mjs';
const exec=promisify(execFile);
const mib=n=>Math.floor(n/1048576);
const totals=cpus=>cpus.reduce((r,c)=>({idle:r.idle+c.times.idle,total:r.total+Object.values(c.times).reduce((a,b)=>a+b,0)}),{idle:0,total:0});
export function cpuDelta(a,b){const dt=b.total-a.total,di=b.idle-a.idle;return dt>0&&di>=0&&di<=dt?Math.round((1-di/dt)*1000)/10:null;}
async function windows(){
 if(process.platform!=='win32')return {};
 try{
 const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('../scripts/resource-windows.ps1',import.meta.url))],{timeout:10000,maxBuffer:16384,windowsHide:true});
 return JSON.parse(stdout.replace(/^\uFEFF/,''));
 }catch{return {};}
}
export async function collect({diskPath=process.cwd(),intervalMs=500}={}){
 if(!Number.isInteger(intervalMs)||intervalMs<250||intervalMs>5000)throw Error('invalid sample interval');
 const startedAt=Date.now(),a=totals(os.cpus()),probe=windows();
 await delay(intervalMs);
 const b=totals(os.cpus()),cpuPercent=cpuDelta(a,b);
 const sensor=await probe;
 const thermal=process.platform==='win32'?await readLhmSensors():{cpuTempC:null};
 let diskFreeMiB=null;try{const d=await statfs(diskPath);diskFreeMiB=mib(d.bavail*d.bsize);}catch{}
 const total=mib(os.totalmem()),free=mib(os.freemem());
 const sample=validateSample({at:startedAt,cpuPercent,ramTotalMiB:total,ramFreeMiB:Math.min(total,free),diskFreeMiB,gpuPercent:sensor.gpuPercent??null,cpuTempC:thermal.cpuTempC,gpuTempC:sensor.gpuTempC??null,idleSeconds:sensor.idleSeconds??null,ac:sensor.ac??null,batteryPercent:sensor.batteryPercent??null});
 return {inventory:{platform:process.platform,cpuModel:sensor.cpuModel??os.cpus()[0]?.model??null,physicalCores:sensor.physicalCores??null,logicalCores:sensor.logicalCores??os.cpus().length,gpuModels:sensor.gpuModels??[],ramTotalMiB:total},sample,recommendation:recommend(sample)};
}
