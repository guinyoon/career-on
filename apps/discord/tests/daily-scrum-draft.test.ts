import assert from "node:assert/strict";
import test from "node:test";
import {fetchDailyScrumDraft} from "../src/services/daily-scrum-draft.js";

const clock=()=>Date.parse("2026-12-04T03:00:00Z");
const input={guildId:"guild1",localProjectId:"local1",userId:"user1"};
const binding={...input,backendProjectId:"PRJ-1",actorRef:"opaque:actor-a"};
const env={SCRUM_ACTIVITY_API_URL:"http://127.0.0.1:5186",SCRUM_ACTIVITY_API_TOKEN:"S".repeat(40),SCRUM_ACTIVITY_BINDINGS:JSON.stringify([binding])};
const result=()=>({
  schemaVersion:1,projectId:"PRJ-1",actorRef:"opaque:actor-a",date:"2026-12-04",sourceDate:"2026-12-03",generatedWithAi:false,truncated:false,
  did:[["GitHub commit 기록","commit-1"],["GitHub pr 기록","pr-1"],["Figma design_version 기록","design-1"]].map(([text,id])=>({text,citations:[{activityId:id,url:"https://example.invalid/"+id}]})),
});
test("mapped draft has three cited lines and transmits only opaque actor",async()=>{
  const calls:Array<{url:string;init?:RequestInit}>=[];
  const fetchImpl:typeof fetch=async(url,init)=>{calls.push({url:String(url),init});return new Response(JSON.stringify(result()));};
  const draft=await fetchDailyScrumDraft(input,{env,clock,fetchImpl});
  assert.equal(draft.did.split("\n").length,3);
  assert.match(draft.did,/https:\/\/example.invalid\/commit-1/);
  assert.equal(calls.length,1);
  assert.equal(calls[0]?.init?.redirect,"error");
  const url=new URL(calls[0]!.url);
  assert.equal(url.searchParams.get("actorRef"),binding.actorRef);
  assert.ok(!url.toString().includes("user1"));
});
test("invalid or missing mapping and existing input never fetch",async()=>{
  let calls=0;
  const fetchImpl:typeof fetch=async()=>{calls++;throw Error("must not fetch");};
  for(const configured of [{},{...env,SCRUM_ACTIVITY_BINDINGS:"bad"},{...env,SCRUM_ACTIVITY_BINDINGS:JSON.stringify([binding,binding])},{...env,SCRUM_ACTIVITY_BINDINGS:JSON.stringify([{...binding,userId:"other"}])},{...env,SCRUM_ACTIVITY_API_URL:"https://example.invalid"}]){
    assert.deepEqual(await fetchDailyScrumDraft(input,{env:configured,clock,fetchImpl}),{did:"",truncated:false});
  }
  const manual=await fetchDailyScrumDraft({...input,existingDid:"직접 작성"},{env,clock,fetchImpl});
  assert.equal(manual.did,"직접 작성");
  assert.equal(calls,0);
});
test("unbound response identity, personal citations and invented statements fall back",async()=>{
  for(const body of [{...result(),actorRef:"opaque:other"},{...result(),projectId:"PRJ-2"},{...result(),date:"2026-12-03"},{...result(),generatedWithAi:true},{...result(),did:[{text:"모든 작업 완료",citations:[]}]},{...result(),did:[{text:"GitHub pr 기록",citations:[{activityId:"sample@example.invalid",url:"https://example.invalid"}]}]}]){
    const fetchImpl:typeof fetch=async()=>new Response(JSON.stringify(body));
    assert.deepEqual(await fetchDailyScrumDraft(input,{env,clock,fetchImpl}),{did:"",truncated:false});
  }
});
test("body stall and oversize stream return manual fallback",async()=>{
  const stalled:typeof fetch=async()=>new Response(new ReadableStream({start(){}}));
  assert.deepEqual(await fetchDailyScrumDraft(input,{env,clock,fetchImpl:stalled}),{did:"",truncated:false});
  const large:typeof fetch=async()=>new Response("x".repeat(65_537));
  assert.deepEqual(await fetchDailyScrumDraft(input,{env,clock,fetchImpl:large}),{did:"",truncated:false});
});
test("text bound preserves complete citation lines and reports truncation",async()=>{
  const body=result();
  body.did=Array.from({length:20},(_,i)=>({text:"GitHub commit 기록",citations:[{activityId:"activity-"+i,url:"https://example.invalid/"+"x".repeat(110)+"/"+i}]}));
  const fetchImpl:typeof fetch=async()=>new Response(JSON.stringify(body));
  const draft=await fetchDailyScrumDraft(input,{env,clock,fetchImpl});
  assert.ok(draft.did.length<=900);
  assert.equal(draft.truncated,true);
  for(const line of draft.did.split("\n"))assert.match(line,/^GitHub commit 기록 · https:\/\/example.invalid\/x+\/\d+$/);
});
