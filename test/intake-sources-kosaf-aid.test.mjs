// P1-I: 한국장학재단 학자금지원정보 parser, driven by a synthetic saved response (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KOSAF_AID_DATASET_URL, parseKosafAidResponse } from '../src/intake/sources/kosaf-aid.mjs';
import { buildCandidateBatch } from '../src/intake/sources/index.mjs';
import { validateCandidateBatch } from '../src/intake/candidate-ledger.mjs';

const fixture = readFileSync(new URL('./fixtures/intake-sources/kosaf-aid-page1.json', import.meta.url), 'utf8');

test('fixture page becomes contract candidates; bad and duplicate rows are reported, not merged', () => {
  const result = parseKosafAidResponse(fixture);
  assert.equal(result.health, 'partial', 'a rejected row makes the page partial');
  assert.deepEqual(result.page, { page: 1, perPage: 4, totalCount: 4 });
  assert.equal(result.morePages, false);
  assert.deepEqual(result.candidates.map(c => c.title), ['합성시 장학회 합성 지역인재 장학금', '합성 민간재단 합성 꿈나무 장학금']);
  assert.deepEqual(result.rejected.map(r => r.reason), ['missing_title', 'duplicate_listing']);
  const [first, second] = result.candidates;
  assert.equal(first.sourceUrl, KOSAF_AID_DATASET_URL);
  assert.equal(first.organizerUrlHint, 'https://scholarship.example.org/notice?id=1&lang=ko');
  assert.equal(second.organizerUrlHint, null, 'javascript: link is dropped');
  assert.match(first.listingId, /^kosaf-aid:[0-9a-f]{24}$/u);
  assert.match(first.evidenceRefs[0], /^ev:kosaf-aid:[0-9a-f]{24}$/u);
  assert.ok(!/[<>‮]/u.test(second.title), 'markup and bidi override removed');

  const batch = buildCandidateBatch({ producer: 'careeron.intake.kosaf-aid', batchId: 'B-kosaf-0001', observedAt: '2026-12-03T09:00:00+09:00', result });
  assert.equal(validateCandidateBatch(batch), batch);
  assert.equal(batch.sourceHealth, 'partial');
});

test('listingId is stable across row renumbering', () => {
  const body = JSON.parse(fixture);
  const renumbered = { ...body, data: body.data.map((row, i) => ({ ...row, 번호: 100 + i })) };
  assert.deepEqual(parseKosafAidResponse(JSON.stringify(renumbered)).candidates.map(c => c.listingId),
    parseKosafAidResponse(fixture).candidates.map(c => c.listingId));
});

test('clean last page is complete; a page with more to come is partial', () => {
  const row = { 운영기관명: '합성기관', 상품명: '합성 장학금', '홈페이지 주소': 'https://example.org/' };
  assert.equal(parseKosafAidResponse(JSON.stringify({ page: 2, perPage: 1, totalCount: 2, data: [row] })).health, 'complete');
  const first = parseKosafAidResponse(JSON.stringify({ page: 1, perPage: 1, totalCount: 2, data: [row] }));
  assert.equal(first.health, 'partial');
  assert.equal(first.morePages, true);
  assert.equal(parseKosafAidResponse(JSON.stringify({ data: [row] })).health, 'partial', 'unknown paging is not complete');
});

test('unreadable responses fail closed with no candidates', () => {
  for (const [input, failure] of [
    ['not json', 'invalid_json'], ['', 'response_empty'], [null, 'response_not_text'], ['[]', 'unexpected_shape'],
    ['{"code":-4,"msg":"등록되지 않은 인증키"}', 'provider_error'], ['x'.repeat(4 * 1024 * 1024 + 1), 'response_too_large'],
  ]) {
    const result = parseKosafAidResponse(input);
    assert.equal(result.health, 'failed', String(failure));
    assert.equal(result.failure, failure);
    assert.deepEqual(result.candidates, []);
    const batch = buildCandidateBatch({ producer: 'careeron.intake.kosaf-aid', batchId: 'B-kosaf-fail', observedAt: '2026-12-03T00:00:00Z', result });
    assert.equal(validateCandidateBatch(batch).candidates.length, 0);
  }
});

test('__proto__ keys in the response are ignored', () => {
  const result = parseKosafAidResponse('{"__proto__":{"data":[{"상품명":"x"}]}}');
  assert.equal(result.health, 'failed');
  assert.equal({}.data, undefined);
});
