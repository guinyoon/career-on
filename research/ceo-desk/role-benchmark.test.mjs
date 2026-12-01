import test from 'node:test';
import assert from 'node:assert/strict';
import {CASES,gradeAnswer,summarize} from './role-benchmark.mjs';
test('role screen preserves exact model output and rejects extraneous text',()=>{
 assert.equal(gradeAnswer(CASES[0],'C [end of text]').passed,true);
 for(const answer of ['C because unknown','A','"C"','C\nB',''])assert.equal(gradeAnswer(CASES[0],answer).passed,false);
});
test('incomplete or incorrect benchmark never grants authority',()=>{
 const rows=CASES.map(c=>gradeAnswer(c,c.expected));
 assert.equal(summarize(rows).screening,'READY_FOR_FURTHER_REVIEW');
 assert.equal(summarize(rows).competenceVerified,false);
 assert.equal(summarize(rows.slice(0,5)).screening,'NOT_READY');
 assert.equal(summarize([...rows.slice(0,5),gradeAnswer(CASES[5],'A')]).screening,'NOT_READY');
 assert.throws(()=>summarize([rows[0],rows[0]]));
});
