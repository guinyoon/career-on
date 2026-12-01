import {resolve} from 'node:path';
import {Store} from '../src/store.mjs';
import {putPrincipalToken,getPrincipalToken} from '../src/windows-credential-vault.mjs';

const principalId='local-founder-admin',workspace='guinyoon';
const scopes=[
 'calendar:read','calendar:write','work:read','work:write','work:review','work:approve',
 'people:manage','people:assess','people:grant','provider:assess','provider:review',
 'resource:report','management:operate','management:delegate','knowledge:read','knowledge:curate',
 'finance:read','finance:record','finance:review','reward:propose','reward:approve','performance:read',
 'business:research','business:propose','business:review','business:approve','business:read',
 'creative:configure','creative:review','tool:configure','tool:approve','evidence:record','evidence:review',
 'evidence:grant','evidence:read','workflow:configure','workflow:approve','research:plan','research:approve',
 'research:execute','research:read','contest:release-plan','development:approve','delivery:inspect',
 'development:inspect','chat:read','chat:write','chat:manage','agent-account:read','agent-account:manage'
];
const store=new Store(resolve('.enterprise-data'));
try{
 const existing=store.db.prepare('SELECT id,workspace,active FROM principal WHERE id=?').get(principalId);
 if(existing){
  if(existing.workspace!==workspace||existing.active!==1)throw Error('existing local admin identity is not active in the expected workspace');
  if(!await getPrincipalToken(principalId))throw Error('admin identity exists but its Credential Manager secret is missing; manual recovery required');
  console.log(JSON.stringify({status:'already_provisioned',principalId,workspace,credentialStore:'Windows Credential Manager',scopeCount:scopes.length,tokenPrinted:false},null,2));
 }else{
  const token=store.provision({id:principalId,workspace,scopes});
  try{
   const result=await putPrincipalToken(principalId,token);
   if(!result.stored)throw Error('Credential Manager did not confirm storage');
  }catch(e){store.revoke(principalId);throw e;}
  console.log(JSON.stringify({status:'provisioned',principalId,workspace,credentialStore:'Windows Credential Manager',scopeCount:scopes.length,tokenPrinted:false,executionAuthorized:false},null,2));
 }
}finally{store.close();}
