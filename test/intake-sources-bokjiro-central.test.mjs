// P1-I: 복지로 중앙부처복지서비스 parser, driven by a synthetic saved XML response (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOKJIRO_CENTRAL_DATASET_URL, parseBokjiroCentralResponse } from '../src/intake/sources/bokjiro-central.mjs';
import { buildCandidateBatch } from '../src/intake/sources/index.mjs';
import { validateCandidateBatch } from '../src/intake/candidate-ledger.mjs';

const fixture = readFileSync(new URL('./fixtures/intake-sources/bokjiro-central-page1.xml', import.meta.url), 'utf8');

test('fixture page becomes contract candidates', () => {
  const result = parseBokjiroCentralResponse(fixture);
  assert.equal(result.health, 'partial', 'the item without servId is rejected');
  assert.equal(result.morePages, false);
  assert.deepEqual(result.candidates.map(c => [c.listingId, c.title]), [
    ['bokjiro-central:WLFSYN00001', '합성 대학생 근로장학 지원'],
    ['bokjiro-central:WLFSYN00002', '합성 노인 돌봄 & 지원'],
  ]);
  assert.equal(result.candidates[0].sourceUrl, 'https://www.example.go.kr/welfare/detail?wlfareInfoId=WLFSYN00001&wlfareInfoReldBztpCd=01');
  assert.equal(result.candidates[1].sourceUrl, BOKJIRO_CENTRAL_DATASET_URL, 'ftp: link rejected');
  assert.deepEqual(result.rejected, [{ index: 2, reason: 'invalid_service_id' }]);
  const batch = buildCandidateBatch({ producer: 'careeron.intake.bokjiro-central', batchId: 'B-bokjiro-0001', observedAt: '2026-12-03T09:00:00+09:00', result });
  assert.equal(validateCandidateBatch(batch), batch);
});

test('theme filter keeps student-support services', () => {
  const result = parseBokjiroCentralResponse(fixture, { themeWords: ['교육'] });
  assert.deepEqual(result.candidates.map(c => c.listingId), ['bokjiro-central:WLFSYN00001']);
});

test('entity declarations, provider errors and other shapes fail closed', () => {
  const xxe = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>'
    + '<wantedList><servList><servId>A</servId><servNm>&e;</servNm></servList></wantedList>';
  assert.equal(parseBokjiroCentralResponse(xxe).failure, 'unsafe_xml');
  assert.equal(parseBokjiroCentralResponse('<wantedList><resultCode>30</resultCode></wantedList>').failure, 'provider_error');
  assert.equal(parseBokjiroCentralResponse('<html><body>점검 중</body></html>').failure, 'unexpected_shape');
  const empty = parseBokjiroCentralResponse('<wantedList><totalCount>0</totalCount><pageNo>1</pageNo><numOfRows>10</numOfRows><resultCode>0</resultCode></wantedList>');
  assert.equal(empty.health, 'complete');
  assert.deepEqual(empty.candidates, []);
});
