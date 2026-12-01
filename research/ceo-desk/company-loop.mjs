import {initImprovementQueue,recordImprovementPackets} from './improvement-queue.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
const require=(v,m)=>{if(!v)throw Error(m)};
export const MAX_PARALLEL=10;
export class CompanyLoop{
 constructor({path,buildJobs,clock=Date.now,limit=10}){
  require(Number.isInteger(limit)&&limit>=1&&limit<=MAX_PARALLEL,'limit 1..10');require(typeof buildJobs==='function','job factory required');
  this.db=new DatabaseSync(path);this.db.exec("PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS cycle_run(id TEXT PRIMARY KEY,state TEXT NOT NULL,started INTEGER NOT NULL,ended INTEGER); CREATE TABLE IF NOT EXISTS cycle_job(seq INTEGER PRIMARY KEY,run_id TEXT NOT NULL,job_key TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,started INTEGER NOT NULL,ended INTEGER,result TEXT); CREATE INDEX IF NOT EXISTS cycle_job_key_ended ON cycle_job(job_key,ended); CREATE TABLE IF NOT EXISTS cycle_owner(slot INTEGER PRIMARY KEY CHECK(slot=1),run_id TEXT NOT NULL,pid INTEGER NOT NULL);");
  initImprovementQueue(this.db);
  this.buildJobs=buildJobs;this.clock=clock;this.limit=limit;this.state='stopped';this.runId=null;this.active=new Map();this.reason='manual_start_required';this.peak=0;this.timer=null;this.scheduledDelayMs=null;this.nextTickAt=null;
 }
 tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 start(){if(this.state==='running')return this.status();require(this.state==='stopped','previous jobs still stopping');const id=randomUUID();
  this.tx(()=>{
   const owner=this.db.prepare('SELECT * FROM cycle_owner WHERE slot=1').get();
   if(owner){
    let dead=false;try{process.kill(owner.pid,0)}catch(e){dead=e.code==='ESRCH';}
    require(dead,'another company loop owns this database');
    this.db.prepare("UPDATE cycle_run SET state='interrupted',ended=? WHERE id=? AND state IN ('running','stopping')").run(this.clock(),owner.run_id);
    this.db.prepare("UPDATE cycle_job SET state='interrupted',ended=? WHERE run_id=? AND state='running'").run(this.clock(),owner.run_id);
    this.db.prepare('DELETE FROM cycle_owner WHERE slot=1').run();
   }
   require(!this.db.prepare("SELECT 1 FROM cycle_run WHERE state IN ('running','stopping')").get(),'legacy or unknown active run requires recovery');
   this.db.prepare("INSERT INTO cycle_run VALUES(?,'running',?,NULL)").run(id,this.clock());
   this.db.prepare('INSERT INTO cycle_owner VALUES(1,?,?)').run(id,process.pid);
  });
  this.runId=id;this.state='running';this.reason=null;this.peak=0;this.schedule(0);return this.status()}
 schedule(delay=1000){if(this.state!=='running')return;const bounded=Math.max(0,Math.min(60000,Number.isFinite(delay)?Math.floor(delay):1000));if(this.timer){if(this.nextTickAt<=this.clock()+bounded)return;clearTimeout(this.timer);}this.scheduledDelayMs=bounded;this.nextTickAt=this.clock()+bounded;this.timer=setTimeout(()=>{this.timer=null;this.scheduledDelayMs=null;this.nextTickAt=null;try{this.tick()}catch(e){this.reason='scheduler_error';this.stop('scheduler_error')}},bounded)}
 tick(){if(this.state!=='running')return;const now=this.clock(),last=this.db.prepare("SELECT job_key,MAX(ended) AS at FROM cycle_job WHERE ended IS NOT NULL GROUP BY job_key").all(),seen=new Map(last.map(r=>[r.job_key,r.at]));
  const jobs=this.buildJobs(now,{latest:key=>this.latest(key)});require(Array.isArray(jobs)&&jobs.length<=100,'bounded job registry required');require(new Set(jobs.map(j=>j.key)).size===jobs.length,'duplicate job');
  let nextDelay=60000;
  for(const j of jobs){
   if(this.active.size>=this.limit)break;
   require(typeof j.key==='string'&&j.key.length<=120&&typeof j.kind==='string'&&typeof j.run==='function'&&Number.isInteger(j.cooldown)&&j.cooldown>=1000,'invalid job');
   if(this.active.has(j.key)||[...this.active.values()].some(a=>a.group===j.group))continue;
   const dueAt=(seen.get(j.key)??-Infinity)+j.cooldown;
   if(now<dueAt){nextDelay=Math.min(nextDelay,Math.max(1000,dueAt-now));continue;}
   this.launch(j);
  }
  // Work completion wakes the scheduler immediately. When there is no active
  // work, sleep until the next cooldown instead of polling once per second.
  if(this.active.size<this.limit)this.schedule(nextDelay);
 }
 launch(job){
  const runId=this.runId,controller=new AbortController(),started=this.clock();
  const seq=this.db.prepare("INSERT INTO cycle_job(run_id,job_key,kind,state,started) VALUES(?,?,?,'running',?)").run(runId,job.key,job.kind,started).lastInsertRowid;
  const entry={seq,group:job.group,controller,runId};this.active.set(job.key,entry);this.peak=Math.max(this.peak,this.active.size);
  entry.done=Promise.resolve().then(()=>{if(controller.signal.aborted)throw Error('cancelled');return job.run(controller.signal)}).then(result=>{
   if(this.state!=='running'||this.runId!==runId||controller.signal.aborted){this.finish(seq,'discarded',null);return}
   require(result&&typeof result==='object','structured result required');const body=JSON.stringify(result);require(body.length<=2000000,'result too large');
   if(job.key==='self-improvement')recordImprovementPackets(this.db,result.packets,this.clock());
   this.finish(seq,'result_received',body);
  }).catch(error=>{this.finish(seq,controller.signal.aborted||this.state!=='running'?'discarded':'failed',JSON.stringify({error:String(error?.message??error).slice(0,300)}))}).finally(()=>{
   this.active.delete(job.key);if(this.state==='stopping'&&!this.active.size)this.stopped();else this.schedule(0);
  });
 }
 finish(seq,state,result){this.db.prepare("UPDATE cycle_job SET state=?,ended=?,result=? WHERE seq=? AND state='running'").run(state,this.clock(),result,seq)}
 stop(reason='manual_stop'){if(this.state==='stopped')return this.status();this.state='stopping';this.reason=reason;clearTimeout(this.timer);this.timer=null;this.scheduledDelayMs=null;this.nextTickAt=null;this.db.prepare("UPDATE cycle_run SET state='stopping' WHERE id=?").run(this.runId);for(const e of this.active.values())e.controller.abort();if(!this.active.size)this.stopped();return this.status()}
 stopped(){this.tx(()=>{this.db.prepare("UPDATE cycle_run SET state='stopped',ended=? WHERE id=?").run(this.clock(),this.runId);this.db.prepare('DELETE FROM cycle_owner WHERE slot=1 AND run_id=?').run(this.runId);});this.state='stopped'}
 latest(key){const row=this.db.prepare("SELECT result FROM cycle_job WHERE job_key=? AND state='result_received' ORDER BY seq DESC LIMIT 1").get(key);return row?JSON.parse(row.result):null}
 status(){const recent=this.db.prepare("SELECT seq,job_key AS key,kind,state,started,ended FROM cycle_job ORDER BY seq DESC LIMIT 20").all(),totals=this.db.prepare("SELECT state,count(*) AS n FROM cycle_job GROUP BY state").all();return {state:this.state,reason:this.reason,runId:this.runId,active:this.active.size,limit:this.limit,peak:this.peak,activeKeys:[...this.active.keys()],scheduledDelayMs:this.scheduledDelayMs,nextTickAt:this.nextTickAt,totals,recent,modelConnected:false,scope:'isolated_research',productionAuthorized:false,additionalSpendKrw:0}}
 async close(){this.stop('shutdown');await Promise.allSettled([...this.active.values()].map(a=>a.done));this.db.close()}
}
