import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Store} from '../src/store.mjs';
import {getPrincipalToken,putPrincipalToken} from '../src/windows-credential-vault.mjs';

const dataRoot=resolve('.enterprise-data'),principalId='local-founder-company-viewer',tokenPath=join(dataRoot,'company-viewer.token'),workspace='guinyoon';
const scopes=['work:read','research:read','business:read','finance:read','knowledge:read','performance:read','agent-account:read'];
const exactScopes=v=>JSON.stringify([...JSON.parse(v)].sort())===JSON.stringify([...scopes].sort());
const store=new Store(dataRoot);
let created=false,stored=false;
try{
 const row=store.db.prepare('SELECT id,workspace,scopes,active FROM principal WHERE id=?').get(principalId);
 let token=null;
 if(row){
  if(row.workspace!==workspace||row.active!==1||!exactScopes(row.scopes))throw Error('existing company viewer principal has unexpected workspace, state or scopes');
  const fileToken=existsSync(tokenPath)?readFileSync(tokenPath,'utf8').trim():null;
  const vaultToken=await getPrincipalToken(principalId);
  if(fileToken){
   const p=store.authenticate(fileToken);
   if(p.id!==principalId||p.workspace!==workspace||!exactScopes(p.scopes))throw Error('existing company viewer token file failed identity validation');
   if(vaultToken&&vaultToken!==fileToken)throw Error('Credential Manager and viewer token file disagree');
   token=fileToken;
   if(!vaultToken){await putPrincipalToken(principalId,token);stored=true;}
  }else if(vaultToken){
   const p=store.authenticate(vaultToken);
   if(p.id!==principalId||p.workspace!==workspace||!exactScopes(p.scopes))throw Error('Credential Manager viewer token failed identity validation');
   token=vaultToken;writeFileSync(tokenPath,token+'\n',{flag:'wx',mode:0o600});
  }else throw Error('viewer identity exists but both token stores are missing; refusing to reissue');
 }else{
  if(existsSync(tokenPath))throw Error('orphan company viewer token file exists; refusing overwrite');
  token=store.provision({id:principalId,workspace,scopes});
  try{
   const result=await putPrincipalToken(principalId,token);
   if(!result.stored)throw Error('Credential Manager did not confirm viewer token storage');
   stored=true;
   writeFileSync(tokenPath,token+'\n',{flag:'wx',mode:0o600});
   created=true;
  }catch(e){
   if(stored)await import('../src/windows-credential-vault.mjs').then(m=>m.deletePrincipalToken(principalId)).catch(()=>{});
   store.revoke(principalId);
   throw e;
  }
 }
 const verified=store.authenticate(token);
 if(verified.id!==principalId||verified.workspace!==workspace||!exactScopes(verified.scopes))throw Error('final viewer identity verification failed');
 console.log(JSON.stringify({status:created?'created':'verified',principalId,workspace,tokenFile:tokenPath,credentialStore:'Windows Credential Manager',scopes,writeScopes:[],reviewScopes:[],tokenPrinted:false,readOnly:true},null,2));
}finally{store.close();}
