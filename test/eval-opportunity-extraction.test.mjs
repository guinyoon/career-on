import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {EXTRACTION_FIELDS, deadlineMatchesQuote, gateExtraction, runOpportunityEval} from '../src/eval/opportunity-extraction.mjs';

const dataset = JSON.parse(readFileSync(new URL('../src/eval/fixtures/synthetic-opportunities.json', import.meta.url), 'utf8'));
const response = (known = []) => JSON.stringify({facts: EXTRACTION_FIELDS.map(field => {
  const fact = known.find(item => item.field === field);
  return fact ? {...fact, status: 'confirmed'} : {field, status: 'unknown', value: null, quote: null};
})});

test('synthetic fixture exercises the evaluator using scripted responses', async () => {
  let index = 0;
  const result = await runOpportunityEval(dataset, {complete: async request => {
    const content = response(dataset.cases[index++].expected.facts);
    assert.equal(request.accept(content), true);
    return {ok: true, content};
  }});
  assert.equal(result.summary.cases, 5);
  assert.equal(result.summary.valueAccuracy, 1);
  assert.equal(result.summary.gate.passed, true);
});

test('matching quotes cannot substantiate invented facts or revised minute precision', async () => {
  const quote = '접수 마감: 2026년 12월 15일 18:00';
  const fee = '참가비는 무료입니다.';
  assert.equal(deadlineMatchesQuote('2026-12-15T18:00', quote), true);
  assert.equal(deadlineMatchesQuote('2026-12-15T18:15', quote), false);
  assert.equal(deadlineMatchesQuote('2026-12-15', quote), false);
  assert.equal(deadlineMatchesQuote('2026-12-05', '접수 마감: 2026년 5월 12일'), false);
  assert.equal(deadlineMatchesQuote('2026-12-20', '신청 기간: 2026-12-01 ~ 2026-12-20'), true);
  assert.equal(deadlineMatchesQuote('2026-12-20', '추천 마감 2026-12-10 및 학생 마감 2026-12-20'), false);
  const fabricated = response([{field: 'fee', value: '100만 원', quote: fee}]);
  const gated = gateExtraction(fee, fabricated).find(item => item.field === 'fee');
  assert.equal(gated.status, 'unknown');
  assert.equal(gated.value, null);
  const result = await runOpportunityEval({...dataset, cases: [dataset.cases[0]]},
    {complete: async request => {
      assert.equal(request.accept(fabricated), false);
      return {ok: true, content: fabricated};
    }});
  assert.equal(result.summary.unsupportedConfirmed, 1);
  assert.equal(result.summary.gate.passed, false);
});

test('a deadline requires an explicit deadline context and a whole time', () => {
  const publication = '게시일: 2026년 12월 15일';
  const withSeconds = '접수 마감: 2026년 12월 15일 18:00:30';
  assert.equal(deadlineMatchesQuote('2026-12-15', publication), false);
  assert.equal(deadlineMatchesQuote('2026-12-01', '신청 기간: 2026년 12월 1일 ~ 12월 20일'), false);
  assert.equal(deadlineMatchesQuote('2026-12-01', '신청 기간: 2026-12-20 ~ 2026-12-01'), false);
  assert.equal(deadlineMatchesQuote('2026-12-15T18:00', '신청 마감: 2026-12-15T18:00Z'), false);
  const exclusion = '참가비는 무료가 아닙니다.';
  const output = response([{field: 'fee', value: '무료', quote: exclusion}]);
  assert.equal(gateExtraction(exclusion, output).find(item => item.field === 'fee').status, 'unknown');
  assert.equal(deadlineMatchesQuote('2026-12-15T18:00', withSeconds), false);
  assert.equal(deadlineMatchesQuote('2026-12-15', withSeconds), false);
  assert.equal(deadlineMatchesQuote('2026-12-15', '신청 마감: 2026년 12월 15일 오후 6시'), false);
});

test('clipped source sentences cannot hide a negation or a second deadline', () => {
  for (const [source, field, value, quote] of [
    ['참가비는 무료가 아닙니다.', 'fee', '무료', '참가비는 무료'],
    ['추천 마감 2026-12-10 및 학생 마감 2026-12-20.', 'deadline', '2026-12-20', '학생 마감 2026-12-20.'],
    ['신청 기간: 2026년 12월 1일 ~ 12월 20일', 'deadline', '2026-12-01', '신청 기간: 2026년 12월 1일'],
  ]) {
    const fact = gateExtraction(source, response([{field, value, quote}])).find(item => item.field === field);
    assert.equal(fact.status, 'unknown', quote);
  }
  const fee = {field: 'fee', value: '무료', quote: '참가비는 무료입니다.'};
  assert.equal(gateExtraction('온라인 신청을 받습니다. ' + fee.quote, response([fee])).find(item => item.field === 'fee').status, 'confirmed');
});
