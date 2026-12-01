import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {Store,hash} from '../src/store.mjs';
import {getPrincipalToken,putPrincipalToken,deletePrincipalToken} from '../src/windows-credential-vault.mjs';

const args=process.argv.slice(2),flags=new Set(args.filter(x=>x.startsWith('--')&&x!=='--role'&&x!=='--name'&&x!=='--affiliation'&&x!=='--identity-ref'&&x!=='--evidence-ref'&&x!=='--independence-ref'&&x!=='--principal-id'&&x!=='--verified-by'&&x!=='--independent-of'));
const value=name=>{const i=args.indexOf('--'+name);return i<0?null:args[i+1]&&!args[i+1].startsWith('--')?args[i+1]:null;};
const required=name=>{const v=value(name);if(typeof v!=='string'||!v.trim())throw Error('--'+name+' is required');return v.trim();};
const safe=(v,label,max=300)=>{if(typeof v!=='string'||!v.trim()||v.length>max||v.includes('\r')||v.includes('\n')||v.includes('\0'))throw Error('invalid '+label);return v.trim();};
const root=resolve('.enterprise-data'),workspace='guinyoon',dir=join(root,'authority-credentials');
const roles={
 assessor:{scopes:['work:review','people:assess'],capability:'candidate assessment and GPT independent review'},
 approver:{scopes:['work:approve','people:activate'],capability:'GPT final approval and qualified employee activation'}
};
function writeMeta(path,meta){writeFileSync(path,JSON.stringify(meta,null,2)+'\n');}
function copyClipboard(secret){
 return new Promise((resolve,reject)=>{
  const child=spawn('pwsh.exe',['-NoProfile','-NonInteractive','-Command','$value=[Console]::In.ReadToEnd(); Set-Clipboard -Value $value'],{stdio:['pipe','ignore','ignore'],windowsHide:true});
  child.on('error',()=>reject(Error('PowerShell clipboard helper unavailable')));
  child.on('close',code=>code===0?resolve():reject(Error('clipboard operation failed')));
  child.stdin.end(secret);
 });
}
const store=new Store(root);
try{
 if(flags.has('--prepare')){
  if(flags.has('--activate')||flags.has('--copy-token'))throw Error('choose one operation');
  const role=required('role'),definition=roles[role];if(!definition)throw Error('role must be assessor or approver');
  const displayName=safe(required('name'),'display name',120),affiliation=safe(required('affiliation'),'affiliation',160);
  const identityRef=safe(required('identity-ref'),'identity verification reference',500);
  const evidenceRef=safe(required('evidence-ref'),'qualification/authority evidence reference',500);
  const independenceRef=safe(required('independence-ref'),'independence evidence reference',500);
  mkdirSync(dir,{recursive:true});
  const principalId='local-authority-'+role+'-'+randomUUID().slice(0,12),metaPath=join(dir,principalId+'.json');
  if(existsSync(metaPath))throw Error('authority identity collision');
  const token=store.provision({id:principalId,workspace,scopes:definition.scopes});
  store.revoke(principalId);
  let stored=false;
  try{
   const result=await putPrincipalToken(principalId,token);if(!result.stored)throw Error('Credential Manager storage not confirmed');stored=true;
   if(await getPrincipalToken(principalId)!==token)throw Error('Credential Manager round-trip failed');
   const meta={principalId,workspace,role,displayName,affiliation,identityRef,evidenceRef,independenceRef,scopes:definition.scopes,capability:definition.capability,status:'prepared_inactive',qualificationStatus:'pending_attestation',identityStatus:'pending_attestation',independenceStatus:'pending_attestation',createdAt:new Date().toISOString(),tokenPrinted:false};
   writeMeta(metaPath,meta);
  }catch(error){
   store.revoke(principalId);if(stored)await deletePrincipalToken(principalId).catch(()=>{});
   throw error;
  }
  console.log(JSON.stringify({status:'prepared_inactive',principalId,role,displayName,affiliation,scopes:definition.scopes,metadataPath:metaPath,credentialStore:'Windows Credential Manager only',tokenPrinted:false,activationRequired:true,externalActionsAuthorized:false},null,2));
 }else if(flags.has('--activate')){
  if(flags.has('--copy-token'))throw Error('choose one operation');
  const principalId=safe(required('principal-id'),'principal id',80),verifiedBy=safe(required('verified-by'),'verifier principal id',80);
  const metaPath=join(dir,principalId+'.json');if(!existsSync(metaPath))throw Error('prepared authority metadata not found');
  const meta=JSON.parse(readFileSync(metaPath,'utf8'));if(meta.principalId!==principalId||meta.workspace!==workspace||meta.status!=='prepared_inactive'||!roles[meta.role]||!meta.identityRef||!meta.evidenceRef||!meta.independenceRef)throw Error('authority is not awaiting activation or evidence references are incomplete');
  if(!flags.has('--identity-verified')||!flags.has('--independence-verified'))throw Error('identity and independence attestations are required');
  if(meta.role==='assessor'&&!flags.has('--competence-verified'))throw Error('assessor competence attestation is required');
  if(meta.role==='approver'&&!flags.has('--authority-verified'))throw Error('approver authority attestation is required');
  const verifier=store.db.prepare('SELECT workspace,scopes,active FROM principal WHERE id=?').get(verifiedBy);
  if(!verifier||verifier.workspace!==workspace||verifier.active!==1||!JSON.parse(verifier.scopes).includes('people:manage')||verifiedBy===principalId)throw Error('active people:manage verifier required');
  let independentOf=null;
  if(meta.role==='approver'){
   independentOf=safe(required('independent-of'),'independent assessor principal id',80);
   const otherPath=join(dir,independentOf+'.json');if(!existsSync(otherPath))throw Error('independent assessor record not found');
   const other=JSON.parse(readFileSync(otherPath,'utf8'));
   if(other.role!=='assessor'||other.status!=='active_attested'||other.principalId===principalId||other.displayName.toLocaleLowerCase()===meta.displayName.toLocaleLowerCase())throw Error('approver must be a different person from the active assessor');
  }
  const token=await getPrincipalToken(principalId);if(!token)throw Error('prepared token missing from Credential Manager');
  const row=store.db.prepare('SELECT active,token_hash,scopes FROM principal WHERE id=? AND workspace=?').get(principalId,workspace);
  if(!row||row.active!==0||row.token_hash!==hash(token)||JSON.stringify(JSON.parse(row.scopes))!==JSON.stringify(roles[meta.role].scopes))throw Error('prepared principal state or scope mismatch');
  store.db.exec('BEGIN IMMEDIATE');
  try{const result=store.db.prepare('UPDATE principal SET active=1 WHERE id=? AND workspace=? AND active=0').run(principalId,workspace);if(result.changes!==1)throw Error('principal activation race');store.db.exec('COMMIT');}
  catch(error){if(store.db.isTransaction)store.db.exec('ROLLBACK');throw error;}
  try{
   const authenticated=store.authenticate(token);if(authenticated.id!==principalId)throw Error('post-activation authentication failed');
   meta.status='active_attested';meta.identityStatus='admin_attested';meta.independenceStatus='admin_attested';meta.qualificationStatus=meta.role==='assessor'?'admin_attested':'not_applicable';meta.authorityStatus=meta.role==='approver'?'admin_attested':'not_applicable';meta.verifiedBy=verifiedBy;meta.independentOf=independentOf;meta.activatedAt=new Date().toISOString();meta.attestationFlags={identityVerified:true,independenceVerified:true,competenceVerified:flags.has('--competence-verified'),authorityVerified:flags.has('--authority-verified')};
   writeMeta(metaPath,meta);
  }catch(error){store.revoke(principalId);throw error;}
  console.log(JSON.stringify({status:'active_attested',principalId,role:meta.role,displayName:meta.displayName,verifiedBy,independentOf,scopes:roles[meta.role].scopes,tokenPrinted:false,qualificationIsHumanAttested:true,cryptographicIdentityProof:false,taskGrantCreated:false,employeeActivated:false,externalActionsAuthorized:false},null,2));
 }else if(flags.has('--copy-token')){
  const principalId=safe(required('principal-id'),'principal id',80),metaPath=join(dir,principalId+'.json');if(!existsSync(metaPath))throw Error('authority metadata not found');
  const meta=JSON.parse(readFileSync(metaPath,'utf8'));if(meta.status!=='active_attested'||meta.principalId!==principalId)throw Error('only an activated authority token can be exported');
  const token=await getPrincipalToken(principalId);if(!token||store.authenticate(token).id!==principalId)throw Error('authority token failed validation');
  await copyClipboard(token);
  console.log(JSON.stringify({status:'copied_to_local_clipboard',principalId,role:meta.role,tokenPrinted:false,shareOnlyThroughAnApprovedSecureChannel:true},null,2));
 }else throw Error('choose --prepare, --activate or --copy-token');
}finally{store.close();}
