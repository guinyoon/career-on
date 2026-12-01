import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {initializeTrendMonitor,runTrendMonitor} from '../src/v1-trend-monitor.mjs';
import {initializeOpportunityRadar,runOpportunityRadar} from '../src/v1-opportunity-radar.mjs';

const xml=`<?xml version="1.0"?>
<rss version="2.0" xmlns:ht="https://trends.google.com/trending/rss"><channel>
<item><title>생성형 AI 개발 도구</title><ht:approx_traffic>500+</ht:approx_traffic></item>
<item><title>맨유 대 브렌트퍼드</title><ht:approx_traffic>10000+</ht:approx_traffic></item>
</channel></rss>`;
function setup(){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-opportunity-'));
 writeFileSync(join(root,'GUINYOON-V1-STAGING'),'guinyoon-v1-staging-v1',{flag:'wx'});
 initializeTrendMonitor(root);initializeOpportunityRadar(root);
 return root;
}
const response=body=>new Response(body,{status:200,headers:{'content-type':'application/rss+xml'}});
test('opportunity radar creates research candidates only for relevant signals and never creates projects or grants',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 const now=Date.parse('2026-11-29T09:00:00+09:00');
 await runTrendMonitor(root,{clock:()=>now,fetcher:async()=>response(xml)});
 const first=runOpportunityRadar(root,{clock:()=>now});
 assert.equal(first.status,'candidates_created');
 assert.equal(first.eligible,1);assert.equal(first.ignoredLowRelevance,1);assert.equal(first.created,1);
 assert.equal(first.projectCreated,false);assert.equal(first.taskCreated,false);assert.equal(first.taskGrantCreated,false);
 assert.equal(first.customerContactAuthorized,false);assert.equal(first.marketValidated,false);
 const candidate=JSON.parse(readFileSync(join(root,'opportunities','2026-11-29-06-12',first.candidates[0].id+'.json'),'utf8'));
 assert.equal(candidate.status,'RESEARCH_CANDIDATE');assert.equal(candidate.decision,'HOLD');
 assert.match(candidate.researchQuestion,/검증/);
 assert.equal(candidate.authority.modelCalled,false);assert.equal(candidate.authority.externalAuthorized,false);
 assert.equal(candidate.authority.additionalSpendAuthorizedKrw,0);
 const replay=runOpportunityRadar(root,{clock:()=>now+60000});
 assert.equal(replay.replayed,true);assert.equal(replay.created,1);
});

test('opportunity radar rejects trend reports with changed authority or market claims',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 const now=Date.parse('2026-11-29T09:00:00+09:00');
 await runTrendMonitor(root,{clock:()=>now,fetcher:async()=>response(xml)});
 const reportPath=join(root,'trend-monitor','2026-11-29-06-12','report.json');
 const report=JSON.parse(readFileSync(reportPath,'utf8'));report.marketDemandValidated=true;
 writeFileSync(reportPath,JSON.stringify(report));
 assert.throws(()=>runOpportunityRadar(root,{clock:()=>now}));
});
