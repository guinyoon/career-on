import {spawn} from 'node:child_process';
import {lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const helperPath=fileURLToPath(new URL('../scripts/v1-awake-clock.ps1',import.meta.url));
const ordinaryFile=path=>{
 const stat=lstatSync(path);
 return stat.isFile()&&!stat.isSymbolicLink()&&realpathSync(path)===path;
};

export async function startWindowsAwakeClock({
 platform=process.platform,
 spawnProcess=spawn,
 systemRoot=process.env.SystemRoot??process.env.WINDIR,
 now=Date.now,
 startupTimeoutMs=3000,
 maxSampleAgeMs=750
}={}){
 if(platform!=='win32'||typeof systemRoot!=='string'||!systemRoot||typeof now!=='function'||
    !Number.isSafeInteger(startupTimeoutMs)||startupTimeoutMs<500||startupTimeoutMs>10000||
    !Number.isSafeInteger(maxSampleAgeMs)||maxSampleAgeMs<250||maxSampleAgeMs>5000){
  throw Error('Windows unbiased interrupt clock required');
 }
 if(!ordinaryFile(helperPath))throw Error('trusted local awake-clock helper required');
 const executable=join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 if(!ordinaryFile(executable))throw Error('Windows PowerShell executable unavailable');
 let child;
 try{
  child=spawnProcess(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helperPath],{
   windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false
  });
 }catch{throw Error('Windows awake-clock process could not start');}
 let latest=null,closed=false,failure=null,buffer='',settled=false;
 let resolveReady,rejectReady;
 const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
 const fail=reason=>{
  if(closed)return;
  failure=reason instanceof Error?reason:Error(String(reason));
  closed=true;
  if(!settled){settled=true;rejectReady(failure);}
  try{child.kill();}catch{}
 };
 const timer=setTimeout(()=>fail('Windows awake-clock startup timeout'),startupTimeoutMs);
 child.stdout.setEncoding('utf8');
 child.stdout.on('data',chunk=>{
  if(closed)return;
  buffer+=chunk;
  if(buffer.length>256){fail('Windows awake-clock output limit');return;}
  let index;
  while((index=buffer.indexOf('\n'))!==-1){
   const line=buffer.slice(0,index).trim();buffer=buffer.slice(index+1);
   if(!/^\d{1,16}$/.test(line)){fail('invalid Windows awake-clock sample');return;}
   const value=Number(line);
   if(!Number.isSafeInteger(value)||value<0||latest&&value<latest.value){fail('non-monotonic Windows awake-clock sample');return;}
   latest={value,receivedAt:now()};
   if(!settled){settled=true;clearTimeout(timer);resolveReady();}
  }
 });
 child.stderr.on('data',()=>{});
 child.on('error',()=>fail('Windows awake-clock process error'));
 child.on('close',code=>{
  if(!closed)fail('Windows awake-clock process exited: '+code);
 });
 try{await ready;}catch(error){clearTimeout(timer);throw error;}
 return Object.freeze({
  read(){
   if(closed||failure||!latest)throw Error('Windows awake clock unavailable');
   const age=now()-latest.receivedAt;
   if(!Number.isFinite(age)||age<0||age>maxSampleAgeMs)throw Error('Windows awake clock sample stale');
   return latest.value;
  },
  close(){
   if(closed)return;
   closed=true;clearTimeout(timer);
   try{child.kill();}catch{}
  }
 });
}
