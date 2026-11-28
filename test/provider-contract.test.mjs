import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { Providers } from '../src/providers.mjs';
import { ProviderReadiness } from '../src/provider-readiness.mjs';
import { planPilot,parsePilotOutput,CLI_CONTRACTS } from '../src/provider-contract.mjs';
const binding={runId:'RUN-synthetic',generation:1};
const output={draft:'GUINYOON_PILOT_OK',uncertainties:[]};
const jsonl=(events)=>events.map(e=>JSON.stringify(e)).join('\n');
const codex=(value=output)=>jsonl([{type:'thread.started'},{type:'turn.started'},{type:'item.completed',item:{type:'agent_message',text:JSON.stringify(value)}},{type:'turn.completed'}]);
const claude=(value=output)=>JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:1,structured_output:value});
test('provider-specific dry-run plans bind generation and disable effects',()=>{
 const a=planPilot('codex',binding),b=planPilot('claude',binding);
 assert.equal(a.digest,planPilot('codex',binding).digest);
 assert.notEqual(a.digest,planPilot('codex',{...binding,generation:2}).digest);
 assert.equal(a.externalAuthorized,false);assert.equal(b.paidBudget,0);
 assert.ok(a.args.includes('read-only'));assert.ok(a.args.includes('--ephemeral'));assert.ok(a.args.includes('--ignore-user-config'));
 assert.equal(b.args[b.args.indexOf('--tools')+1],'');assert.ok(b.args.includes('--strict-mcp-config'));assert.ok(b.args.includes('--safe-mode'));assert.ok(b.args.includes('--restricted'));assert.ok(b.args.includes('--disable-slash-commands'));assert.ok(b.args.includes('--no-session-persistence'));assert.ok(b.args.includes('--effort'));assert.ok(!b.args.includes('--bare'));assert.ok(!b.args.includes('--json-schema'));assert.ok(!b.args.includes('--mcp-config'));
 assert.ok(!a.args.some(x=>x.includes('dangerously')));assert.ok(!b.args.some(x=>x.includes('dangerously')));
 assert.throws(()=>planPilot('opencode',binding),/unverified/);
 assert.throws(()=>planPilot('orca',binding),/unverified/);
 assert.throws(()=>planPilot('codex',{runId:'../bad',generation:1}),/binding/);
});
test('structured result contracts accept only exact fixed synthetic output',()=>{
 for(const [provider,stdout] of [['codex',codex()],['claude',claude()]]){
  const r=parsePilotOutput(provider,stdout);assert.equal(r.kind,'provider_contract_fixture');assert.equal(r.draft,output.draft);assert.equal(r.externalAuthorized,false);
 }
 assert.throws(()=>parsePilotOutput('codex',codex({...output,extra:true})),/structured/);
 assert.throws(()=>parsePilotOutput('claude',claude({...output,uncertainties:['unknown']})),/expectation/);
 assert.throws(()=>parsePilotOutput('codex',jsonl([{type:'turn.started'},{type:'item.completed',item:{type:'command_execution'}}])),/unexpected/);
 assert.throws(()=>parsePilotOutput('codex',jsonl([{type:'thread.started'}])),/incomplete/);
 assert.throws(()=>parsePilotOutput('claude',JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:2,structured_output:output})),/multi-turn/);
 assert.throws(()=>parsePilotOutput('codex','x'.repeat(131073)),/limit/);
 assert.throws(()=>parsePilotOutput('opencode','{}'),/unverified/);
});
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-readiness-')),store=new Store(join(root,'enterprise'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 let now=Date.now();const clock=()=>now;
 const principal=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 return {store,r:new ProviderReadiness(store,{clock}),advance:n=>now+=n,owner:principal('owner',['work:read']),assessor:principal('assessor',['provider:assess','provider:review']),reviewer:principal('reviewer',['provider:review']),other:principal('other',['provider:review','work:read'],'B'),worker:principal('worker',['runtime:worker'])};
}
const checks=Object.fromEntries(['accountAuthority','includedUsage','billingDisabled','isolatedCredentials','networkIsolation','toolRestrictions','versionVerified'].map(k=>[k,'PASS']));
const evidence={version:CLI_CONTRACTS.codex.version,checks,evidence:'Synthetic evidence only; no account details'};
test('readiness requires distinct reviewer, complete evidence, current version and workspace isolation',t=>{
 const f=fixture(t);
 assert.equal(f.r.list(f.owner)[0].assessment,'missing');
 assert.throws(()=>f.r.record(f.owner,'codex',evidence),{status:403});
 assert.throws(()=>f.r.record(f.assessor,'codex',{...evidence,version:'0.0.0'}),{status:409});
 assert.throws(()=>f.r.record(f.assessor,'orca',evidence),{status:400});
 assert.equal(f.r.record(f.assessor,'codex',evidence).liveEnabled,false);
 assert.throws(()=>f.r.record(f.assessor,'codex',evidence),{status:409});
 assert.throws(()=>f.r.review(f.assessor,'codex',{reason:'self'}),{status:403});
 assert.throws(()=>f.r.review(f.other,'codex',{reason:'cross-tenant'}),{status:404});
 assert.equal(f.r.review(f.reviewer,'codex',{reason:'Synthetic independent review'}).liveEnabled,false);
 assert.equal(f.r.list(f.owner)[0].assessment,'reviewed');assert.equal(f.r.list(f.other)[0].assessment,'missing');
 assert.equal(new Providers(f.store).list(f.owner).liveEnabled,false);
 assert.throws(()=>new Providers(f.store).reserve(f.worker,'RUN-x',{provider:'codex',generation:1}),{status:403});
 f.store.revoke(f.reviewer.id);assert.equal(f.r.list(f.owner)[0].assessment,'reviewer_revoked');
 f.advance(3600001);assert.equal(f.r.list(f.owner)[0].assessment,'expired');
});
test('unverified evidence cannot pass and revocation allows a new assessment without deleting audit',t=>{
 const f=fixture(t);
 f.r.record(f.assessor,'codex',{...evidence,checks:{...checks,includedUsage:'UNVERIFIED'}});
 assert.throws(()=>f.r.review(f.reviewer,'codex',{reason:'not enough evidence'}),{status:409});
 f.r.revoke(f.reviewer,'codex');assert.equal(f.r.list(f.owner)[0].assessment,'expired');
 f.r.record(f.assessor,'codex',evidence);
 assert.equal(f.r.list(f.owner)[0].assessment,'pending_review');
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM provider_readiness_audit').get().n,3);
});
