import test from 'node:test';
import assert from 'node:assert/strict';
import {executeLocalTool} from '../src/tool-catalog.mjs';
import {compareConversions} from '../src/conversion-analysis.mjs';
test('conversion comparison preserves denominators, uncertainty, and does not certify causal lift',()=>{
 const r=executeLocalTool('conversion-analysis','1',{baseline:{visitors:1000,conversions:100},candidate:{visitors:1000,conversions:150}});
 assert.ok(Math.abs(r.result.absoluteRateDifference-.05)<1e-12);assert.ok(Math.abs(r.result.relativeLift-.5)<1e-12);
 assert.equal(r.result.direction,'candidate_higher');assert.equal(r.result.causalEffectVerified,false);assert.equal(r.marketValidated,false);
 assert.ok(r.result.differenceInterval95[0]>0&&r.result.differenceInterval95[1]<.1);
});
test('zero conversions and tiny samples do not produce infinite lift or unwarranted certainty',()=>{
 const r=compareConversions({baseline:{visitors:2,conversions:0},candidate:{visitors:2,conversions:1}});
 assert.equal(r.relativeLift,null);assert.equal(r.baseline.interval95[0],0);assert.equal(r.direction,'inconclusive');
 assert.ok(r.differenceInterval95[0]<0&&r.differenceInterval95[1]>0);
 const same=compareConversions({baseline:{visitors:10,conversions:10},candidate:{visitors:10,conversions:10}});assert.equal(same.candidate.interval95[1],1);assert.equal(same.direction,'inconclusive');
 for(const x of [{visitors:0,conversions:0},{visitors:1,conversions:2},{visitors:3.5,conversions:1},{visitors:5,conversions:-1}])assert.throws(()=>compareConversions({baseline:x,candidate:{visitors:2,conversions:1}}));
});
