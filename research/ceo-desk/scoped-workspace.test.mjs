import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {DevelopmentDesk} from './development-desk.mjs';
import {exportScopedWorkspace} from './scoped-workspace.mjs';
test('workspace exports only explicitly scoped committed content; dirty files and secrets excluded; review receipt bound',()=>{
 const root=mkdtempSync(join(tmpdir(),'career-workspace-')),repo=join(root,'repo');mkdirSync(repo);const db=new DatabaseSync(':memory:');
 const git=(...a)=>execFileSync('git',['-C',repo,...a],{stdio:['ignore','pipe','pipe']}).toString().trim();
 try{
 git('init','-q');git('config','user.email','fixture@example.invalid');git('config','user.name','Fixture');
 writeFileSync(join(repo,'a.txt'),'base');git('add','a.txt');git('commit','-qm','base');const baseCommit=git('rev-parse','HEAD');
 writeFileSync(join(repo,'a.txt'),'uncommitted');writeFileSync(join(repo,'.env'),'fixture');
 const d=new DevelopmentDesk(db),{id}=d.plan({title:'Fix',problem:'Issue',baseCommit,scope:['a.txt'],acceptance:['Expected result']});
 const h=d.handoff(id),w=exportScopedWorkspace({repo,root:join(root,'work'),packet:h});
 assert.equal(readFileSync(join(w.workspace,'source','a.txt'),'utf8'),'base');assert.equal(existsSync(join(w.workspace,'source','.env')),false);
 assert.equal(w.osSandbox,false);assert.equal(w.executionAuthorized,false);assert.equal(readFileSync(join(repo,'a.txt'),'utf8'),'uncommitted');
 git('add','a.txt');git('commit','-qm','candidate');const candidateCommit=git('rev-parse','HEAD');
 d.receive(id,{id,attempt:1,baseCommit,changedPaths:['a.txt'],summary:'candidate',claims:[{kind:'unknown',claim:'Tests not run'}]});
 const result=d.verifyDiff(id,{repo,candidateCommit});assert.equal(result.actualDiffVerified,true);assert.equal(result.productionAuthorized,false);assert.equal(d.inspect(id).diffs.length,1);
 assert.deepEqual(d.verifyDiff(id,{repo,candidateCommit}),result);assert.equal(d.inspect(id).diffs.length,1);
 }finally{db.close();rmSync(root,{recursive:true,force:true});}
});
