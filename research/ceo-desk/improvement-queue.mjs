import {createHash} from 'node:crypto';
export function initImprovementQueue(db){
 db.exec("CREATE TABLE IF NOT EXISTS improvement_queue(id TEXT PRIMARY KEY, packet TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending_review')), first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL)");
}
export function recordImprovementPackets(db,packets,now){
 if(!Array.isArray(packets)||packets.length>100||!Number.isSafeInteger(now))throw Error('invalid packet batch');
 const rows=packets.map(p=>{
  if(!p||!['research_analysis','review'].includes(p.kind)||p.state!=='pending_review'||p.executionAuthorized!==false||p.externalAuthorized!==false||typeof p.target!=='string'||typeof p.problem!=='string'||!Array.isArray(p.acceptance))throw Error('invalid packet');
  const body=JSON.stringify(p);if(body.length>16000)throw Error('packet too large');
  const id=createHash('sha256').update(JSON.stringify({target:p.target,kind:p.kind,problem:p.problem,acceptance:p.acceptance})).digest('hex');
  if(id!==p.id)throw Error('packet digest mismatch');
  return {id,body};
 });
 const put=db.prepare("INSERT INTO improvement_queue VALUES(?,?,'pending_review',?,?) ON CONFLICT(id) DO UPDATE SET last_seen=MAX(last_seen,excluded.last_seen)");
 db.exec('SAVEPOINT improvement_batch');
 try{for(const r of rows)put.run(r.id,r.body,now,now);db.exec('RELEASE improvement_batch');}catch(e){db.exec('ROLLBACK TO improvement_batch; RELEASE improvement_batch');throw e;}
}
