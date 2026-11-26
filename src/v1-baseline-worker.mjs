import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {WorkerClient} from './worker-client.mjs';
import {normalizeRepositoryPlan} from './repository-preflight.mjs';
const script=fileURLToPath(new URL('../scripts/repository-preflight.mjs',import.meta.url));
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
const scope=rows=>rows.map(r=>JSON.stringify([r.url.toLowerCase().replace(/\.git$/,''),r.baseCommit])).sort().join('\n');
function inspect(root,plan,signal){
 return new Promise((ok,fail)=>{
  if(signal?.aborted)return fail(Error('cancelled'));
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|systemroot|windir|comspec|temp|tmp|home|userprofile|pathext|localappdata|appdata)$/i.test(k)));
  const c=spawn(process.execPath,[script,root],{env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe'],signal,timeout:20000});
  let out='',errBytes=0,overflow=false;
  c.stdout.on('data',b=>{out+=b.toString('utf8');if(Buffer.byteLength(out)>16384){overflow=true;c.kill();}});
  c.stderr.on('data',b=>{errBytes+=b.length;if(errBytes>16384){overflow=true;c.kill();}});
  c.stdin.on('error',()=>{});c.on('error',()=>fail(Error('local inspection interrupted')));
  c.on('close',code=>{
   if(overflow||signal?.aborted)return fail(Error('local inspection interrupted'));
   try{const r=JSON.parse(out);if(![0,1].includes(code)||r.remoteContacted!==false||r.externalAuthorized!==false||r.ownershipVerified!==false||r.testCommandsExecuted!==false||!Array.isArray(r.repositories)||r.repositories.length!==plan.repositories.length)throw Error();
    if(code===0&&r.pass===true&&r.repositories.every((x,i)=>x.pass===true&&x.directory===plan.repositories[i].directory&&x.observedHead===plan.repositories[i].baseCommit&&x.originMatches===true&&x.clean===true))return ok(true);
    if(code===1&&r.pass===false)return ok(false);
    throw Error();
   }catch{return fail(Error('invalid inspection outcome'));}
  });
  c.stdin.end(JSON.stringify(plan));
 });
}
// Explicit trusted local operator invocation, exactly one approved baseline task, no automatic acceptance.
export async function runBaselineOnce(input){
 if(!exact(input,['origin','token','taskId','stagingRoot','repositories'])||typeof input.taskId!=='string'||!/^DEV-[a-f0-9]{36}$/.test(input.taskId)||typeof input.stagingRoot!=='string'||!input.stagingRoot.trim()||input.stagingRoot.length>500)throw Error('invalid baseline worker configuration');
 const root=resolve(input.stagingRoot),plan=normalizeRepositoryPlan({repositories:input.repositories}),client=new WorkerClient({origin:input.origin,token:input.token});
 return client.runV1Once(async(packet,{signal})=>{
  if(packet.project.kind!=='development'||packet.stage!=='baseline'||packet.task.id!==input.taskId||scope(packet.brief.repositories)!==scope(plan.repositories))return {outcome:'failed',result:'Approved repository scope differs from local inspection plan; no probe performed'};
  if(!await inspect(root,plan,signal))return {outcome:'failed',result:'Local checkout baseline inspection did not pass; independent operator review required'};
  return {outcome:'result',result:JSON.stringify({summary:'Local Git baseline probe passed for approved scope; remote ownership, ignored files, tests and future checkout state remain unverified. Independent inspection required.',repositories:plan.repositories})};
 },{baselineTaskId:input.taskId});
}
