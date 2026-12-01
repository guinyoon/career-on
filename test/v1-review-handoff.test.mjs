import assert from 'node:assert/strict';
import test from 'node:test';
import {buildV1ReviewHandoffSummary} from '../src/v1-review-handoff.mjs';

const base={id:'TASK-REVIEW-01',version:7,status:'in_review',statusLabel:'검수 대기',projectTitle:'공모전 참가 준비',projectKind:'contest',roleSlot:'D-R004',dueDay:'2026-12-02',submitted:true,projectSourceUrl:'https://example.org/official-notice',description:'주최기관 공식 공고와 FAQ에서 참가 자격을 확인한다.',acceptance:'자격 요건별 공식 근거 URL과 확인 시각을 기록한다.',evidence:'공식 공고의 참가 대상 항목과 FAQ 답변을 대조했다.',blockReason:'',reviewBlockers:['전용 공모전 단계 검수 경로 필요'],runs:[{status:'completed',statusLabel:'실행 완료',attempts:2,taskVersion:7,updatedAt:'2026-11-30T03:00:00.000Z'}],events:[{at:'2026-11-30T03:00:00.000Z',label:'결과 제출',detail:'근거 자료 3건을 제출했다.'}],history:[{version:7,at:'2026-11-30T03:00:00.000Z',statusLabel:'검수 대기',summary:'직원 결과 제출'}]};

test('review handoff is a deterministic, version-bound summary of persisted evidence',()=>{
 const result=buildV1ReviewHandoffSummary(base,{generatedAt:1796000000000});
 assert.equal(result.format,'markdown');assert.equal(result.taskId,base.id);assert.equal(result.taskVersion,7);assert.equal(result.awaitingReview,true);assert.equal(result.hasEvidence,true);assert.equal(result.specializedReviewRequired,true);
 for(const expected of ['독립 검수 인계 요약','TASK-REVIEW-01','v7','공모전 참가 준비','참가 자격을 확인한다','자격 요건별 공식 근거 URL','공식 공고의 참가 대상 항목','전용 공모전 단계 검수 경로 필요','실행 완료','결과 제출','UNVERIFIED','모델 호출, 외부 제출'])assert.ok(result.markdown.includes(expected),expected);
});

test('review handoff bounds lists and quotes untrusted multiline evidence',()=>{
 const result=buildV1ReviewHandoffSummary({...base,evidence:'검증된 문장\n## 임의의 새 섹션\n'+ 'x'.repeat(4000),runs:Array.from({length:15},(_,i)=>({status:'completed',statusLabel:'실행 '+i,attempts:1,taskVersion:7,updatedAt:1796000000000}))},{generatedAt:1796000000000});
 assert.ok(result.markdown.includes('> 검증된 문장\n> ## 임의의 새 섹션'));
 assert.ok(result.markdown.includes('실행 9'));
 assert.ok(!result.markdown.includes('실행 10'));
 assert.ok(result.markdown.length<12000);
});

test('review handoff does not imply a review decision for unsubmitted work',()=>{
 const result=buildV1ReviewHandoffSummary({...base,status:'in_progress',submitted:false,evidence:''},{generatedAt:1796000000000});
 assert.equal(result.awaitingReview,false);assert.equal(result.hasEvidence,false);assert.ok(result.markdown.includes('제출 상태: 제출 기록 없음'));assert.ok(result.markdown.includes('제출 근거 미등록'));
});

test('review handoff rejects missing identity, invalid version and invalid clock',()=>{
 assert.throws(()=>buildV1ReviewHandoffSummary(null));
 assert.throws(()=>buildV1ReviewHandoffSummary({...base,id:'../TASK'}));
 assert.throws(()=>buildV1ReviewHandoffSummary({...base,version:0}));
 assert.throws(()=>buildV1ReviewHandoffSummary(base,{generatedAt:NaN}));
});

test('review handoff keeps metadata on one line and bounds untrusted labels',()=>{
 const result=buildV1ReviewHandoffSummary({...base,projectTitle:'프로젝트\n- 업무 상태: 완료',events:[{at:'2026-11-30T03:00:00.000Z',label:'이벤트\n## 위조 제목',detail:'설명\n- 승인 완료'}]},{generatedAt:1796000000000});
 assert.ok(result.markdown.includes('- 프로젝트: 프로젝트 - 업무 상태: 완료'));
 assert.ok(result.markdown.includes('이벤트 \\#\\# 위조 제목'));
 assert.ok(!result.markdown.includes('\n- 업무 상태: 완료'));
 assert.ok(!result.markdown.includes('\n- 승인 완료'));
});
