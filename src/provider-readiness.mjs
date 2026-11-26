// Explicit readiness evidence; evidence recording does not enable external execution.
import { DomainError,text } from './store.mjs';
import { CLI_CONTRACTS } from './provider-contract.mjs';
const keys=['accountAuthority','includedUsage','billingDisabled','isolatedCredentials','networkIsolation','toolRestrictions','versionVerified'];
const fail=(status,message)=>{throw new DomainError(status,message);};
export class ProviderReadiness {
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;}
 list(p){
  p=this.store.require(p,'work:read');
  const rows=this.db.prepare('SELECT provider,version,checks,recorded_at,expires_at,actor,reviewer,reviewed_at FROM provider_readiness WHERE workspace=? ORDER BY provider').all(p.workspace);
  return Object.entries(CLI_CONTRACTS).map(([provider,contract])=>{
   const row=rows.find(r=>r.provider===provider);
   return {provider,...contract,checks:row?JSON.parse(row.checks):null,recordedAt:row?.recorded_at??null,expiresAt:row?.expires_at??null,
    assessment:!row?'missing':row.expires_at<=this.clock()?'expired':!this.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,row.actor)?'assessor_revoked':row.reviewer&&!this.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,row.reviewer)?'reviewer_revoked':row.reviewer?'reviewed':'pending_review',liveEnabled:false};
  });
 }
 record(p,provider,input){
  p=this.store.require(p,'provider:assess');
  if(!Object.hasOwn(CLI_CONTRACTS,provider)||CLI_CONTRACTS[provider].status!=='contract_ready')fail(400,'unsupported provider');
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='checks,evidence,version')fail(400,'invalid evidence');
  if(input.version!==CLI_CONTRACTS[provider].version)fail(409,'version mismatch');
  const checks=input.checks;
  if(!checks||typeof checks!=='object'||Array.isArray(checks)||Object.keys(checks).length!==keys.length||keys.some(k=>!['PASS','FAIL','UNVERIFIED'].includes(checks[k])))fail(400,'all readiness checks required');
  const evidence=text(input.evidence,2000,'evidence');const now=this.clock();
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const old=this.db.prepare('SELECT * FROM provider_readiness WHERE workspace=? AND provider=?').get(p.workspace,provider);
   if(old&&old.expires_at>now)fail(409,'current assessment exists; wait for expiry or revoke');
   this.db.prepare('INSERT INTO provider_readiness VALUES(?,?,?,?,?,?,?,?,NULL,NULL) ON CONFLICT(workspace,provider) DO UPDATE SET version=excluded.version,checks=excluded.checks,evidence=excluded.evidence,actor=excluded.actor,recorded_at=excluded.recorded_at,expires_at=excluded.expires_at,reviewer=NULL,reviewed_at=NULL').run(p.workspace,provider,input.version,JSON.stringify(checks),evidence,p.id,now,now+3600000);
   this.audit(p,provider,'recorded',JSON.stringify({version:input.version,checks,evidence,expiresAt:now+3600000}));
   this.db.exec('COMMIT');return {provider,assessment:'pending_review',liveEnabled:false};
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 audit(p,provider,action,detail){
  this.db.prepare('INSERT INTO provider_readiness_audit(workspace,provider,actor,action,at,detail) VALUES(?,?,?,?,?,?)').run(p.workspace,provider,p.id,action,this.clock(),detail);
 }
 review(p,provider,input){
  p=this.store.require(p,'provider:review');
  if(!input||typeof input!=='object'||Object.keys(input).sort().join(',')!=='reason')fail(400,'invalid review');
  const reason=text(input.reason,1000,'reason');
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const row=this.db.prepare('SELECT * FROM provider_readiness WHERE workspace=? AND provider=?').get(p.workspace,provider);
   if(!row)fail(404,'assessment not found');
   if(row.actor===p.id)fail(403,'independent assessment review required');
   if(!this.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(p.workspace,row.actor))fail(409,'assessor no longer active');
   if(row.expires_at<=this.clock()||row.reviewer||row.version!==CLI_CONTRACTS[provider]?.version||!keys.every(k=>JSON.parse(row.checks)[k]==='PASS'))fail(409,'assessment incomplete, expired or already reviewed');
   this.db.prepare('UPDATE provider_readiness SET reviewer=?,reviewed_at=? WHERE workspace=? AND provider=?').run(p.id,this.clock(),p.workspace,provider);
   this.audit(p,provider,'reviewed',reason);
   this.db.exec('COMMIT');return {provider,assessment:'reviewed',liveEnabled:false};
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 revoke(p,provider){
  p=this.store.require(p,'provider:review');
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const row=this.db.prepare('SELECT * FROM provider_readiness WHERE workspace=? AND provider=?').get(p.workspace,provider);
   if(!row)fail(404,'assessment not found');
   this.db.prepare('UPDATE provider_readiness SET expires_at=? WHERE workspace=? AND provider=?').run(Math.min(this.clock(),row.expires_at),p.workspace,provider);
   this.audit(p,provider,'revoked','Assessment invalidated');
   this.db.exec('COMMIT');return {provider,assessment:'expired',liveEnabled:false};
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
}
