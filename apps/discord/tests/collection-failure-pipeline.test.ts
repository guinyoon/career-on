// F-12: actual collector code, synthetic portal HTML/503, real loopback APIs, fake webhook only.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { collectOpportunityCandidateBatch } from "../src/services/contests.js";
import { toCandidateContractBatches } from "../src/services/opportunity-candidates.js";

test("collector 503 reaches the scoped status and exactly one synthetic failure alert across restart",async t=>{
 const {Store}=await import("../../../src/store.mjs"),{makeServer}=await import("../../../src/server.mjs");
 const {hashToken}=await import("../../../src/api-v1/principals.mjs");
 const {CandidateLedger}=await import("../../../src/intake/candidate-ledger.mjs");
 const {readCollectionStatus}=await import("../../../src/intake/collection-status.mjs");
 const {CollectionFailureLog}=await import("../../../src/events/collection-failures.mjs");
 const {WebhookOutbox}=await import("../../../src/outbox-discord.mjs");
 const {dispatchDiscordOnce}=await import("../../../src/notify/webhook-discord.mjs");
 const {makePortal}=await import("../../../src/manual-company-portal.mjs");
 const nativeFetch=globalThis.fetch;
 t.mock.method(console,"warn",()=>{});
 t.mock.method(globalThis,"fetch",async(input: string|URL|Request,init?: RequestInit)=>{
  const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
  if(url.hostname==="127.0.0.1")return nativeFetch(input,init);
  assert.ok(url.protocol==="https:","no live transport");
  return url.hostname==="www.thinkcontest.com"?new Response("",{status:503}):new Response("<html></html>");
 });
 const run=await collectOpportunityCandidateBatch();assert.deepEqual(run.failedSources,["씽굿"]);
 const {batches}=toCandidateContractBatches({...run,collectionRan:true}),failed=batches.find(b=>b.sourceHealth==="failed")!;
 assert.equal(failed.producer,"iseol.collector.thinkcontest");assert.equal(batches.length,7);
 const dir=mkdtempSync(join(tmpdir(),"collection-pipeline-")),root=join(dir,"enterprise"),queueFile=join(dir,"outbox.sqlite");
 let store=new Store(root,{initialize:true}),queueDb=new DatabaseSync(queueFile);
 t.after(()=>{queueDb.close();store.close();rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const now=Date.parse(run.observedAt),clock=()=>now;
 const prior={...failed,batchId:"previous-success-0001",sourceHealth:"complete",observedAt:new Date(now-60000).toISOString()};
 new CandidateLedger(store.db,"A",{clock}).record(prior);
 new CandidateLedger(store.db,"B",{clock}).record({...failed,batchId:"other-workspace-0001"});
 const token=randomBytes(32).toString("base64url"),other=randomBytes(32).toString("base64url"),admin=randomBytes(32).toString("hex");
 const server=makeServer(store,{v1:{clock,env:{CAREERON_V1_CANDIDATE_WORKSPACE:"A"},principalsConfig:JSON.stringify([
  {id:"discord",scopes:["candidate:ingest","event:read"],tokenSha256:hashToken(token)},
  {id:"plugin:other",scopes:["event:read"],tokenSha256:hashToken(other)}]),
  collectionEventBindings:JSON.stringify([{principalId:"discord",workspace:"A"},{principalId:"plugin:other",workspace:"B"}])}});
 const portal=makePortal({adminSecret:admin,operation:{heartbeat(){},stop(){}},readStatus:()=>({}),readStaff:()=>({}),readCollectionStatus:()=>readCollectionStatus(store.db,"A",{clock})});
 await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));await new Promise<void>(r=>portal.listen(0,"127.0.0.1",r));
 const close=async()=>{server.closeAllConnections();portal.closeAllConnections();await Promise.all([new Promise<void>(r=>server.close(()=>r())),new Promise<void>(r=>portal.close(()=>r()))]);};t.after(close);
 const base="http://127.0.0.1:"+server.address().port,portalBase="http://127.0.0.1:"+portal.address().port;
 const post=(batch:unknown)=>nativeFetch(base+"/v1/candidates/batches",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","Idempotency-Key":(batch as {batchId:string}).batchId},body:JSON.stringify(batch)});
 for(const batch of batches)assert.equal((await post(batch)).status,201);
 const replay=await post(failed);assert.equal(replay.status,201);assert.equal(replay.headers.get("idempotent-replayed"),"true");
 const feed=await(await nativeFetch(base+"/v1/events?types=collection.failed",{headers:{Authorization:"Bearer "+token}})).json();assert.equal(feed.items.length,1);
 const foreign=await(await nativeFetch(base+"/v1/events?types=collection.failed",{headers:{Authorization:"Bearer "+other}})).json();assert.notEqual(feed.items[0].eventId,foreign.items[0].eventId);
 assert.equal((await nativeFetch(base+"/v1/events?types=collection.failed&cursor="+encodeURIComponent(feed.nextCursor),{headers:{Authorization:"Bearer "+other}})).status,409);
 const report=await(await nativeFetch(portalBase+"/api/portal/collection-status",{headers:{Authorization:"Bearer "+admin}})).json();
 const source=report.sources.find((s:{producer:string})=>s.producer===failed.producer);assert.equal(source.status,"failed");assert.equal(source.lastSuccessAt,prior.observedAt);
 assert.equal((await nativeFetch(portalBase+"/api/portal/collection-status")).status,403);
 assert.equal(JSON.stringify(feed).includes(failed.producer),false);assert.equal(JSON.stringify(feed).includes(token),false);
 const log=()=>new CollectionFailureLog(store.db,"A",{clock});let sent=0;
 const fakeSend=async(payload:unknown)=>{sent++;assert.ok(!JSON.stringify(payload).includes(failed.producer));assert.ok(!JSON.stringify(payload).includes(token));return {status:204};};
 const disabled=new WebhookOutbox(queueDb,{clock});assert.equal(disabled.stage(log()),1);assert.equal(await dispatchDiscordOnce(disabled,fakeSend),null);assert.equal(sent,0);
 const enabled=new WebhookOutbox(queueDb,{clock,includeCollectionFailures:true});assert.equal(enabled.stage(log()),0);assert.equal(await dispatchDiscordOnce(enabled,fakeSend),"sent");assert.equal(await dispatchDiscordOnce(enabled,fakeSend),null);assert.equal(sent,1);
 store.db.exec("CREATE TEMP TRIGGER fail_pipeline BEFORE INSERT ON collection_event BEGIN SELECT RAISE(ABORT,'synthetic publication failure');END");
 const next={...failed,batchId:"rollback-pipeline-0001",observedAt:new Date(now+60000).toISOString()};assert.equal((await post(next)).status,500);assert.equal(new CandidateLedger(store.db,"A",{clock}).receipt(next.batchId),null);assert.equal(log().page().items.length,1);
 store.db.exec("DROP TRIGGER fail_pipeline");
 await close();queueDb.close();store.close();store=new Store(root);queueDb=new DatabaseSync(queueFile);
 assert.equal(new CandidateLedger(store.db,"A",{clock}).record(failed).status,"replayed");
 const restarted=new WebhookOutbox(queueDb,{clock,includeCollectionFailures:true});assert.equal(restarted.stage(log()),0);assert.equal(await dispatchDiscordOnce(restarted,fakeSend),null);assert.equal(sent,1);
});
