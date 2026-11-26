import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {preflightRepositories,normalizeRepositoryPlan,STAGING_MARKER} from '../src/repository-preflight.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'repo-preflight-')),repo=join(root,'frontend');mkdirSync(repo);
 t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 writeFileSync(join(root,STAGING_MARKER),'guinyoon-dev-staging-v1');
 const git=(...args)=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('init','-b','main');writeFileSync(join(repo,'README.md'),'Synthetic fixture\n');git('add','README.md');
 git('-c','user.name=Fixture','-c','user.email=fixture@local.invalid','-c','commit.gpgsign=false','commit','-m','fixture');
 git('remote','add','origin','https://github.com/example/synthetic.git');
 const plan={repositories:[{directory:'frontend',url:'https://github.com/example/synthetic',baseCommit:git('rev-parse','HEAD')}]};return {root,repo,git,plan};
}
test('real local Git checkout matched without fetching, mutating or claiming ownership',t=>{
 const f=fixture(t),r=preflightRepositories(f.root,f.plan);
 assert.equal(r.pass,true,JSON.stringify(r));assert.equal(r.repositories[0].originMatches,true);assert.equal(r.repositories[0].clean,true);
 assert.equal(r.repositories[0].observedHead,f.plan.repositories[0].baseCommit);assert.equal(r.remoteContacted,false);assert.equal(r.ownershipVerified,false);assert.equal(r.testCommandsExecuted,false);
 const child=spawnSync(process.execPath,['scripts/repository-preflight.mjs',f.root],{input:JSON.stringify(f.plan),encoding:'utf8'});assert.equal(child.status,0,child.stderr);assert.equal(JSON.parse(child.stdout).pass,true);
 assert.equal(f.git('status','--porcelain'),'');
});
test('actual dirty, mismatched base, hidden index and unexpected origin blocked',t=>{
 const f=fixture(t),r=f.plan.repositories[0];
 assert.ok(preflightRepositories(f.root,{repositories:[{...r,baseCommit:'0'.repeat(40)}]}).repositories[0].errors.includes('baseline_mismatch'));
 writeFileSync(join(f.repo,'README.md'),'Changed');assert.ok(preflightRepositories(f.root,f.plan).repositories[0].errors.includes('dirty_worktree'));
 f.git('update-index','--assume-unchanged','README.md');assert.ok(preflightRepositories(f.root,f.plan).repositories[0].errors.includes('hidden_index_state'));
 f.git('remote','set-url','origin','https://github.com/example/wrong');assert.ok(preflightRepositories(f.root,f.plan).repositories[0].errors.includes('origin_mismatch'));
});
test('staging marker and strict repository policy; unsafe local configuration blocked',t=>{
 const f=fixture(t),r=f.plan.repositories[0];for(const directory of ['..','../other','C:\\Users','CON'])assert.throws(()=>normalizeRepositoryPlan({repositories:[{...r,directory}]}));
 assert.throws(()=>normalizeRepositoryPlan({repositories:[{...r,url:'https://github.com/sunwoo162/chwippo.git'}]}));
 f.git('config','core.fsmonitor','unknown-command');assert.ok(preflightRepositories(f.root,f.plan).repositories[0].errors.includes('unsupported_local_git_configuration'));
 rmSync(join(f.root,STAGING_MARKER));assert.throws(()=>preflightRepositories(f.root,f.plan),/marker/);
});
