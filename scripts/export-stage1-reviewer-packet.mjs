import {randomUUID} from 'node:crypto';
import {mkdirSync,lstatSync,realpathSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openV1StagingStore} from '../src/v1-staging.mjs';
import {buildStage1ReviewPacket} from '../src/academy-review-packet.mjs';

const fail=message=>{throw Error(message);};
const ordinary=(path,directory)=>{
 try{const st=lstatSync(path);return !st.isSymbolicLink()&&(directory?st.isDirectory():st.isFile()&&st.nlink===1)&&realpathSync(path)===path;}catch{return false;}
};
try{
 const [rootArg,workspace,outputRelative,...extra]=process.argv.slice(2);
 if(!rootArg||workspace!=='v1-rehearsal'||!/^reviewer-packets\/[A-Za-z0-9_-]{1,80}$/.test(outputRelative??'')||extra.length)fail('explicit V1 review packet scope required');
 const root=resolve(rootArg);
 if(!ordinary(root,true))fail('ordinary staging root required');
 const output=resolve(root,outputRelative);
 if(!output.startsWith(root+sep))fail('output must remain inside staging root');
 const parent=join(root,'reviewer-packets');
 try{mkdirSync(parent,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 if(!ordinary(parent,true)||lstatSync(parent).isSymbolicLink())fail('ordinary reviewer-packet folder required');
 if(lstatSyncSafe(output))fail('review packet already exists; refusing overwrite');
 const store=openV1StagingStore(root);
 let rows;
 try{
  rows=store.db.prepare("SELECT a.id AS attemptId,e.role_slot AS roleSlot,a.stage,a.attempt,a.body,a.digest,a.submitted_at AS submittedAt,e.state,a.author,e.principal_id AS principalId,pr.active AS principalActive,n.curriculum,CASE WHEN r.attempt_id IS NULL THEN 0 ELSE 1 END AS reviewed FROM academy_attempt a JOIN employee e ON e.workspace=a.workspace AND e.id=a.employee_id JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id JOIN academy_enrollment n ON n.workspace=e.workspace AND n.employee_id=e.id LEFT JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.stage=1 ORDER BY e.role_slot,a.attempt").all(workspace);
 }finally{store.close();}
 const rubricPath=fileURLToPath(new URL('../docs/DEV-v1-stage1-independent-review-rubric-2026-11-27.md',import.meta.url));
 const packet=buildStage1ReviewPacket(rows,{workspace,rubric:readFileSync(rubricPath,'utf8'),createdAt:Date.now()});
 const temp=join(parent,'.tmp-'+randomUUID());
 mkdirSync(temp,{mode:0o700});
 try{
  for(const [name,content] of packet.files){
   if(!/^[A-Za-z0-9._-]{1,120}$/.test(name))fail('unsafe packet filename');
   writeFileSync(join(temp,name),content,{encoding:'utf8',flag:'wx',mode:0o600});
  }
  renameSync(temp,output);
 }catch(error){
  rmSync(temp,{recursive:true,force:true});
  throw error;
 }
 const sums=packet.files.get('manifest.sha256').trim().split(/\s+/)[0];
 process.stdout.write(JSON.stringify({created:true,path:output,candidateCount:packet.manifest.candidateCount,fileCount:packet.files.size,manifestSha256:sums,containsEmployeeIds:false,containsPrincipalIds:false,containsCredentials:false,liveCompetenceVerified:false,executionAuthorized:false},null,2)+'\n');
}catch{
 console.error('Stage-one reviewer packet export blocked; existing staging data was not overwritten.');
 process.exitCode=1;
}
function lstatSyncSafe(path){try{return lstatSync(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
