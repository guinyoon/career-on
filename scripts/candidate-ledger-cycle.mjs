// P1-D2: one collect -> record -> export cycle of the candidate ledger, designed to be started by an OS scheduler.
// It installs nothing and starts no background process; each invocation runs once and exits.
//
//   node scripts/candidate-ledger-cycle.mjs [--root .enterprise-data] [--token-file <file>] [--out <export.json>]
//                                           [--batches-file <file>] [--lock <file>] [--collect-timeout-minutes 20]
//   npm run candidates:cycle -- --out .enterprise-data/candidate-ledger-export.json
//
// 1. lock    Creates <root>/candidate-ledger-cycle.lock exclusively (pid, host, start time). If another cycle holds it,
//            exit 4 without doing anything. A lock left by a process that no longer runs on this host is removed once.
// 2. collect Runs the Discord collector as a separate process (apps/discord: src/export-opportunities.ts --contract),
//            which crawls the public portals (network) and prints v1 candidate batches, one per source with its health.
//            --batches-file reads batches from a file instead (another producer, or tests); no network then.
//            A collector failure or timeout stops the cycle: nothing is recorded and the export is NOT refreshed, so the
//            bot's freshness check fails loudly instead of treating an old view as current.
// 3. record  Records every batch in the Enterprise ledger (schema V14) with a work:write principal (token file, default
//            <root>/founder.token), one batch at a time: replays are no-ops, a changed batch is a 409 that changes nothing.
// 4. export  With --out, writes the ledger view atomically (only needed by the file fallback of the Discord feed; the
//            /v1 feed reads the ledger directly).
// The lock is released in every case. One JSON summary line goes to stdout.
//
// Exit codes: 0 all batches created/replayed, 2 at least one invalid batch, 3 at least one 409 conflict (other batches are
// still recorded and exported), 4 another cycle is running, 1 any other failure (collector failed, auth, V13 database...).
//
// Scheduling (documentation only; run these yourself after approval, this script never does):
//   Windows Task Scheduler, hourly, from the repository root:
//     schtasks /Create /TN "CareerOn candidate ledger cycle" /SC HOURLY /TR "cmd /c cd /d <repo> && node scripts\candidate-ledger-cycle.mjs --out .enterprise-data\candidate-ledger-export.json >> .enterprise-data\candidate-ledger-cycle.log 2>&1"
//   cron:  7 * * * *  cd <repo> && node scripts/candidate-ledger-cycle.mjs --out .enterprise-data/candidate-ledger-export.json >> .enterprise-data/candidate-ledger-cycle.log 2>&1
// The lock makes overlapping starts harmless; the scheduler should not run the task in parallel either
// (Task Scheduler: "Do not start a new instance").
import {spawnSync} from 'node:child_process';
import {readFileSync,rmSync,writeFileSync} from 'node:fs';
import {hostname} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {withCandidateLedger} from '../src/intake/candidate-ledger.mjs';
import {exitCodeFor,parseBatches,recordBatches,writeAtomically} from '../src/intake/cli.mjs';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const usage='Usage: node scripts/candidate-ledger-cycle.mjs [--root <dir>] [--token-file <file>] [--out <file>] [--batches-file <file>] [--lock <file>] [--collect-timeout-minutes <n>]';
export const LOCK_FILE='candidate-ledger-cycle.lock';
export const LOCK_HELD=4;

export function parseArgs(argv){
 const options={root:'.enterprise-data',tokenFile:null,out:null,batchesFile:null,lock:null,collectTimeoutMinutes:20};
 const names={'--root':'root','--token-file':'tokenFile','--out':'out','--batches-file':'batchesFile','--lock':'lock','--collect-timeout-minutes':'collectTimeoutMinutes'};
 const seen=new Set();
 for(let i=0;i<argv.length;i+=2){
  const name=names[argv[i]],value=argv[i+1];
  if(!name||seen.has(name)||typeof value!=='string'||value.startsWith('--'))throw Error(usage);
  seen.add(name);options[name]=value;
 }
 options.collectTimeoutMinutes=Number(options.collectTimeoutMinutes);
 if(!Number.isInteger(options.collectTimeoutMinutes)||options.collectTimeoutMinutes<1||options.collectTimeoutMinutes>120)throw Error(usage);
 return options;
}

const alive=pid=>{try{process.kill(pid,0);return true;}catch(e){return e.code==='EPERM';}};

/** Exclusive lock file. Returns a release function, or null when another live cycle holds it. */
export function acquireLock(file,{pid=process.pid,host=hostname(),now=()=>new Date()}={}){
 const body=JSON.stringify({pid,host,startedAt:now().toISOString()})+'\n';
 for(let attempt=0;attempt<2;attempt++){
  try{
   writeFileSync(file,body,{flag:'wx',mode:0o600});
   return ()=>{try{if(readFileSync(file,'utf8')===body)rmSync(file);}catch{}};
  }catch(e){
   if(e.code!=='EEXIST')throw e;
   let holder=null;try{holder=JSON.parse(readFileSync(file,'utf8'));}catch{}
   // Only a lock from this host whose process is gone is stale; anything unreadable or foreign is left alone.
   if(attempt===0&&holder&&holder.host===host&&Number.isInteger(holder.pid)&&!alive(holder.pid)){rmSync(file,{force:true});continue;}
   return null;
  }
 }
 return null;
}

function collect(options){
 if(options.batchesFile)return parseBatches(readFileSync(resolve(options.batchesFile),'utf8'));
 const app=join(repo,'apps','discord');
 const r=spawnSync(process.execPath,['--use-system-ca','--import','tsx','src/export-opportunities.ts','--contract'],
  {cwd:app,encoding:'utf8',windowsHide:true,timeout:options.collectTimeoutMinutes*60_000,maxBuffer:64*1024*1024});
 if(r.error||r.status!==0)throw Error('collector failed'+(r.error?': '+r.error.code:' with exit '+r.status)+(r.stderr?': '+r.stderr.trim().slice(-500):''));
 return parseBatches(r.stdout);
}

export function runCycle(options){
 const root=resolve(options.root);
 const lockFile=options.lock?resolve(options.lock):join(root,LOCK_FILE);
 const release=acquireLock(lockFile);
 if(!release)return {code:LOCK_HELD,summary:{status:'locked',lock:lockFile}};
 try{
  const batches=collect(options);
  const {results,view}=withCandidateLedger({root,tokenFile:options.tokenFile,scope:'work:write'},ledger=>{
   const results=recordBatches(ledger,batches);
   return {results,view:options.out?ledger.exportView():null};
  });
  if(view)writeAtomically(resolve(options.out),JSON.stringify(view,null,2)+'\n');
  const count=status=>results.filter(r=>r.status===status).length;
  return {code:exitCodeFor(results),summary:{
   status:'completed',batches:results.length,created:count('created'),replayed:count('replayed'),invalid:count('invalid'),conflicts:count('conflict'),
   export:view?{out:resolve(options.out),sources:view.sources.length,candidates:view.candidates.length,allSourcesComplete:view.allSourcesComplete}:null,
   results:results.filter(r=>r.status==='invalid'||r.status==='conflict'),
  }};
 }finally{release();}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const {code,summary}=runCycle(parseArgs(process.argv.slice(2)));
  process.stdout.write(JSON.stringify({...summary,at:new Date().toISOString()})+'\n');
  process.exitCode=code;
 }catch(e){
  process.stdout.write(JSON.stringify({status:'failed',reason:e instanceof Error?e.message:'candidate ledger cycle failed',at:new Date().toISOString()})+'\n');
  process.exitCode=1;
 }
}
