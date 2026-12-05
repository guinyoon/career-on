import test from 'node:test';import assert from 'node:assert/strict';
import {workspaceFixture} from '../test-support/portal-workspace-fixture.mjs';
import {TOOLS} from '../apps/mcp/src/tools.mjs';import {main} from '../apps/cli/src/cli.mjs';
test('kind/since filters and cursor retain official version digest without skipping pages',async t=>{
 const f=await workspaceFixture(t),one=f.opportunities.get('OPP-1');f.opportunities.ingest({...one,opportunityId:'OPP-2',category:'scholarship',observedAt:'2026-12-04T00:00:00Z'});f.opportunities.ingest({...one,opportunityId:'OPP-3',observedAt:'2026-12-04T00:00:00Z'});
 const res=await f.direct('/v1/opportunities?kind=scholarship&since=2026-12-03T00%3A00%3A00Z&limit=1');assert.equal(res.status,200);const page=await res.json();assert.equal(page.items[0].opportunityId,'OPP-2');assert.equal(page.hasMore,false);assert.match(page.snapshotRefs[0].digest,/^sha256:[0-9a-f]{64}$/);assert.equal(page.snapshotRefs[0].revision,page.items[0].revision);assert.equal(page.snapshotRefs[0].officialSources[0].kind,'official');
 assert.equal((await f.direct('/v1/opportunities?kind=unknown')).status,400);assert.equal((await f.direct('/v1/opportunities?since=bad')).status,400);
 const first=await(await f.direct('/v1/opportunities?limit=1&kind=sw_contest')).json();assert(first.nextCursor);assert.equal((await f.direct('/v1/opportunities?kind=scholarship&limit=1&cursor='+first.nextCursor)).status,400);
});
test('MCP and CLI provide the scoped list and pass through kind/since/cursor',async()=>{
 const tool=TOOLS.find(t=>t.name==='list_opportunities');assert.equal(tool.available,true);let path,query;await tool.run({get:async(p,q)=>{path=p;query=q;return{body:{items:[]}};}},{kind:'scholarship',since:'2026-12-03T00:00:00Z',limit:2});assert.equal(path,'/v1/opportunities');assert.equal(query.kind,'scholarship');
 let out='';const exit=await main(['opportunities','--kind','scholarship','--since','2026-12-03T00:00:00Z','--json'],{env:{CAREERON_API:'http://127.0.0.1:12345',CAREERON_API_TOKEN:'synthetic_'.repeat(6)},stdout:s=>out+=s,stderr:s=>out+=s,fetchImpl:async url=>{assert.equal(new URL(url).searchParams.get('kind'),'scholarship');return new Response(JSON.stringify({schemaVersion:1,items:[],nextCursor:null,hasMore:false,snapshotRefs:[]}),{headers:{'content-type':'application/json'}});}});assert.equal(exit,0,out);
});
