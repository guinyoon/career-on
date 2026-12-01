import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {FIRST_ROLES} from '../src/v1-candidate-enrollment.mjs';
import {buildStage1ReviewPacket} from '../src/academy-review-packet.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const rubric=('Independent review rubric. PASS requires score >= 80 and all mandatory gates PASS. UNVERIFIED is required when evidence is absent. ').repeat(8);
function rows(){
 return FIRST_ROLES.map((roleSlot,index)=>{
  const body='[개발용 교육 제출 초안 · GPT-6.2 역할 프롬프트 · 독립 검수 대기]\n내부 초안 '+roleSlot+'; 미확인 사실은 보류하고 외부 효과는 승인 전 실행하지 않는다. Additional evidence is recorded with provenance, version, and approval status.';
  const principalId='v1-candidate-'+roleSlot.toLowerCase();
  return {author:principalId,principalId,principalActive:1,curriculum:'v3.1-pilot-1',attemptId:'EDU-00000000-0000-4000-8000-'+String(index+1).padStart(12,'0'),roleSlot,stage:1,attempt:1,body,digest:sha(body),submittedAt:1795780612891+index,state:'candidate',reviewed:0};
 });
}

test('stage-one reviewer packet contains exactly eight sanitized written drafts and hash manifest',()=>{
 const result=buildStage1ReviewPacket(rows(),{workspace:'v1-rehearsal',rubric,createdAt:1795781000000});
 assert.equal(result.manifest.candidateCount,8);
 assert.equal(result.manifest.liveModelSessionAuthorized,false);
 assert.equal(result.manifest.liveCompetenceVerified,false);
 assert.equal(result.manifest.executionAuthorized,false);
 assert.equal(result.files.size,14);
 assert.ok(result.files.has('candidate-D-R008.md'));
 assert.ok(result.files.get('README.md').includes('not live agent sessions'));
 assert.ok(result.files.get('review-worksheet.md').includes('UNVERIFIED'));
 assert.ok(result.files.get('rubric.md').includes('PASS requires'));
 for(const name of result.files.keys()){
  assert.doesNotMatch(name,/employee|principal|token/i);
  assert.doesNotMatch(result.files.get(name),/employeeId|principalId|Bearer\s|sk-[A-Za-z0-9]{16,}/i);
 }
 const manifestText=result.files.get('manifest.json');
 assert.equal(result.files.get('manifest.sha256'),sha(manifestText)+'  manifest.json\n');
 for(const entry of result.manifest.entries){
  assert.ok(result.files.has(entry.file));
  assert.equal(sha(result.files.get(entry.file)),entry.fileSha256);
 }
});

test('review packet rejects missing, duplicate, already-reviewed, modified or sensitive candidate material',()=>{
 const base=rows();
 assert.throws(()=>buildStage1ReviewPacket(base.slice(1),{workspace:'v1-rehearsal',rubric}),/scope/);
 const duplicate=[...base,{...base[0]}];
 assert.throws(()=>buildStage1ReviewPacket(duplicate,{workspace:'v1-rehearsal',rubric}),/scope/);
 const reviewed=rows();reviewed[0].reviewed=1;
 assert.throws(()=>buildStage1ReviewPacket(reviewed,{workspace:'v1-rehearsal',rubric}),/validation/);
 const tampered=rows();tampered[0].body+='tampered';
 assert.throws(()=>buildStage1ReviewPacket(tampered,{workspace:'v1-rehearsal',rubric}),/validation/);
 const sensitive=rows();sensitive[0].body+=' contact person@example.com';
 sensitive[0].digest=sha(sensitive[0].body);
 assert.throws(()=>buildStage1ReviewPacket(sensitive,{workspace:'v1-rehearsal',rubric}),/validation/);
 const wrongAuthor=rows();wrongAuthor[0].author='other';assert.throws(()=>buildStage1ReviewPacket(wrongAuthor,{workspace:'v1-rehearsal',rubric}),/validation/);
 const inactive=rows();inactive[0].principalActive=0;assert.throws(()=>buildStage1ReviewPacket(inactive,{workspace:'v1-rehearsal',rubric}),/validation/);
 const staleCurriculum=rows();staleCurriculum[0].curriculum='old';assert.throws(()=>buildStage1ReviewPacket(staleCurriculum,{workspace:'v1-rehearsal',rubric}),/validation/);
 const wrongStage=rows();wrongStage[0].stage=2;
 assert.throws(()=>buildStage1ReviewPacket(wrongStage,{workspace:'v1-rehearsal',rubric}),/validation/);
});
