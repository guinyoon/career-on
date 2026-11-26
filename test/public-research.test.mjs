import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWorldBank,sourceRequest,collectPublicSource} from '../src/public-research.mjs';
const now=Date.parse('2026-11-26T00:00:00Z');
const payload=()=>[{page:1,pages:9,sourceid:'2',lastupdated:'2026-10-01'},[{countryiso3code:'KOR',indicator:{id:'SP.POP.TOTL'},date:'2025',value:123},{countryiso3code:'KOR',indicator:{id:'SP.POP.TOTL'},date:'2026',value:null}]];
const parse=data=>parseWorldBank('kr-population',Buffer.from(JSON.stringify(data)),now);
test('public source response preserves missing observations, identity, unit, attribution and digest; no demand claim',()=>{
 const p=parse(payload());assert.deepEqual(p.series,[{year:2026,value:null},{year:2025,value:123}]);assert.equal(p.unit,'people');assert.equal(p.rawDigest.length,64);assert.equal(p.evidenceDraft.observedAt,now);assert.equal(p.verifiedClaim,false);assert.equal(p.rightsReviewed,false);assert.equal(p.marketValidated,false);
 assert.throws(()=>sourceRequest('https://example.com'));
 for(const patch of [{countryiso3code:'USA'},{indicator:{id:'WRONG'}},{date:'2027'},{value:-1},{value:1.3},{date:'2026'}]){const x=payload();Object.assign(x[1][0],patch);assert.throws(()=>parse(x));}
 const bad=payload();bad[0].lastupdated='2026-02-31';assert.throws(()=>parse(bad));assert.throws(()=>parse([{message:'error'}]));
});
test('collector only sends fixed public URL, no credentials; blocks redirect, malformed body, and oversized response',async()=>{
 const calls=[];const result=await collectPublicSource('kr-population',{clock:()=>now,fetcher:async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(payload()),{headers:{'Content-Type':'application/json'}});}});
 assert.equal(calls.length,1);assert.equal(calls[0].url,sourceRequest('kr-population'));assert.equal(calls[0].options.redirect,'error');assert.deepEqual(calls[0].options.headers,{Accept:'application/json'});assert.equal(result.series.length,2);
 for(const response of [()=>new Response('redirect',{status:302}),()=>new Response('html',{headers:{'Content-Type':'text/html'}}),()=>new Response('x'.repeat(131073),{headers:{'Content-Type':'application/json'}})])await assert.rejects(collectPublicSource('kr-population',{fetcher:async()=>response()}));
 await assert.rejects(collectPublicSource('unknown',{fetcher:async()=>{throw Error('should not call');}}),/unapproved/);
});
