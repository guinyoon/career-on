import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DevelopmentDesk} from './development-desk.mjs';
import {improvementPackets} from './self-improvement.mjs';
test('durable task survives process reopen and keeps handoff unchanged',()=>{
 const dir=mkdtempSync(join(tmpdir(),'career-on-dev-'));let db;
 try{const path=join(dir,'desk.sqlite');db=new DatabaseSync(path);let d=new DevelopmentDesk(db);
 const id=d.plan({title:'Source fix',problem:'Broken discovery',baseCommit:'b'.repeat(40),scope:['src/official-opportunity-discovery.mjs'],acceptance:['Evidence required']}).id;
 const packet=d.handoff(id);db.close();db=new DatabaseSync(path);d=new DevelopmentDesk(db);
 assert.deepEqual(d.handoff(id),packet);assert.equal(d.inspect(id).events.length,2);
 }finally{try{db?.close()}catch{}rmSync(dir,{recursive:true,force:true});}
});
test('different source revisions yield different review packets',()=>{
 const get=d=>improvementPackets({sourceIds:['source'],latest:()=>({changeDetection:'content_changed',contentDigest:d})})[0];
 assert.notEqual(get('a').id,get('b').id);assert.equal(get('a').id,get('a').id);
});
