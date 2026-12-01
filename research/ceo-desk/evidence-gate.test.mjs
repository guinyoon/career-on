import test from 'node:test';
import assert from 'node:assert/strict';
import {assessEvidence} from './evidence-gate.mjs';
const sources=[{id:'s',bodyText:'Applications close on December 14. Eligibility is not stated.'}];
test('exact source quote never automatically verifies semantic claim',()=>{
 const [r]=assessEvidence({sources,claims:[{kind:'observation',claim:'Everyone is eligible',evidence:[{sourceId:'s',quote:'Applications close on December 14.'}]}]});
 assert.equal(r.evidenceStatus,'quote_matched');assert.equal(r.verified,false);assert.equal(r.gate,'UNKNOWN');
});
test('fabricated quotes and missing sources remain unknown',()=>{
 for(const evidence of [[],[{sourceId:'s',quote:'Everyone is eligible'}],[{sourceId:'missing',quote:'Applications close on December 14.'}]])assert.equal(assessEvidence({sources,claims:[{kind:'observation',claim:'Eligibility confirmed',evidence}]} )[0].evidenceStatus,'missing_or_unmatched');
});
test('duplicate sources and invalid claim kinds rejected',()=>{
 assert.throws(()=>assessEvidence({sources:[...sources,...sources],claims:[]}));
 assert.throws(()=>assessEvidence({sources,claims:[{kind:'verified',claim:'x'}]}));
});

test('a matched AI Hub deadline quote stays unverified and an invented time is unmatched',()=>{
 const correction={id:'correction',bodyText:'마감만 변경한다. 12월 12일까지 받는다.'};
 const check=(claim,quote)=>assessEvidence({
  sources:[correction],
  claims:[{kind:'observation',claim,evidence:[{sourceId:correction.id,quote}]}]
 })[0];
 const actual=check('12월 12일',correction.bodyText);
 const expected=check('12월 12일','12월 12일까지 받는다.');
 const invented=check('12월 12일 18:00','12월 12일 18:00까지 받는다.');

 assert.equal(actual.evidenceStatus,'quote_matched');
 assert.equal(expected.evidenceStatus,'quote_matched');
 assert.equal(invented.evidenceStatus,'missing_or_unmatched');
 for(const result of [actual,expected,invented]){
  assert.equal(result.verified,false);
  assert.equal(result.requiresReview,true);
 }
});
