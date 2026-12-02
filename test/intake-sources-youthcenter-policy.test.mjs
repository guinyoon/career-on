// P1-I: 온통청년 청년정책 parser, driven by a synthetic saved response (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseYouthcenterPolicyResponse, YOUTHCENTER_POLICY_DATASET_URL } from '../src/intake/sources/youthcenter-policy.mjs';
import { buildCandidateBatch } from '../src/intake/sources/index.mjs';
import { validateCandidateBatch } from '../src/intake/candidate-ledger.mjs';

const fixture = readFileSync(new URL('./fixtures/intake-sources/youthcenter-policy-page1.json', import.meta.url), 'utf8');

test('fixture page becomes contract candidates; unsafe links and ids are rejected', () => {
  const result = parseYouthcenterPolicyResponse(fixture);
  assert.equal(result.health, 'partial');
  assert.equal(result.morePages, true, 'page 1 of 2');
  assert.deepEqual(result.candidates.map(c => c.listingId), ['youthcenter-policy:20261201000000000001', 'youthcenter-policy:20261201000000000002']);
  const [study, housing] = result.candidates;
  assert.equal(study.sourceUrl, 'https://youth.example.go.kr/policy/1');
  assert.equal(study.organizerUrlHint, 'https://apply.example.go.kr/1');
  assert.equal(housing.sourceUrl, YOUTHCENTER_POLICY_DATASET_URL, 'data: link rejected, dataset page used');
  assert.equal(housing.organizerUrlHint, null);
  assert.deepEqual(result.rejected, [{ index: 2, reason: 'invalid_policy_id' }]);
  const batch = buildCandidateBatch({ producer: 'careeron.intake.youthcenter-policy', batchId: 'B-youth-0001', observedAt: '2026-12-03T09:00:00+09:00', result });
  assert.equal(validateCandidateBatch(batch), batch);
});

test('category filter keeps the education slice; filtered policies are not rejections', () => {
  const result = parseYouthcenterPolicyResponse(fixture, { categoryWords: ['교육'] });
  assert.deepEqual(result.candidates.map(c => c.title), ['합성 대학생 학업장려금']);
  assert.deepEqual(result.rejected.map(r => r.reason), ['invalid_policy_id']);
  assert.throws(() => parseYouthcenterPolicyResponse(fixture, { categoryWords: [''] }), TypeError);
});

test('provider errors and unknown shapes fail closed', () => {
  assert.equal(parseYouthcenterPolicyResponse('{"resultCode":401,"resultMessage":"인증 실패"}').failure, 'provider_error');
  assert.equal(parseYouthcenterPolicyResponse('{"resultCode":200,"result":{}}').failure, 'unexpected_shape');
  assert.equal(parseYouthcenterPolicyResponse('{"youthPolicy":[]}').failure, 'unexpected_shape', 'legacy shape is not guessed');
  const clean = parseYouthcenterPolicyResponse(JSON.stringify({
    resultCode: 200,
    result: { pagging: { totCount: '1', pageNum: '1', pageSize: '10' }, youthPolicyList: [{ plcyNo: 'P1', plcyNm: '합성 정책' }] },
  }));
  assert.equal(clean.health, 'complete');
  assert.equal(clean.candidates[0].sourceUrl, YOUTHCENTER_POLICY_DATASET_URL);
});
