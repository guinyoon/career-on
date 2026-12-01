import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../src/store.mjs';
import {readV1FounderReadiness} from '../src/v1-founder-readiness.mjs';
import {parseTrainingBatch,submitTrainingBatch} from '../web/training-batch.mjs';
test('founder readiness reports actual authorities and unlinked business, never grants execution',t=>{
 const root=mkdtempSync(join(tmpdir(),'readiness-')),s=new Store(join(root,'db'),{initialize:true});t.after(()=>{s.close();rmSync(root,{recursive:true,force:true});});
 s.provision({id:'other',workspace:'B',scopes:['people:assess','people:activate','work:approve']});
 s.provision({id:'assessor',workspace:'A',scopes:['people:assess']});
 s.db.prepare('INSERT INTO project(workspace,id,version,data,source_url,updated_at) VALUES(?,?,?,?,?,?)').run('A','P',1,JSON.stringify({kind:'business',status:'active'}),null,new Date().toISOString());
 const r=readV1FounderReadiness(s.db,'A');assert.equal(r.authority.assessors,1);assert.equal(r.authority.activators,0);assert.equal(r.business.unlinked,1);assert.equal(r.businessRuntimeEnabled,false);assert.equal(r.provider.liveEnabled,false);assert.equal(r.executionAuthorized,false);assert.ok(r.blockers.some(x=>x.key==='activator_missing'));assert.ok(r.blockers.some(x=>x.key==='business_evidence'));
 s.revoke('assessor');assert.equal(readV1FounderReadiness(s.db,'A').authority.assessors,0);
});
test('training batch only accepts current distinct request ids and preserves partial result without auto approval',async()=>{
 const id='a'.repeat(64),id2='b'.repeat(64),item={requestId:id,body:'A real response goes here'},other={requestId:id2,body:'Another response'};
 const requests=[{id},{id:id2}],file=results=>JSON.stringify({version:1,results});
 for(const rows of [[item,item],[{...item,requestId:'c'.repeat(64)}],[{...item,body:''}],[{...item,body:'x'.repeat(7601)}]])assert.throws(()=>parseTrainingBatch(file(rows),requests));
 const rows=parseTrainingBatch(file([item,other]),requests);let calls=0;
 const result=await submitTrainingBatch(rows,{api:async(p,b)=>{calls++;assert.equal(b.provider,'gpt');if(p.includes(id2))throw Error('stale');}});
 assert.deepEqual(result.map(x=>x.submitted),[true,false]);assert.equal(calls,2);
 assert.equal((await submitTrainingBatch(rows,{api:async()=>{throw Error('must not call')},isCurrent:()=>false})).length,0);
});
