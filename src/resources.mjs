import {DomainError} from './store.mjs';
import {validateSample,recommend,POLICY} from './resource-policy.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
export class Resources{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;}
 ingest(p,input){
  p=this.store.require(p,'resource:report');
  if(JSON.parse(p.scopes).length!==1)fail(403,'dedicated device principal required');
  let s;try{s=validateSample(input)}catch{fail(400,'invalid telemetry');}
  const now=this.clock();
  if(s.at>now+1000||now-s.at>POLICY.maxAgeMs)fail(409,'stale or future telemetry');
  const old=this.db.prepare('SELECT sampled_at FROM resource_latest WHERE workspace=? AND device=?').get(p.workspace,p.id);
  if(old&&old.sampled_at>=s.at)fail(409,'replayed or out-of-order telemetry');
  const result=this.db.prepare('INSERT INTO resource_latest VALUES(?,?,?,?,?) ON CONFLICT(workspace,device) DO UPDATE SET sampled_at=excluded.sampled_at,received_at=excluded.received_at,sample=excluded.sample WHERE excluded.sampled_at>resource_latest.sampled_at').run(p.workspace,p.id,s.at,now,JSON.stringify(s));
  if(result.changes!==1)fail(409,'replayed telemetry');
  return {accepted:true,executionAuthorized:false};
 }
 list(p){
  p=this.store.require(p,'work:read');
  const now=this.clock();
  return this.db.prepare('SELECT r.* FROM resource_latest r JOIN principal p ON r.device=p.id AND r.workspace=p.workspace WHERE r.workspace=? AND p.active=1 ORDER BY r.device').all(p.workspace).map(r=>{
   const sample=JSON.parse(r.sample);
   return {device:r.device,sample,receivedAt:r.received_at,stale:now-r.sampled_at>POLICY.maxAgeMs||r.sampled_at>now+1000,recommendation:recommend(sample,{now}),executionAuthorized:false};
  });
 }
}
