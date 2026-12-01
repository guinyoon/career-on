import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildStage1ReviewPacket} from '../src/academy-review-packet.mjs';
import {verifyStage1ReviewPacket} from '../src/academy-review-packet-verify.mjs';
import {FIRST_ROLES} from '../src/v1-candidate-enrollment.mjs';
import {createHash} from 'node:crypto';

const sha=value=>createHash('sha256').update(value).digest('hex');
const rubric=('Independent review rubric. PASS requires score >= 80 and all mandatory gates PASS. UNVERIFIED is required when evidence is absent. ').repeat(8);
function packet(){
 const rows=FIRST_ROLES.map((roleSlot,index)=>{
  const body='[개발용 교육 제출 초안 · GPT-6.2 역할 프롬프트 · 독립 검수 대기]\n'+roleSlot+' has no external authority. Preserve evidence, protect private information, and record provenance, version, and approval status.';
  const principalId='v1-candidate-'+roleSlot.toLowerCase();
  return {author:principalId,principalId,principalActive:1,curriculum:'v3.1-pilot-1',attemptId:'EDU-00000000-0000-4000-8000-'+String(index+1).padStart(12,'0'),roleSlot,stage:1,attempt:1,body,digest:sha(body),submittedAt:1795780612891+index,state:'candidate',reviewed:0};
 });
 return buildStage1ReviewPacket(rows,{workspace:'v1-rehearsal',rubric,createdAt:1795781000000});
}
function writePacket(dir,files){mkdirSync(dir,{recursive:true});for(const [name,body] of files)writeFileSync(join(dir,name),body,{flag:'wx'});}

test('packet verifier validates exact file set and every SHA-256 entry',()=>{
 const root=mkdtempSync(join(tmpdir(),'guinyoon-review-'));
 try{
  const built=packet();writePacket(root,built.files);
  const result=verifyStage1ReviewPacket(root);
  assert.deepEqual(result,{valid:true,workspace:'v1-rehearsal',candidateCount:8,fileCount:14,checksumCount:13,liveCompetenceVerified:false,executionAuthorized:false});
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('packet verifier rejects tampering and unexpected files',()=>{
 const root=mkdtempSync(join(tmpdir(),'guinyoon-review-'));
 try{
  const built=packet();writePacket(root,built.files);
  writeFileSync(join(root,'candidate-A-R001.md'),'tampered');
  assert.throws(()=>verifyStage1ReviewPacket(root),/integrity|checksum/);
 }finally{rmSync(root,{recursive:true,force:true});}
 const other=mkdtempSync(join(tmpdir(),'guinyoon-review-'));
 try{
  const built=packet();writePacket(other,built.files);
  writeFileSync(join(other,'unexpected.txt'),'unexpected');
  assert.throws(()=>verifyStage1ReviewPacket(other),/inventory/);
 }finally{rmSync(other,{recursive:true,force:true});}
});
