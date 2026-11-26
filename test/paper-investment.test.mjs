import test from 'node:test';
import assert from 'node:assert/strict';
import {simulatePaperInvestment,normalizePaperInput,PAPER_MANDATE} from '../src/paper-investment.mjs';
import {executeLocalTool} from '../src/tool-catalog.mjs';
const costs={buyFeeBps:10,sellFeeBps:10,sellTaxBps:20,dividendWithholdingBps:1500,gainTaxBps:1000,gainAllowanceKrw:0};
const input=()=>({startDay:'2024-02-29',policyRef:'SYNTHETIC-POLICY',costs,events:[
 {id:'b',day:'2024-03-01',symbol:'DEMO',kind:'buy',quantity:100,priceKrw:10000,sourceRef:'SYNTHETIC-B'},
 {id:'d',day:'2024-06-01',symbol:'DEMO',kind:'dividend',perShareKrw:100,sourceRef:'SYNTHETIC-D'},
 {id:'s',day:'2024-12-01',symbol:'DEMO',kind:'sell',quantity:40,priceKrw:12000,sourceRef:'SYNTHETIC-S'}
],endQuotes:[{symbol:'DEMO',day:'2025-02-28',priceKrw:11000,sourceRef:'SYNTHETIC-Q'}]});
test('one-year virtual ledger reconciles FIFO, fees, sale tax, dividend and hypothetical gain tax',()=>{
 const r=simulatePaperInvestment(input());assert.equal(PAPER_MANDATE.department,'I');assert.equal(r.initialVirtualCapitalKrw,10000000);
 assert.equal(r.endDay,'2025-02-28');assert.equal(r.realizedKrw,78160);assert.equal(r.unrealizedKrw,59400);
 assert.equal(r.cashFlow.estimatedGainTaxKrw,7816);assert.equal(r.cashKrw,9478244);assert.equal(r.netAssetsKrw,10138244);
 assert.equal(r.netProfitKrw,r.realizedKrw+r.unrealizedKrw+r.cashFlow.grossDividendsKrw-r.cashFlow.dividendWithholdingKrw-r.cashFlow.estimatedGainTaxKrw);
 assert.equal(r.actualRevenueKrw,null);assert.equal(r.realTradingAuthorized,false);assert.equal(r.statutoryTaxVerified,false);
 assert.deepEqual(executeLocalTool('paper-investment','1',input()).result,r);
});
test('no leverage, shorting, duplicate events, out-of-period execution or unpriced holdings',()=>{
 for(const mutate of [v=>v.events[0].quantity=2000,v=>v.events[2].quantity=101,v=>v.events[2].id='b',v=>v.events[2].day='2025-03-01',v=>v.endQuotes=[],v=>v.endQuotes[0].day='2025-02-27',v=>v.costs={...costs,extra:1},v=>v.events.reverse()]){
  const v=input();mutate(v);assert.throws(()=>simulatePaperInvestment(v));
 }
 const v=input();v.events=[];v.endQuotes=[];assert.equal(simulatePaperInvestment(v).netAssetsKrw,10000000);assert.throws(()=>normalizePaperInput({...v,startDay:'2024-02-30'}));
});
