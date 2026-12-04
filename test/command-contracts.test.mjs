import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {loadCatalog,validateCatalog,buildSurfaces,checkRoutes} from '../contracts/v1/commands/catalog.mjs';
import {registeredRoutes} from '../scripts/command-catalog-routes.mjs';
import {validateContract} from '../src/contract-validate.mjs';
import {createPreparationLedger} from '../src/api-v1/preparation.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';
import {createActivityLedger} from '../src/activity-ledger.mjs';
import {activityScrumDraftRoutes} from '../src/activity-scrum-draft.mjs';
import {Store} from '../src/store.mjs';
import {CompanyReadiness} from '../src/company-readiness.mjs';
const names=['prep.request','proposal.list','proposal.decide','team.scrum_draft','company.status','portfolio.build'];
const catalog=()=>loadCatalog(),entry=name=>catalog().commands.find(c=>c.name===name);
const fixture=name=>JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/'+name+'.json',import.meta.url)));
const values=()=>JSON.parse(readFileSync(new URL('../contracts/v1/commands/fixtures/io.json',import.meta.url)));
const valid=(command,direction,value)=>validateContract('command-io',{schemaVersion:1,command,direction,value});
const clock=()=>Date.parse('2026-12-04T03:00:00Z');
test('all six remaining commands have concrete I/O and authentication contracts',()=>{
 for(const name of names){const c=entry(name);assert.ok(!c.unresolved,name);assert.ok(c.transport?.service,name);assert.ok(c.transport.authentication,name);assert.ok(c.resultSchema.$ref,name);}
 assert.deepEqual(validateCatalog(catalog()),[]);
});
test('published command fixtures validate and incorrect result types cannot pass as key-only probes',()=>{
 for(const sample of values()){
  assert.equal(valid(sample.command,sample.direction,sample.value),true,sample.command+':'+sample.direction);
 }
 const response=structuredClone(values().find(x=>x.command==='prep.request'&&x.direction==='result').value);
 response.proposalIds=[123];assert.equal(valid('prep.request','result',response),false);
 response.proposalIds=[];response.state='approved';assert.equal(valid('prep.request','result',response),false);
 assert.equal(valid('unknown.command','input',{}),false);
});
test('actual preparation and decision results satisfy pinned contracts across replays',t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const opportunities=new OpportunityRevisionStore(db,'synthetic',{clock});opportunities.ingest({...fixture('opportunity/revision-1'),category:'sw_contest'});
 const ledger=createPreparationLedger(db,{workspace:'synthetic',clock});
 const request=fixture('prep-request/draft-proposal');
 const first=ledger.accept(request),replay=ledger.accept(request);
 assert.equal(valid('prep.request','result',first.body),true);assert.deepEqual(first.body,replay.body);
 assert.equal(valid('proposal.list','result',ledger.get(request.requestId,request.userRef)),true);
 assert.throws(()=>ledger.get(request.requestId,'usr_other01'));
 const p=ledger.proposal(first.body.proposalIds[0],request.userRef,null);
 assert.equal(valid('proposal.get','result',p),true);
 assert.equal(valid('proposal.get','input',{proposalId:p.proposalId,userRef:request.userRef,version:p.version}),true);
 const decision={schemaVersion:1,proposalId:p.proposalId,version:p.version,scope:'development',digest:p.digest,decision:'approve',userRef:request.userRef,idempotencyKey:'DEC-catalog-test'};
 const approved=ledger.decide(decision);assert.equal(valid('proposal.decide','result',approved.body),true);
 assert.ok(approved.body.pendingWorkIntentId);assert.deepEqual(ledger.decide(decision).body,approved.body);
 assert.equal(valid('proposal.decide','result',{schemaVersion:1,decisionId:approved.body.decisionId,createdTaskIds:['TSK-fixture']}),true);
 assert.equal(valid('proposal.decide','result',{...approved.body,createdTaskIds:['TSK-fixture']}),false,'pending and delivered cannot coexist');
});
test('scrum contract describes the actual read route, current KST date and private actor grant',t=>{
 const c=entry('team.scrum_draft');assert.equal(c.effect,'read');assert.equal(c.confirmation,'none');assert.deepEqual(c.scopes,['activity:read']);
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());createActivityLedger(db,{clock});
 const grants=new Map([[JSON.stringify(['jebris','PRJ-fixture']),'A']]);
 const [route]=activityScrumDraftRoutes({source:{ledger:{db}},projectGrants:grants,
  actorGrants:JSON.stringify([{principalId:'jebris',projectId:'PRJ-fixture',workspace:'A',actorRef:'opaque:fixture'}]),
  authorizeProject:()=> 'A',requireTask:()=>{throw Error('no activity in fixture');},clock});
 const call=(actor='opaque:fixture',date='2026-12-04')=>route.handler({principal:{id:'jebris'},params:['PRJ-fixture'],query:new URLSearchParams({actorRef:actor,date})}).body;
 assert.equal(valid('team.scrum_draft','result',call()),true);
 assert.throws(()=>call('opaque:other'));assert.throws(()=>call('opaque:fixture','2026-12-03'));
 assert.equal(valid('team.scrum_draft','input',{projectId:'PRJ-fixture',actorRef:'opaque:fixture',date:'2026-02-30'}),false);
});
test('company status keeps enterprise work:read and does not reuse v1 service authentication',t=>{
 const c=entry('company.status');assert.equal(c.transport.path,'/api/company/readiness');assert.equal(c.transport.authentication,'enterprise-token');assert.deepEqual(c.scopes,['work:read']);
 const root=mkdtempSync(join(tmpdir(),'command-company-'));const store=new Store(join(root,'enterprise'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true,maxRetries:5});});
 const principal=store.authenticate(store.provision({workspace:'A',id:'catalog-reader',scopes:['work:read']}));
 const readiness=new CompanyReadiness(store,{clock});assert.equal(valid('company.status','result',readiness.report(principal)),true);
 const denied=store.authenticate(store.provision({workspace:'B',id:'catalog-denied',scopes:['runtime:worker']}));assert.throws(()=>readiness.report(denied));
});
test('transport credential domains cannot be interchanged or a planned Studio command exposed',()=>{
 for(const name of ['company.status','portfolio.build','prep.request']){
  const changed=catalog();changed.commands.find(c=>c.name===name).transport.authentication='v1-service-token';
  if(name==='prep.request')changed.commands.find(c=>c.name===name).transport.authentication='enterprise-token';
  assert.ok(validateCatalog(changed).some(e=>e.includes('authentication')),name);
 }
 const c=catalog(),planned=c.commands.find(c=>c.name==='portfolio.build');assert.equal(planned.availability,'planned');
 planned.bindings.mcp={name:'portfolio_build',available:true};assert.ok(validateCatalog(c).some(x=>x.includes('availability')));
});
test('planned private portfolio draft contract rejects publication, raw experience and implicit owner claims',()=>{
 const sample=values().find(x=>x.command==='portfolio.build'&&x.direction==='input').value;
 assert.equal(valid('portfolio.build','input',sample),true);
 for(const extra of [{publish:true},{ownerRef:'usr_other01'},{experienceText:'private input'},{apiToken:'synthetic'}])assert.equal(valid('portfolio.build','input',{...sample,...extra}),false);
 const c=entry('portfolio.build');assert.deepEqual(c.scopes,['draft:write']);assert.equal(c.confirmation,'required');
});
test('generated registry includes future contracts with no ready adapter and registered routes still match',()=>{
 const generated=buildSurfaces(catalog());assert.ok(generated.commands.some(c=>c.name==='portfolio.build'&&c.adapterReady===false));
 assert.deepEqual(checkRoutes(catalog(),registeredRoutes()),[]);
});
test('verify checks reject drift between catalog references, I/O schemas and fixture values',async()=>{
 const {checkCommandContracts}=await import('../scripts/command-contract-validation.mjs');
 assert.deepEqual(checkCommandContracts(catalog()),[]);
 const c=catalog();c.commands.find(x=>x.name==='prep.request').resultSchema.$ref='../command-io.schema.json#/$defs/decisionResult';
 assert.ok(checkCommandContracts(c).some(x=>x.includes('reference')));
 const samples=values();samples.find(x=>x.command==='proposal.decide'&&x.direction==='result').value.createdTaskIds=[42];
 assert.ok(checkCommandContracts(catalog(),samples).some(x=>x.includes('fixture')));
});
test('aliases cannot shadow commands and planned transport metadata must be concrete',()=>{
 const c=catalog();c.commands.find(x=>x.name==='devlog.pr_summary').aliases=['system.health'];
 assert.ok(validateCatalog(c).some(x=>x.includes('alias')));
 const planned=catalog();planned.commands.find(x=>x.name==='portfolio.build').transport.method='RUN';
 assert.ok(validateCatalog(planned).some(x=>x.includes('transport')));
});
test('proposal list follow-up publishes the required owner reference without changing unavailable MCP input',()=>{
 const c=entry('proposal.get');assert.equal(c.availability,'implemented');
 assert.equal(valid('proposal.get','input',{proposalId:'PRP-'+'a'.repeat(40),userRef:'usr_example01',version:1}),true);
 assert.equal(valid('proposal.get','input',{proposalId:'PRP-fixture'}),false);
 const tool=buildSurfaces(catalog()).mcp.find(t=>t.name==='get_proposal');
 assert.equal(tool.available,false);assert.deepEqual(tool.inputSchema.required,['proposalId']);
 assert.equal(Object.hasOwn(tool.inputSchema.properties,'userRef'),false);
});
test('specified PS-I1 registry retains planned availability and owning feature dependencies',()=>{
 const c=buildSurfaces(catalog()).commands.find(c=>c.name==='portfolio.build');
 assert.equal(c.designStatus,'specified');assert.equal(c.availability,'planned');assert.equal(c.adapterReady,false);assert.deepEqual(c.implementationDependsOn,['PS-I1','PS-M1','PS-I5']);
});
test('owning proposal input rejects identifiers the actual route cannot match',()=>{
 for(const proposalId of ['PRP-fixture','PRP-1','PRP-'+'A'.repeat(40)])assert.equal(valid('proposal.get','input',{proposalId,userRef:'usr_example01'}),false);
});
