import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {reviewCommit} from './git-review.mjs';
test('actual Git diff is checked against immutable parent and reported paths',()=>{
 const repo=mkdtempSync(join(tmpdir(),'career-git-'));
 const git=(...a)=>execFileSync('git',['-C',repo,...a],{stdio:['ignore','pipe','pipe']}).toString().trim();
 try{
 git('init','-q');git('config','user.email','fixture@example.invalid');git('config','user.name','Fixture');
 writeFileSync(join(repo,'a.txt'),'before');git('add','a.txt');git('commit','-qm','base');const baseCommit=git('rev-parse','HEAD');
 writeFileSync(join(repo,'a.txt'),'after');git('add','a.txt');git('commit','-qm','candidate');const candidateCommit=git('rev-parse','HEAD');
 const input={repo,baseCommit,candidateCommit,scope:['a.txt'],claimedPaths:['a.txt']};
 const r=reviewCommit(input);assert.equal(r.actualDiffVerified,true);assert.equal(r.productionAuthorized,false);assert.equal(r.testsVerified,false);
 assert.throws(()=>reviewCommit({...input,scope:['other.txt']}));assert.throws(()=>reviewCommit({...input,claimedPaths:[]}));
 writeFileSync(join(repo,'b.txt'),'new');git('add','b.txt');git('commit','-qm','extra');
 assert.throws(()=>reviewCommit({...input,candidateCommit:git('rev-parse','HEAD')}));
 }finally{rmSync(repo,{recursive:true,force:true});}
});
