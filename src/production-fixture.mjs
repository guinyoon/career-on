import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync,mkdtempSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {collect} from './resource-monitor.mjs';
import {productionToolPresence} from './production-tools.mjs';
const exec=promisify(execFile);
const EXPECTED=['fixture.docx','fixture.pdf','fixture.png','fixture.pptx','fixture.xlsx'];
const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
function plain(p,dir){try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}}
export function fixtureGate(s,now=Date.now()){
 const blockers=[];
 if(!s||!Number.isSafeInteger(s.at)||s.at>now||now-s.at>15000)blockers.push('stale_telemetry');
 if(s?.ac!==true)blockers.push('ac_required');
 if(typeof s?.cpuTempC!=='number'||!Number.isFinite(s.cpuTempC)||s.cpuTempC<=0||s.cpuTempC>=75)blockers.push('temperature_limit_or_unknown');
 if(typeof s?.cpuPercent!=='number'||!Number.isFinite(s.cpuPercent)||s.cpuPercent<0||s.cpuPercent>=30)blockers.push('cpu_busy_or_unknown');
 if(!Number.isFinite(s?.ramFreeMiB)||s.ramFreeMiB<4096||!Number.isFinite(s?.diskFreeMiB)||s.diskFreeMiB<5120)blockers.push('low_capacity');
 return {allowed:blockers.length===0,blockers};
}
export function validateFixtureReceipt(r,read){
 if(!r||r.kind!=='synthetic_production_fixture'||r.contentRoundtrip!==true||r.layoutVerified!==false||r.productionAuthorized!==false||r.externalAuthorized!==false||!Array.isArray(r.files)||r.files.length!==EXPECTED.length)throw Error('invalid receipt');
 const versions={'python-docx':'1.2.0','python-pptx':'1.0.2',reportlab:'5.1.2',openpyxl:'3.1.5',Pillow:'13.0.0',pypdf:'7.1.1'};
 if(Object.keys(r.versions??{}).length!==Object.keys(versions).length||Object.entries(versions).some(([k,v])=>r.versions[k]!==v))throw Error('version mismatch');
 const files=r.files.map((f,i)=>{
  if(f.name!==EXPECTED[i]||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>1048576||!/^[a-f0-9]{64}$/.test(f.sha256))throw Error('invalid manifest');
  const data=read(f.name);
  if(!Buffer.isBuffer(data)||data.length!==f.bytes||createHash('sha256').update(data).digest('hex')!==f.sha256)throw Error('fixture mismatch');
  return {name:f.name,bytes:f.bytes,sha256:f.sha256};
 });
 return {kind:r.kind,versions,files,contentRoundtrip:true,layoutVerified:false,productionAuthorized:false,externalAuthorized:false};
}
export async function runProductionFixture({execute=false}={}){
 if(process.platform!=='win32')throw Error('Windows staging only');
 const root=resolve('.enterprise-staging'),marker=join(root,'GUINYOON-V1-STAGING');
 if(!plain(root,true)||!plain(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-v1-staging-v1')throw Error('isolated staging required');
 const inventory=productionToolPresence(),resource=fixtureGate((await collect()).sample);
 const ready=inventory.platformSupported&&inventory.tools.every(t=>t.present)&&resource.allowed;
 if(!execute||!ready)return {ready,resource,fixtureExecuted:false,productionAuthorized:false,externalAuthorized:false};
 // One explicit synthetic run. No task-controlled paths, templates, content or command arguments.
 const python=join(root,'tools-venv','Scripts','python.exe'),script=resolve('scripts/production-fixture.py');
 if(!plain(python,false)||!plain(script,false))throw Error('fixed ordinary executable and script required');
 const out=mkdtempSync(join(root,'production-fixture-')),controller=new AbortController();
 let done=false;
 const monitor=setInterval(async()=>{if(done||controller.signal.aborted)return;try{if(!fixtureGate((await collect()).sample).allowed)controller.abort();}catch{controller.abort();}},3000);
 try{
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(systemroot|windir|temp|tmp|userprofile|localappdata|appdata|path)$/i.test(k)));
  const {stdout}=await exec(python,['-I','-B',script,out],{cwd:out,env,windowsHide:true,encoding:'utf8',maxBuffer:16384,timeout:25000,signal:controller.signal});
  const receipt=validateFixtureReceipt(JSON.parse(stdout),name=>{const p=join(out,name);if(!plain(p,false)||lstatSync(p).size>1048576)throw Error('invalid output');return readFileSync(p);});
  if(controller.signal.aborted)throw Error('resource limit');
  return {...receipt,fixtureExecuted:true};
 }finally{done=true;clearInterval(monitor);}
}
