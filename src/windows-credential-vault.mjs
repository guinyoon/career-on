import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const script=join(dirname(fileURLToPath(import.meta.url)),'..','scripts','windows-credential-vault.ps1');
const targetFor=id=>{
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(id))throw Error('invalid principal id');
 return 'GUINYOON/principal/'+id;
};
async function invoke(action,target,secret=null){
 if(process.platform!=='win32')throw Error('Windows Credential Manager is required');
 const payload={action,target,...(secret===null?{}:{secretBase64:Buffer.from(secret,'utf8').toString('base64')})};
 return new Promise((resolve,reject)=>{
  const child=spawn('pwsh.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script],{stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false});
  let stdout='',stderr='',done=false;
  const timer=setTimeout(()=>finish(Error('Credential Manager timeout')),10000);
  const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);child.stdin.destroy();child.kill();error?reject(error):resolve(result);};
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{stdout+=chunk;if(stdout.length>8192)finish(Error('Credential Manager output limit'));});
  child.stderr.on('data',chunk=>{stderr+=chunk;if(stderr.length>4096)finish(Error('Credential Manager error output limit'));});
  child.on('error',()=>finish(Error('Credential Manager process unavailable')));
  child.on('close',code=>{
   if(done)return;
   if(code!==0)return finish(Error('Credential Manager operation failed'));
   try{const result=JSON.parse(stdout.replace(/^\uFEFF/,'').trim());if(result.ok!==true)throw Error();finish(null,result);}
   catch{finish(Error('Credential Manager returned an invalid response'));}
  });
  child.stdin.on('error',()=>finish(Error('Credential Manager input failed')));
  child.stdin.end(JSON.stringify(payload));
 });
}
export async function putPrincipalToken(principalId,token){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error('opaque worker token required');
 const result=await invoke('put',targetFor(principalId),token);
 return {stored:result.action==='put',target:targetFor(principalId),secretReturned:false};
}
export async function getPrincipalToken(principalId){
 const result=await invoke('get',targetFor(principalId));
 if(!result.found)return null;
 const token=Buffer.from(result.secretBase64,'base64').toString('utf8');
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error('stored worker token failed validation');
 return token;
}
export async function deletePrincipalToken(principalId){
 const result=await invoke('delete',targetFor(principalId));
 return {removed:result.removed===true,target:targetFor(principalId),secretReturned:false};
}
export function newWorkerToken(){return randomBytes(32).toString('base64url');}
