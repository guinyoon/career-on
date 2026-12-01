import {createHash} from 'node:crypto';
import {readdirSync,lstatSync,realpathSync,openSync,fstatSync,readSync,closeSync,constants} from 'node:fs';
import {resolve,join} from 'node:path';
import {FIRST_ROLES} from './v1-candidate-enrollment.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const fail=message=>{throw Error(message);};
const safeName=name=>typeof name==='string'&&/^[A-Za-z0-9._-]{1,120}$/.test(name)&&!name.startsWith('.');
const noSensitiveMaterial=value=>{
 const patterns=[
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,})\b/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}/i,
  /\b\d{6}-[1-4]\d{6}\b/
 ];
 return patterns.every(pattern=>!pattern.test(value));
};

export function verifyStage1ReviewPacket(directory){
 const root=resolve(directory);
 const rootStat=lstatSync(root);
 if(!rootStat.isDirectory()||rootStat.isSymbolicLink()||realpathSync(root)!==root)fail('ordinary packet directory required');
 const names=readdirSync(root).sort();
 if(names.length!==14||names.some(name=>!safeName(name)))fail('unexpected packet file inventory');
 for(const name of names){
  const path=join(root,name),st=lstatSync(path);
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||realpathSync(path)!==path)fail('packet contains a non-ordinary file');
 }
 const read=name=>{
  if(!safeName(name))fail('unsafe packet filename');
  const path=join(root,name);
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try{
   const before=fstatSync(fd),named=lstatSync(path);
   if(!before.isFile()||before.nlink!==1||before.size>65536||named.isSymbolicLink()||
      before.dev!==named.dev||before.ino!==named.ino||realpathSync(path)!==path)fail('packet file identity invalid');
   const bytes=Buffer.alloc(before.size+1);let n=0;
   while(n<bytes.length){const k=readSync(fd,bytes,n,bytes.length-n,null);if(!k)break;n+=k;}
   const after=fstatSync(fd),final=lstatSync(path);
   if(n!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||
      after.ctimeMs!==before.ctimeMs||after.nlink!==1||after.dev!==final.dev||
      after.ino!==final.ino||final.isSymbolicLink())fail('packet file changed during verification');
   return bytes.subarray(0,n).toString('utf8');
  }finally{closeSync(fd);}
 };
 const manifestText=read('manifest.json');
 const manifest=JSON.parse(manifestText);
 if(manifest.schema!=='guinyoon-stage1-development-review-packet-v1'||
    manifest.workspace!=='v1-rehearsal'||manifest.status!=='written_draft_review_only'||
    manifest.provenance!=='GPT-6.2 role-prompt development drafts; local model execution false'||
    manifest.candidateCount!==8||manifest.entries?.length!==8||
    manifest.liveModelSessionAuthorized!==false||manifest.liveCompetenceVerified!==false||
    manifest.qualificationGranted!==false||manifest.executionAuthorized!==false||
    manifest.externalAuthorized!==false)fail('manifest scope or authorization mismatch');
 if(read('manifest.sha256')!==sha(manifestText)+'  manifest.json\n')fail('manifest digest mismatch');
 const expected=new Set(['README.md','rubric.md','review-worksheet.md','manifest.json','manifest.sha256','SHA256SUMS.txt']);
 const roles=new Set();
 for(const entry of manifest.entries){
  if(!FIRST_ROLES.includes(entry.roleSlot)||roles.has(entry.roleSlot)||
     !safeName(entry.file)||entry.file!=='candidate-'+entry.roleSlot+'.md'||
     !/^[a-f0-9]{64}$/.test(entry.bodySha256)||!/^[a-f0-9]{64}$/.test(entry.fileSha256)||
     !Number.isSafeInteger(entry.submittedAt)||entry.stage!==1||entry.attempt!==1||
     !/^EDU-[0-9a-f-]{36}$/i.test(entry.attemptId))fail('candidate manifest entry invalid');
  roles.add(entry.roleSlot);expected.add(entry.file);
  const body=read(entry.file);
  if(sha(body)!==entry.fileSha256||!body.includes('Attempt ID: '+entry.attemptId)||
     !body.includes('SHA-256: '+entry.bodySha256)||!body.includes('written draft only')||
     !noSensitiveMaterial(body))fail('candidate file integrity or content invalid: '+entry.roleSlot);
 }
 if(roles.size!==8||FIRST_ROLES.some(role=>!roles.has(role))||names.some(name=>!expected.has(name))||expected.size!==14)fail('packet file set mismatch');
 const sumsText=read('SHA256SUMS.txt'),lines=sumsText.trimEnd().split('\n');
 if(lines.length!==13||sumsText!==lines.join('\n')+'\n')fail('checksum manifest inventory invalid');
 const seen=new Set();
 for(const line of lines){
  const match=/^([a-f0-9]{64})  ([A-Za-z0-9._-]{1,120})$/.exec(line);
  if(!match||seen.has(match[2])||match[2]==='SHA256SUMS.txt'||!expected.has(match[2]))fail('checksum entry invalid');
  seen.add(match[2]);
  if(sha(read(match[2]))!==match[1])fail('checksum mismatch: '+match[2]);
 }
 if(seen.size!==13||[...expected].some(name=>name!=='SHA256SUMS.txt'&&!seen.has(name)))fail('checksum coverage incomplete');
 if(!read('README.md').includes('not human-authored applications')||
    !read('review-worksheet.md').includes('UNVERIFIED')||
    !read('rubric.md').includes('PASS requires'))fail('review instructions missing');
 return {valid:true,workspace:manifest.workspace,candidateCount:manifest.candidateCount,fileCount:names.length,checksumCount:lines.length,liveCompetenceVerified:false,executionAuthorized:false};
}
