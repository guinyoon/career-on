import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createActivityLedger} from '../src/activity-ledger.mjs';
const fixture=JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/activity/github-pr-ai-unknown.json',import.meta.url),'utf8'));
test('activity ledger retains records and rejects changed natural IDs',t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const ledger=createActivityLedger(db);
 const result=ledger.ingest({workspace:'A',projectId:'PRJ-1',items:fixture.items});
 assert.equal(result.accepted,2);
 assert.equal(ledger.ingest({workspace:'A',projectId:'PRJ-1',items:fixture.items}).duplicates,2);
 assert.deepEqual(ledger.ingest({workspace:'A',projectId:'PRJ-1',items:[{...fixture.items[0],aiAssisted:true}]}).rejected,[{index:0,code:'idempotency_conflict'}]);
 assert.equal(ledger.list({workspace:'A',projectId:'PRJ-1',limit:50}).items.length,2);
});
