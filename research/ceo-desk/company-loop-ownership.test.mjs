import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CompanyLoop} from './company-loop.mjs';
test('second loop cannot interrupt or start against a live database owner',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'career-owner-'));const path=join(dir,'loop.sqlite');
 const a=new CompanyLoop({path,buildJobs:()=>[]});let b;
 try{a.start();b=new CompanyLoop({path,buildJobs:()=>[]});
 assert.throws(()=>b.start(),/owns this database/);
 assert.equal(a.db.prepare('SELECT state FROM cycle_run WHERE id=?').get(a.runId).state,'running');
 a.stop();assert.equal(b.start().state,'running');b.stop();
 }finally{await a.close();await b?.close();rmSync(dir,{recursive:true,force:true});}
});
