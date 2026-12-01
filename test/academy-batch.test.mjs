import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {Academy} from '../src/academy.mjs';
import {People} from '../src/people.mjs';

test('academy batch submission is atomic and cannot cross workspaces or duplicate candidates',t=>{
 const parent=mkdtempSync(join(tmpdir(),'academy-batch-'));
 const store=new Store(join(parent,'enterprise.sqlite'),{initialize:true});
 t.after(()=>{store.close();rmSync(parent,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const people=new People(store),academy=new Academy(store),workspace='batch-a',other='batch-b';
 const candidate=(suffix,w=workspace,slot='A-R001')=>{
  const manager=store.authenticate(store.provision({id:'manager-'+suffix,workspace:w,scopes:['people:manage']}));
  const token=store.provision({id:'worker-'+suffix,workspace:w,scopes:['runtime:worker']});
  const worker=store.authenticate(token);
  const employee=people.register(manager,{roleSlot:slot,principalId:worker.id});
  return {worker,employee};
 };
 const a=candidate('a'),b=candidate('b','batch-a','B-R001'),foreign=candidate('foreign',other);
 const prior=academy.submit(b.worker,{stage:1,body:'Existing pending attempt'});
 assert.equal(prior.stage,1);
 assert.throws(()=>academy.submitBatch([
  {principal:a.worker,input:{stage:1,body:'New candidate A submission'}},
  {principal:b.worker,input:{stage:1,body:'Candidate B duplicate pending stage'}}
 ]),/review pending/);
 const count=id=>store.db.prepare('SELECT count(*) AS n FROM academy_attempt WHERE workspace=? AND employee_id=?').get(workspace,id).n;
 assert.equal(count(a.employee.id),0,'first candidate write must roll back with the batch');
 assert.equal(count(b.employee.id),1,'pre-existing attempt must remain intact');
 assert.throws(()=>academy.submitBatch([
  {principal:a.worker,input:{stage:1,body:'Cross-workspace A'}},
  {principal:foreign.worker,input:{stage:1,body:'Cross-workspace B'}}
 ]),{status:403});
 assert.equal(count(a.employee.id),0);
 assert.throws(()=>academy.submitBatch([
  {principal:a.worker,input:{stage:1,body:'Duplicate candidate one'}},
  {principal:a.worker,input:{stage:1,body:'Duplicate candidate two'}}
 ]),{status:403});
 const committed=academy.submitBatch([{principal:a.worker,input:{stage:1,body:'Atomic success'}}]);
 assert.equal(committed.length,1);assert.equal(committed[0].stage,1);
 assert.equal(count(a.employee.id),1);
 assert.equal(committed[0].externalAuthorized,false);
 assert.equal(committed[0].executionAuthorized,false);
});
