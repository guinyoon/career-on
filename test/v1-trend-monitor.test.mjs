import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {initializeTrendMonitor,parseTrendRss,runTrendMonitor} from '../src/v1-trend-monitor.mjs';

const xml=`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:ht="https://trends.google.com/trending/rss"><channel>
<item><title><![CDATA[생성형 AI 개발 도구]]></title><pubDate>Sun, 29 Nov 2026 00:00:00 +0900</pubDate><ht:approx_traffic>500+</ht:approx_traffic></item>
<item><title>공공데이터 활용</title><pubDate>Sun, 29 Nov 2026 00:00:00 +0900</pubDate><ht:approx_traffic>200+</ht:approx_traffic></item>
<item><title>생성형 AI 개발 도구</title><ht:approx_traffic>500+</ht:approx_traffic></item>
</channel></rss>`;
function rootFixture(){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-trend-'));
 writeFileSync(join(root,'GUINYOON-V1-STAGING'),'guinyoon-v1-staging-v1',{flag:'wx'});
 initializeTrendMonitor(root);
 return root;
}
function response(body,status=200,type='application/rss+xml'){
 return new Response(body,{status,headers:{'content-type':type}});
}

test('RSS parser extracts bounded titles and traffic buckets without trusting source claims',()=>{
 const items=parseTrendRss(xml);
 assert.equal(items.length,2);
 assert.equal(items[0].title,'생성형 AI 개발 도구');
 assert.equal(items[0].approxTraffic,'500+');
 assert.ok(items[0].tags.includes('ai'));
 assert.equal(items[0].companyRelevance,'MEDIUM');
 assert.ok(items[0].departmentHints.includes('technology'));
 assert.ok(items[1].tags.includes('public-data'));
 const sports=parseTrendRss(xml.replace('생성형 AI 개발 도구','맨유 대 브렌트퍼드'))[0];
 assert.ok(sports.tags.includes('sports'));
 assert.equal(sports.companyRelevance,'LOW');
 assert.equal(sports.relevanceScore,0);
 assert.equal(items[0].reviewRequired,true);
 assert.throws(()=>parseTrendRss(xml.replace('<rss','<!DOCTYPE rss [<!ENTITY x SYSTEM "file:///C:/secret">]><rss')));
 assert.throws(()=>parseTrendRss('<rss><channel>'+('<item><title>x</title></item>'.repeat(21))+'</channel></rss>'));
});

test('trend monitor is idempotent per KST six-hour bucket and records recurrence without demand claims',async t=>{
 const root=rootFixture();t.after(()=>rmSync(root,{recursive:true,force:true}));
 let calls=0;
 const fetcher=async(url,options)=>{
  calls++;assert.equal(url,'https://trends.google.com/trending/rss?geo=KR');
  assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
  assert.equal(Object.hasOwn(options.headers,'cookie'),false);
  return response(xml);
 };
 const first=await runTrendMonitor(root,{clock:()=>Date.parse('2026-11-29T09:00:00+09:00'),fetcher});
 assert.equal(first.bucket,'06-12');assert.equal(first.status,'candidates_for_review');
 assert.equal(first.items.length,2);assert.equal(first.items[0].priorSnapshotCount,0);
 assert.equal(first.sourceIndependenceConfirmed,false);assert.equal(first.marketDemandValidated,false);
 const replay=await runTrendMonitor(root,{clock:()=>Date.parse('2026-11-29T10:00:00+09:00'),fetcher});
 assert.equal(replay.replayed,true);assert.equal(calls,1);
 const second=await runTrendMonitor(root,{clock:()=>Date.parse('2026-11-29T15:00:00+09:00'),fetcher});
 assert.equal(second.bucket,'12-18');assert.equal(second.items[0].priorSnapshotCount,1);
 assert.equal(calls,2);
 const raw=readFileSync(join(root,'trend-monitor','2026-11-29-06-12','feed.xml'),'utf8');
 assert.equal(raw,xml);
});

test('failed and malformed feeds are recorded once and never automatically retried',async t=>{
 const root=rootFixture();t.after(()=>rmSync(root,{recursive:true,force:true}));
 let calls=0;
 const fetcher=async()=>{calls++;return response('unavailable',429,'text/plain');};
 const first=await runTrendMonitor(root,{clock:()=>Date.parse('2026-11-29T09:00:00+09:00'),fetcher});
 assert.equal(first.status,'collection_unavailable');
 const replay=await runTrendMonitor(root,{clock:()=>Date.parse('2026-11-29T10:00:00+09:00'),fetcher});
 assert.equal(replay.replayed,true);assert.equal(calls,1);
 const malformedRoot=rootFixture();t.after(()=>rmSync(malformedRoot,{recursive:true,force:true}));
 const malformed=await runTrendMonitor(malformedRoot,{clock:()=>Date.parse('2026-11-29T09:00:00+09:00'),fetcher:async()=>response('<!DOCTYPE rss><rss><channel/></rss>')});
 assert.equal(malformed.status,'invalid_feed_review_required');
 assert.equal(malformed.rawBytes>0,true);
});
