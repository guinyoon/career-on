import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {buildPlanningKit,planningFeatures} from '../src/planning-components.mjs';
import {createPlanningSearch} from '../src/planning-search.mjs';
import {draftOpportunityProposals} from '../src/proposal-drafts.mjs';
import {createPreparationLedger} from '../src/api-v1/preparation.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';
import {bodyDigest} from '../src/api-v1/idempotency.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/'+name+'.json',import.meta.url)));
const at='2026-12-04T00:00:00Z',now=Date.parse(at),features=[{id:'forms',title:'입력 검증',capability:'forms'}];
const opportunity=()=>({...read('opportunity/revision-1'),category:'sw_contest'});
const request=()=>({...read('prep-request/draft-proposal'),features});
const repo=(repository,license='MIT',stars=20)=>({repository,license,stars,sourceUrl:'https://github.com/'+repository,
  checkedAt:at,lastPushedAt:'2026-12-01T00:00:00Z',private:false,archived:false,disabled:false,fork:false});
const search=items=>({status:'ready',byCapability:{forms:items}});
function officialRules(opportunity,overrides={}){
  return ['open_source','existing_code','attribution'].map(rule=>({rule,disposition:overrides[rule]??(rule==='attribution'?'required':'allowed'),
    verification:'verified',sourceUrl:opportunity.sourceRefs.find(ref=>ref.kind==='official').url,quote:rule+' 합성 공식 규정',evidenceRefs:['SRC-1']}));
}

test('capability-specific selection applies whitelist, GPL warning, recency, stars and stable ordering with attribution',()=>{
  const opportunityRecord=opportunity();opportunityRecord.submissionRules=officialRules(opportunityRecord);
  const kit=buildPlanningKit(opportunityRecord,{features,createdAt:at,search:search([
    repo('fixture/gpl','AGPL-3.0-only',999),repo('fixture/apache','Apache-2.0',50),repo('fixture/mit','MIT',20),
    {...repo('fixture/stale','MIT',1000),lastPushedAt:'2020-01-01T00:00:00Z'},repo('fixture/unknown','NOASSERTION',500)])});
  assert.equal(kit.components.length,1);assert.equal(kit.components[0].repository,'fixture/apache');
  assert.equal(kit.components[0].featureId,'forms');assert.equal(kit.components[0].license,'Apache-2.0');
  assert.ok(kit.components[0].attribution.includes('LICENSE'));assert.ok(kit.components[0].attribution.includes('fixture/apache'));
  assert.equal(kit.ruleReview.status,'allowed');assert.ok(kit.warnings.some(text=>text.includes('GPL 계열')));
  assert.ok(kit.warnings.some(text=>text.includes('라이선스는 허용 목록 미확인')));
});

test('verified official OSS/existing-code prohibition blocks selection; missing/unverified rules stay unknown',()=>{
  for(const rule of ['open_source','existing_code','attribution']){
    const record=opportunity();record.submissionRules=officialRules(record,{[rule]:'prohibited'});
    const kit=buildPlanningKit(record,{features,createdAt:at,search:search([repo('fixture/mit')])});
    assert.equal(kit.components.length,0);assert.equal(kit.ruleReview.status,'blocked');
    assert.ok(kit.ruleReview.notices.some(text=>text.includes('prohibited')));
  }
  const record=opportunity();
  assert.equal(buildPlanningKit(record,{features,createdAt:at,search:search([repo('fixture/mit')])}).ruleReview.status,'needs_review');
  record.submissionRules=officialRules(record,{open_source:'prohibited'}).map(rule=>({...rule,sourceUrl:'https://untrusted.invalid/rules'}));
  assert.equal(buildPlanningKit(record,{features,createdAt:at,search:search([])}).ruleReview.status,'needs_review');
});

test('persisted official prohibition reaches preparation and rule-only edits advance the revision',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const ledger=createPreparationLedger(db,{workspace:'fixture',clock:()=>now});
    const revisions=new OpportunityRevisionStore(db,'fixture',{clock:()=>now}),record=opportunity();
    record.submissionRules=officialRules(record,{open_source:'prohibited'});
    revisions.ingest(record);assert.equal(revisions.get(record.opportunityId).submissionRules[0].disposition,'prohibited');
    const req=request(),receipt=ledger.accept(req,search([repo('fixture/mit')]));
    assert.equal(ledger.proposal(receipt.body.proposalIds[0],req.userRef,null).planningKit.ruleReview.status,'blocked');
    const changed={...record,submissionRules:officialRules(record)};
    const update=revisions.ingest(changed);assert.equal(update.snapshot.revision,2);assert.equal(update.snapshot.revisionReason,'content_changed');
    assert.throws(()=>ledger.accept({...req,requestId:'another-planning-request'}),/revision/);
    const empty={...changed,submissionRules:officialRules(record).map(rule=>({...rule,evidenceRefs:[]}))};
    assert.throws(()=>revisions.ingest(empty),/submission evidence/);
  }finally{db.close();}
});

test('private, credential URLs, old proof, compound licenses and too-small/future metadata are not selected',()=>{
  const bad=[{...repo('fixture/private'),private:true},{...repo('fixture/token'),sourceUrl:'https://token@github.com/fixture/token'},
    repo('fixture/dual','MIT OR GPL-3.0-only',100),repo('fixture/tiny','MIT',9),
    {...repo('fixture/future'),lastPushedAt:'2027-01-01T00:00:00Z'},{...repo('fixture/old-proof'),checkedAt:'2026-01-01T00:00:00Z'}];
  const kit=buildPlanningKit(opportunity(),{features,createdAt:at,search:search(bad)});assert.equal(kit.components.length,0);
  assert.throws(()=>planningFeatures([{...features[0],id:'invalid ID'}]));
  assert.throws(()=>planningFeatures([features[0],features[0]]));
});

test('proposal digest freezes selected parts and curriculum; absent search is explicit with default features',()=>{
  const record=opportunity(),req=request();
  const drafts=draftOpportunityProposals(req,{get:()=>record},{createdAt:at,componentSearch:search([repo('fixture/mit')])});
  for(const proposal of drafts.proposals){const {digest,...body}=proposal;assert.equal(digest,bodyDigest(body));
    assert.equal(proposal.planningKit.curriculum[1].title,'입력 검증 구현');assert.equal(proposal.planningKit.components[0].repository,'fixture/mit');}
  const kit=buildPlanningKit(record,{createdAt:at});assert.equal(kit.features.length,3);assert.equal(kit.searchStatus,'disabled');
});

test('public search sends fixed technical query only, no credentials or project text, and obeys cache/rate state',async()=>{
  let calls=0,rate=false,time=now;
  const adapter=createPlanningSearch({clock:()=>time,fetchImpl:async(url,options)=>{
    calls++;assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
    assert.equal(new URL(url).origin,'https://api.github.com');assert.equal(new URL(url).pathname,'/search/repositories');
    assert.ok(!url.includes('LOCAL_PRIVATE_LABEL'));assert.ok(!('Authorization'in options.headers));
    if(rate)return new Response('{}',{status:429,headers:{'Retry-After':'120','x-ratelimit-reset':String((time+300_000)/1000)}});
    return new Response(JSON.stringify({incomplete_results:false,items:[{full_name:'fixture/mit',html_url:'https://github.com/fixture/mit',license:{spdx_id:'MIT'},
      stargazers_count:20,pushed_at:'2026-12-01T00:00:00Z',private:false,archived:false,disabled:false,fork:false,description:'not retained'}]}),{status:200,headers:{'Content-Type':'application/json'}});
  }});
  const input=[{...features[0],title:'LOCAL_PRIVATE_LABEL'}];let result=await adapter.search(input);assert.equal(result.status,'ready');
  assert.ok(!JSON.stringify(result).includes('not retained'));await adapter.search(input);assert.equal(calls,1);
  time+=16*60_000;rate=true;assert.equal((await adapter.search(input)).status,'waiting');
  assert.equal((await adapter.search(input)).status,'waiting');assert.equal(calls,2);
});

test('search preparation runs outside transaction; replay and changed opportunity cannot create a second plan',async()=>{
  const db=new DatabaseSync(':memory:');let calls=0;
  try{
    const ledger=createPreparationLedger(db,{workspace:'fixture',clock:()=>now,componentSearch:{async search(){assert.equal(db.isTransaction,false);calls++;return search([repo('fixture/mit')]);}}});
    new OpportunityRevisionStore(db,'fixture',{clock:()=>now}).ingest(opportunity());
    const req=request(),prepared=await ledger.prepare(req),first=ledger.accept(req,prepared);
    assert.equal(first.status,201);assert.equal(calls,1);
    assert.equal(await ledger.prepare(req),undefined);assert.equal(ledger.accept(req).status,200);assert.equal(calls,1);
    await assert.rejects(ledger.prepare({...req,features:[{...features[0],title:'different'}]}),/conflict/);assert.equal(calls,1);
  }finally{db.close();}
});

test('public search respects exact per-minute and per-hour ceilings without automatic retry',async()=>{
 let time=now,calls=0;
 const adapter=createPlanningSearch({clock:()=>time,fetchImpl:async()=>{calls++;return new Response('{}',{status:503});}});
 for(let minute=0;minute<6;minute++){
  time=now+minute*60_000;
  for(let n=0;n<10;n++)assert.equal((await adapter.search(features)).status,'unavailable');
  assert.equal((await adapter.search(features)).status,'waiting');assert.equal(calls,(minute+1)*10);
 }
 time=now+6*60_000;assert.equal((await adapter.search(features)).status,'waiting');assert.equal(calls,60);
 time=now+3600_000;assert.equal((await adapter.search(features)).status,'unavailable');assert.equal(calls,61);
});

test('a revision changed during read-only preparation cannot persist a stale proposal',async()=>{
 const db=new DatabaseSync(':memory:');let release;
 try{
  const wait=new Promise(resolve=>{release=resolve;}),revisions=new OpportunityRevisionStore(db,'fixture',{clock:()=>now});
  revisions.ingest(opportunity());
  const ledger=createPreparationLedger(db,{workspace:'fixture',clock:()=>now,componentSearch:{async search(){await wait;return search([repo('fixture/mit')]);}}});
  const req=request(),pending=ledger.prepare(req);
  revisions.ingest({...opportunity(),title:'Changed after search started'});release();
  const prepared=await pending;assert.throws(()=>ledger.accept(req,prepared),/revision/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM prep_request').get().n,0);
 }finally{db.close();}
});
