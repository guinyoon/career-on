import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseGptResultImport,importGptResults} from '../web/gpt-result-import.mjs';
const id='GHT-11111111-1111-4111-8111-111111111111',id2='GHT-22222222-2222-4222-8222-222222222222',promptDigest='a'.repeat(64),hash=async s=>createHash('sha256').update(s).digest('hex');
const item={handoffId:id,promptDigest,responseText:' Result '};
const file=results=>JSON.stringify({version:1,results});
test('bounded GPT result import rejects duplicate IDs, arbitrary fields and oversized output',()=>{
 assert.equal(parseGptResultImport(file([item]))[0].responseText,'Result');
 for(const rows of [[item,item],[{...item,provider:'verified'}],[{...item,promptDigest:'wrong'}],[{...item,responseText:'x'.repeat(40001)}],[]])assert.throws(()=>parseGptResultImport(file(rows)));
});
test('import binds to prompt digest, skips duplicate results and never submits stale or mismatched handoffs',async()=>{
 let posts=0,status='prepared',savedDigest;
 const api=async (path,method,input)=>{if(path.includes(id2))return {status:'prepared',promptDigest:'b'.repeat(64)};if(method==='POST'){posts++;savedDigest=await hash(input.responseText);status='submitted_for_review';assert.equal(input.requestKey,'import-'+savedDigest);return {status};}return {status,promptDigest,responseDigest:savedDigest};};
 const rows=parseGptResultImport(file([item,{...item,handoffId:id2}]));
 assert.deepEqual((await importGptResults(rows,{api,hash})).map(x=>x.status),['registered','not_registered']);
 assert.equal(posts,1);
 assert.equal((await importGptResults(rows,{api,hash}))[0].status,'already_registered');assert.equal(posts,1);
 assert.equal((await importGptResults(rows,{api,hash,isCurrent:()=>false})).length,0);
});
