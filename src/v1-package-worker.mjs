import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync} from 'node:fs';
import {WorkerClient} from './worker-client.mjs';
import {normalizeDeliveryPlan} from './delivery-preflight.mjs';
const script=fileURLToPath(new URL('../scripts/delivery-preflight.mjs',import.meta.url));
export const PACKAGE_WORKER_MARKER='GUINYOON-PACKAGE-WORKER';
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function ordinary(p,dir){try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}}
function staging(rootInput){
 const root=resolve(rootInput),marker=join(root,PACKAGE_WORKER_MARKER),files=join(root,'files');
 if(!ordinary(root,true)||!ordinary(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-package-worker-v1'||!ordinary(files,true))throw Error('isolated package worker staging required');
 return files;
}
function inspect(root,plan,signal){
 return new Promise((ok,fail)=>{
  if(signal?.aborted)return fail(Error('cancelled'));
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|systemroot|windir|comspec|temp|tmp|home|userprofile|pathext|localappdata|appdata)$/i.test(k)));
  const c=spawn(process.execPath,[script,root],{env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe'],signal,timeout:20000});
  let chunks=[],bytes=0,err=0,overflow=false;
  c.stdout.on('data',b=>{bytes+=b.length;if(bytes>65536){overflow=true;c.kill();}else chunks.push(b);});
  c.stderr.on('data',b=>{err+=b.length;if(err>16384){overflow=true;c.kill();}});
  c.stdin.on('error',()=>{});c.on('error',()=>fail(Error('local package inspection interrupted')));
  c.on('close',code=>{
   if(overflow||signal?.aborted)return fail(Error('local package inspection interrupted'));
   try{
    const r=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(![0,1].includes(code)||r.externalAuthorized!==false||r.submissionAuthorized!==false||r.officialRequirementsVerified!==false||!Array.isArray(r.files)||r.files.length!==plan.files.length)throw Error();
    if(code===1&&r.pass===false)return ok(null);
    if(code!==0||r.pass!==true||r.unexpectedEntryCount!==0||r.directoryStable!==true)throw Error();
    const files=plan.files.map((f,i)=>{
     const observed=r.files[i];
     if(observed.name!==f.name||!hash(observed.sha256)||!Number.isSafeInteger(observed.bytes)||observed.bytes<1||observed.bytes>f.maxBytes||observed.signatureMatches!==true||!Array.isArray(observed.errors)||observed.errors.length||f.expectedSha256!==null&&observed.sha256!==f.expectedSha256)throw Error();
     return {...f,expectedSha256:observed.sha256};
    });
    return ok(files);
   }catch{return fail(Error('invalid package inspection outcome'));}
  });
  c.stdin.end(JSON.stringify(plan));
 });
}
// Explicit local operator invocation: file rules must be supplied independently, not guessed from task prose.
export async function runPackageOnce(input){
 if(!exact(input,['origin','token','taskId','briefDigest','stagingRoot','files'])||typeof input.taskId!=='string'||!/^CST-[a-f0-9]{36}$/.test(input.taskId)||!hash(input.briefDigest)||typeof input.stagingRoot!=='string'||!input.stagingRoot.trim()||input.stagingRoot.length>500)throw Error('invalid package worker configuration');
 const root=staging(input.stagingRoot),plan=normalizeDeliveryPlan({files:input.files}),client=new WorkerClient({origin:input.origin,token:input.token});
 return client.runV1Once(async(packet,{signal})=>{
  if(packet.project.kind!=='contest'||packet.stage!=='package'||packet.task.id!==input.taskId||packet.briefDigest!==input.briefDigest)return {outcome:'failed',result:'Approved contest brief does not match package plan; no probe performed'};
  const files=await inspect(root,plan,signal);
  if(!files)return {outcome:'failed',result:'Local package inventory or bytes did not pass; independent operator review required'};
  return {outcome:'result',result:JSON.stringify({summary:'Local file inventory, hashes and basic format checks passed. Official completeness, layout, playback and content remain unverified. Independent inspection required.',files})};
 },{packageTaskId:input.taskId});
}
