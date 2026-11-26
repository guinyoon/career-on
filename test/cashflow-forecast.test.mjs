import test from 'node:test';
import assert from 'node:assert/strict';
import {executeLocalTool} from '../src/tool-catalog.mjs';
import {forecastCashflow} from '../src/cashflow-forecast.mjs';
const input={initialCashKrw:1000000,reserveKrw:200000,revenueReductionBps:2000,costIncreaseBps:1000,months:[{month:1,receiptsKrw:500000,operatingPaymentsKrw:600000,oneTimePaymentsKrw:0},{month:2,receiptsKrw:300000,operatingPaymentsKrw:700000,oneTimePaymentsKrw:100000},{month:3,receiptsKrw:900000,operatingPaymentsKrw:300000,oneTimePaymentsKrw:0}]};
test('monthly base and downside scenarios expose interim reserve shortfall despite later recovery',()=>{
 const r=executeLocalTool('cashflow-forecast','1',input),x=r.result;
 assert.equal(x.base.endingCashKrw,1000000);assert.equal(x.base.minimumCashKrw,400000);assert.equal(x.base.firstShortfallMonth,null);
 assert.equal(x.stress.endingCashKrw,490000);assert.equal(x.stress.minimumCashKrw,100000);assert.equal(x.stress.firstShortfallMonth,2);assert.equal(x.stress.reserveGapKrw,100000);
 assert.equal(x.actualBalanceVerified,false);assert.equal(x.financingAuthorized,false);assert.equal(r.externalAuthorized,false);
});
test('initial reserve breach and negative balances recorded, never assumed funded',()=>{
 const v={...input,initialCashKrw:100000},x=forecastCashflow(v);
 assert.equal(x.base.firstShortfallMonth,0);assert.equal(x.base.firstNegativeMonth,2);assert.equal(x.base.minimumCashKrw,-500000);
 for(const bad of [{...input,initialCashKrw:-1},{...input,revenueReductionBps:10001},{...input,months:[]},{...input,months:[{...input.months[0],month:2}]}])assert.throws(()=>forecastCashflow(bad));
});
