import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {improvementPackets} from './self-improvement.mjs';
import {initImprovementQueue,recordImprovementPackets} from './improvement-queue.mjs';
test('repeated findings deduplicate and cannot authorize execution',()=>{
 const db=new DatabaseSync(':memory:');try{
 initImprovementQueue(db);
 const packets=improvementPackets({sourceIds:['a'],latest:()=>null});
 recordImprovementPackets(db,packets,1);recordImprovementPackets(db,packets,2);
 const rows=db.prepare('SELECT * FROM improvement_queue').all();
 assert.equal(rows.length,1);assert.equal(rows[0].first_seen,1);assert.equal(rows[0].last_seen,2);
 assert.throws(()=>recordImprovementPackets(db,[{...packets[0],executionAuthorized:true}],3));
 assert.throws(()=>recordImprovementPackets(db,[{...packets[0],problem:'tampered'}],3));
 }finally{db.close();}
});
