import test from 'node:test';
import assert from 'node:assert/strict';
import {renderAcademyPrompt} from '../src/v1-academy-queue.mjs';

test('candidate academy prompt is valid Korean text and carries fail-closed boundaries',()=>{
 const prompt=renderAcademyPrompt({kind:'academy_candidate_request',version:1,roleSlot:'A-R001',stage:1});
 assert.match(prompt,/당신은 GUINYOON의 AI 직원 후보입니다/);
 assert.match(prompt,/UNVERIFIED/);
 assert.match(prompt,/외부 사이트 접속/);
 assert.match(prompt,/independent human review/);
 assert.doesNotMatch(prompt,/�/);
 assert.ok(prompt.includes('\n'));
});
