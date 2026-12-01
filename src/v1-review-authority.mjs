import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,lstatSync,realpathSync,readFileSync,writeFileSync,renameSync,readdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hash} from './store.mjs';

const ROLES=Object.freeze({
 assessor:{scope:'people:assess',scopes:['people:assess','work:review'],evidence:'competenceRef',requiredFlags:['identityVerified','independenceVerified','competenceVerified']},
 approver:{scope:'people:activate',scopes:['people:activate','work:approve'],evidence:'authorityRef',requiredFlags:['identityVerified','independenceVerified','authorityVerified']}
});
const check=(ok,message)=>{if(!ok)throw Error(message);};
const safe=(value,label,max=300)=>{
 check(typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\r\n\0]/.test(value),'invalid '+label);
 return value.trim();
};
const ordinary=(path,directory)=>{
 try{const stat=lstatSync(path);return !stat.isSymbolicLink()&&(directory?stat.isDirectory():stat.isFile()&&stat.nlink===1)&&realpathSync(path)===path;}catch{return false;}
};
function directory(root){
 const path=resolve(root,'review-authority');
 try{mkdirSync(path,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
 check(ordinary(path,true),'ordinary authority directory required');return path;
}
function metadataFiles(dir){
 return readdirSync(dir).filter(name=>/^v1-human-(assessor|approver)-[a-f0-9-]{12}\.json$/.test(name)).map(name=>{
  const path=join(dir,name);check(ordinary(path,false),'ordinary authority metadata required');
  const value=JSON.parse(readFileSync(path,'utf8'));check(value&&typeof value==='object'&&!Array.isArray(value),'invalid authority metadata');
  return {path,value};
 });
}
function writeMeta(path,value){
 const temp=path+'.'+randomUUID()+'.tmp';
 try{writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});renameSync(temp,path);}
 catch(error){rmSync(temp,{force:true});throw error;}
}
function activeScopeRows(store,workspace,scope){
 return store.db.prepare("SELECT id FROM principal WHERE workspace=? AND active=1 AND EXISTS(SELECT 1 FROM json_each(scopes) WHERE value=?) AND id NOT LIKE 'v1-founder-command-%'").all(workspace,scope);
}
function requireWorkspace(store,workspace){
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace),'explicit V1 workspace required');
 check(store.db.prepare('SELECT 1 FROM project WHERE workspace=? LIMIT 1').get(workspace),'existing V1 workspace required');
}
function findMeta(dir,role,status='active_attested'){
 return metadataFiles(dir).map(x=>x.value).filter(x=>x.role===role&&x.status===status);
}
export function prepareV1HumanAuthority(store,{root,workspace,role,displayName,affiliation,identityRef,competenceRef=null,authorityRef=null,independenceRef}={}){
 requireWorkspace(store,workspace);
 const definition=ROLES[role];check(!!definition,'role must be assessor or approver');
 displayName=safe(displayName,'display name',100);affiliation=safe(affiliation,'affiliation',160);
 identityRef=safe(identityRef,'identity verification reference',500);independenceRef=safe(independenceRef,'independence evidence reference',500);
 if(role==='assessor')competenceRef=safe(competenceRef,'assessor competence evidence reference',500);
 else authorityRef=safe(authorityRef,'approver authority evidence reference',500);
 const dir=directory(root),all=metadataFiles(dir).map(x=>x.value);
 check(!all.some(x=>x.role===role&&['prepared_inactive','active_attested'].includes(x.status)),'an authority of this role is already prepared or active');
 check(definition.scopes.every(scope=>activeScopeRows(store,workspace,scope).length===0),'an unmanaged active authority already exists for this role');
 if(role==='approver'){
  const assessors=findMeta(dir,'assessor');
  check(assessors.length===1&&assessors[0].displayName.toLocaleLowerCase()!==displayName.toLocaleLowerCase(),'activate a separate human assessor first');
  check(store.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(workspace,assessors[0].principalId),'active assessor identity required');
 }
 const principalId='v1-human-'+role+'-'+randomUUID().slice(0,12),metaPath=join(dir,principalId+'.json');
 const token=store.provision({workspace,id:principalId,scopes:definition.scopes});
 try{
  store.revoke(principalId);
  const meta={principalId,workspace,role,displayName,affiliation,identityRef,competenceRef,authorityRef,independenceRef,scope:definition.scope,scopes:definition.scopes,status:'prepared_inactive',createdAt:new Date().toISOString(),credentialStorage:'DPAPI CurrentUser'};
  writeMeta(metaPath,meta);
  return {principalId,role,displayName,scope:definition.scope,scopes:definition.scopes,token,metadataPath:metaPath,status:'prepared_inactive',active:false};
 }catch(error){store.revoke(principalId);rmSync(metaPath,{force:true});throw error;}
}
export function abortV1HumanAuthority(store,{root,workspace,principalId}={}){
 requireWorkspace(store,workspace);principalId=safe(principalId,'principal id',80);
 const dir=directory(root),path=join(dir,principalId+'.json');check(ordinary(path,false),'authority metadata not found');
 const meta=JSON.parse(readFileSync(path,'utf8'));
 check(meta.principalId===principalId&&meta.workspace===workspace&&meta.status==='prepared_inactive','only an inactive prepared authority can be aborted');
 store.revoke(principalId);rmSync(path,{force:true});
 return {principalId,aborted:true,active:false};
}
export function activateV1HumanAuthority(store,{root,workspace,principalId,token,identityVerified=false,independenceVerified=false,competenceVerified=false,authorityVerified=false,adminAttestationVerified=false}={}){
 requireWorkspace(store,workspace);principalId=safe(principalId,'principal id',80);
 check(typeof token==='string'&&/^[A-Za-z0-9_-]{43}$/.test(token),'authority token required');
 check(adminAttestationVerified===true,'local founder administrator attestation required');
 const dir=directory(root),path=join(dir,principalId+'.json');check(ordinary(path,false),'authority metadata not found');
 const meta=JSON.parse(readFileSync(path,'utf8')),definition=ROLES[meta.role];
 check(definition&&meta.principalId===principalId&&meta.workspace===workspace&&meta.status==='prepared_inactive','authority is not awaiting activation');
 check(identityVerified===true&&independenceVerified===true,'identity and independence checks are mandatory');
 if(meta.role==='assessor')check(competenceVerified===true,'assessor competence attestation required');
 if(meta.role==='approver'){
  check(authorityVerified===true,'approver authority attestation required');
  const assessors=findMeta(dir,'assessor');
  check(assessors.length===1&&assessors[0].status==='active_attested'&&assessors[0].displayName.toLocaleLowerCase()!==meta.displayName.toLocaleLowerCase(),'a separate active human assessor is required');
  check(store.db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(workspace,assessors[0].principalId),'assessor principal is not active');
 }
 const row=store.db.prepare('SELECT active,token_hash,scopes FROM principal WHERE workspace=? AND id=?').get(workspace,principalId);
 check(row&&row.active===0&&row.token_hash===hash(token)&&JSON.stringify(JSON.parse(row.scopes))===JSON.stringify(definition.scopes),'prepared principal or token mismatch');
 check(definition.scopes.every(scope=>activeScopeRows(store,workspace,scope).length===0),'another unmanaged authority became active');
 store.db.exec('BEGIN IMMEDIATE');
 try{
  const changed=store.db.prepare('UPDATE principal SET active=1 WHERE workspace=? AND id=? AND active=0').run(workspace,principalId);
  check(changed.changes===1,'authority activation race');store.db.exec('COMMIT');
 }catch(error){try{store.db.exec('ROLLBACK');}catch{}throw error;}
 try{
  check(store.authenticate(token).id===principalId,'post-activation authentication failed');
  meta.status='active_attested';meta.identityStatus='founder_admin_attested';meta.independenceStatus='founder_admin_attested';meta.qualificationStatus=meta.role==='assessor'?'founder_admin_attested':'not_applicable';meta.authorityStatus=meta.role==='approver'?'founder_admin_attested':'not_applicable';meta.activatedAt=new Date().toISOString();meta.attestationFlags={identityVerified:true,independenceVerified:true,competenceVerified:meta.role==='assessor',authorityVerified:meta.role==='approver',adminAttestationVerified:true};
  writeMeta(path,meta);
 }catch(error){store.revoke(principalId);throw error;}
 return {principalId,role:meta.role,displayName:meta.displayName,scope:definition.scope,scopes:definition.scopes,status:'active_attested',tokenPrinted:false,independenceIsFounderAttested:true,cryptographicIdentityProof:false,externalActionsAuthorized:false};
}
