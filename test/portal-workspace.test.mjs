import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {workspaceFixture} from '../test-support/portal-workspace-fixture.mjs';
import {ManualOperation,makePortal} from '../src/manual-company-portal.mjs';
const load=()=>import('../src/portal-workspace.mjs');
test('W-1 has a server-only gateway module',()=>assert.ok(existsSync(new URL('../src/portal-workspace.mjs',import.meta.url))));
test('opportunity list uses the latest scoped source, bounded cursor and scope guard',async t=>{
 const f=await workspaceFixture(t);f.opportunities.ingest({...f.opportunities.get('OPP-1'),opportunityId:'OPP-2'});
 const response=await f.direct('/v1/opportunities?limit=1');assert.equal(response.status,200);
 const page=await response.json();assert.equal(page.items.length,1);assert.ok(page.nextCursor);
 const second=await(await f.direct('/v1/opportunities?limit=1&cursor='+encodeURIComponent(page.nextCursor))).json();
 assert.equal(second.items[0].opportunityId,'OPP-2');assert.equal(second.nextCursor,null);
 assert.equal(JSON.stringify([page,second]).includes('OTHER-PRIVATE'),false);
 assert.equal((await f.direct('/v1/opportunities?limit=101')).status,400);
 assert.equal((await f.direct('/v1/opportunities?cursor=!!')).status,400);
 assert.equal((await f.direct('/v1/opportunities',{auth:null})).status,401);
 const denied=await workspaceFixture(t,{scopes:['prep:write']});assert.equal((await denied.direct('/v1/opportunities')).status,403);
});
test('portal preparation and approval replay identically to direct Jebris v1 calls',async t=>{
 const f=await workspaceFixture(t),{createPortalWorkspace}=await load(),request=createPortalWorkspace({env:f.env});
 const input={requestId:'portal-request-01',opportunityId:'OPP-1',revision:1,minimalConditions:{teamSize:3},confirmed:true};
 const created=await request('prepare',input);assert.equal(created.status,201);
 const direct=await f.direct('/v1/prep-requests',{method:'POST',body:{schemaVersion:1,requestId:input.requestId,opportunityId:input.opportunityId,revision:1,userRef:f.userRef,minimalConditions:input.minimalConditions,requestedAction:'draft_proposal'}});
 assert.equal(direct.status,200);assert.deepEqual(await direct.json(),created.body);
 const proposal=await request('proposal',{proposalId:created.body.proposalIds[0]});assert.equal(proposal.status,200);
 const decision={proposalId:proposal.body.proposalId,version:proposal.body.version,digest:proposal.body.digest,decision:'approve',idempotencyKey:'portal-decision-01',confirmed:true};
 const recorded=await request('decide',decision);assert.equal(recorded.status,201);
 const replay=await f.direct('/v1/decisions',{method:'POST',body:{schemaVersion:1,...Object.fromEntries(Object.entries(decision).filter(([k])=>k!=='confirmed')),scope:'development',userRef:f.userRef}});
 assert.equal(replay.status,200);assert.deepEqual(await replay.json(),recorded.body);
 assert.ok(recorded.body.pendingWorkIntentId);assert.deepEqual(recorded.body.createdTaskIds,[]);
 const missingConfirmation=await request('decide',{...decision,confirmed:false});assert.equal(missingConfirmation.status,400);
 assert.equal((await request('prepare',{...input,userRef:'usr_other'})).status,400);
 assert.equal((await request('proposal',{proposalId:proposal.body.proposalId,userRef:'usr_other'})).status,400);
});
test('gateway keeps credentials server-side, has no generic proxy, and does not retry uncertain writes',async t=>{
 const {createPortalWorkspace}=await load();let calls=0;
 const env={CAREERON_PORTAL_WORKSPACE_API:'http://127.0.0.1:12345',CAREERON_PORTAL_WORKSPACE_TOKEN:'synthetic_'.repeat(6),CAREERON_PORTAL_WORKSPACE_USER_REF:'usr_fixture'};
 const call=createPortalWorkspace({env,fetchImpl:async()=>{calls++;throw Error('private transport failure '+env.CAREERON_PORTAL_WORKSPACE_TOKEN);}});
 const result=await call('prepare',{requestId:'portal-unknown-01',opportunityId:'OPP-1',revision:1,minimalConditions:{},confirmed:true});
 assert.equal(calls,1);assert.equal(result.body.error.code,'outcome_unknown');assert.equal(JSON.stringify(result).includes(env.CAREERON_PORTAL_WORKSPACE_TOKEN),false);
 assert.equal((await call('fetch',{url:'https://example.org'})).status,400);assert.equal(calls,1);
 for(const endpoint of ['https://example.org','http://localhost:12345','http://127.0.0.1:12345/path','http://user:pass@127.0.0.1:12345']){
  const denied=createPortalWorkspace({env:{...env,CAREERON_PORTAL_WORKSPACE_API:endpoint},fetchImpl:()=>{throw Error('must not connect');}});
  assert.equal((await denied('opportunities',{})).status,503);
 }
 assert.equal((await createPortalWorkspace({env:{}})('opportunities',{})).status,503);
});
test('portal mobile caller is disabled by default and forwards only an allowlisted common-entry envelope with a separate server token',async t=>{
 const {createPortalWorkspace}=await load();let calls=0,submitted;
 const token='synthetic_portal_mobile_entry_token_0123456789';
 const env={CAREERON_PORTAL_WORKSPACE_API:'http://127.0.0.1:12345',CAREERON_PORTAL_WORKSPACE_TOKEN:'synthetic_workspace_read_token_0123456789',CAREERON_PORTAL_WORKSPACE_USER_REF:'usr_fixture',CAREERON_PORTAL_MOBILE_ENTRY_ENABLED:'true',CAREERON_PORTAL_MOBILE_ENTRY_API:'http://127.0.0.1:12345',CAREERON_PORTAL_MOBILE_ENTRY_TOKEN:token};
 const disabled=createPortalWorkspace({env:{}});assert.equal((await disabled('mobileSubmit',{command:'task.resume',payload:{taskId:'task-1',version:2},idempotencyKey:'portal-resume-0001'})).status,503);
 const request=createPortalWorkspace({env:{...env,CAREERON_PORTAL_MOBILE_ENTRY_ENABLED:'false'},fetchImpl:()=>{calls++;throw Error('disabled must not call');}});
 assert.equal((await request('mobileSubmit',{command:'task.resume',payload:{taskId:'task-1',version:2},idempotencyKey:'portal-resume-0001'})).status,503);assert.equal(calls,0);
 const enabled=createPortalWorkspace({env,fetchImpl:async(url,options)=>{calls++;assert.equal(options.headers.Authorization,'Bearer '+token);if(options.method==='POST'){assert.equal(url.pathname,'/v1/mobile/entry');submitted=JSON.parse(options.body);return Response.json({commandId:'cmd-1',status:'awaiting_confirmation',requiresConfirmation:true},{status:202});}assert.equal(options.method,'GET');assert.equal(url.pathname,'/v1/mobile/commands/cmd-1');return Response.json({commandId:'cmd-1',status:'awaiting_confirmation'});}});
 const result=await enabled('mobileSubmit',{command:'task.resume',payload:{taskId:'task-1',version:2},idempotencyKey:'portal-resume-0001',ttlMs:30000});
 assert.equal(result.status,202);assert.equal(result.body.status,'awaiting_confirmation');assert.equal(submitted.command,'task.resume');assert.equal(submitted.payload.version,2);assert.equal(submitted.idempotencyKey,'portal-resume-0001');
 assert.equal((await enabled('mobileSubmit',{command:'delete.everything',payload:{},idempotencyKey:'portal-resume-0002'})).status,400);
 assert.equal((await enabled('mobileSubmit',{command:'task.resume',payload:{taskId:'task-1',version:2},idempotencyKey:'portal-resume-0001',extra:true})).status,400);
 assert.equal((await enabled('mobileStatus',{commandId:'cmd-1'})).status,200);assert.equal(calls,2);
 assert.equal(JSON.stringify(result).includes(token),false);
 const sameToken=createPortalWorkspace({env:{...env,CAREERON_PORTAL_MOBILE_ENTRY_TOKEN:env.CAREERON_PORTAL_WORKSPACE_TOKEN},fetchImpl:()=>{throw Error('must not connect');}});
 assert.equal((await sameToken('mobileSubmit',{command:'factory.pause',payload:{},idempotencyKey:'portal-pause-0001'})).status,503);
});
test('workspace actions remain behind founder authentication, exact Origin, JSON and no-store',async t=>{
 const f=await workspaceFixture(t),{createPortalWorkspace}=await load(),admin='A'.repeat(32);
 const server=makePortal({adminSecret:admin,operation:new ManualOperation({run:()=>({})}),readStatus:()=>({}),readStaff:()=>({}),workspaceRequest:createPortalWorkspace({env:f.env})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const base='http://127.0.0.1:'+server.address().port;
 const send=({token=admin,origin=base,type='application/json',body='{}'}={})=>fetch(base+'/api/portal/workspace/opportunities',{method:'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{}),'Content-Type':type},body});
 assert.equal((await send({token:null})).status,403);assert.equal((await send({token:'B'.repeat(43)})).status,403);
 assert.equal((await send({origin:null})).status,403);assert.equal((await send({origin:'https://example.org'})).status,403);
 assert.equal((await send({type:'text/plain'})).status,415);assert.equal((await send({body:'['})).status,400);
 const ok=await send();assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'no-store');assert.equal((await ok.json()).items[0].opportunityId,'OPP-1');
});
test('portal commands are declared in and generated from the shared catalog',async()=>{
 const {PORTAL_WORKSPACE_COMMANDS}=await load();const {loadCatalog,buildSurfaces}=await import('../contracts/v1/commands/catalog.mjs');
 const catalog=loadCatalog(),surfaces=buildSurfaces(catalog);
 for(const [action,name]of Object.entries(PORTAL_WORKSPACE_COMMANDS)){
  const command=catalog.commands.find(c=>c.name===name);assert.equal(command?.bindings.portal?.action,action);
  assert.ok(surfaces.portal.some(p=>p.action===action&&p.command===name));
 }
});
test('gateway schedules and document checks use the selected current revision and block stale decisions',async t=>{
 const f=await workspaceFixture(t),{createPortalWorkspace}=await load(),request=createPortalWorkspace({env:f.env});
 const op=f.opportunities.get('OPP-1');
 const docs=await request('checklist',{opportunityId:'OPP-1'});assert.equal(docs.status,200);assert.equal(docs.body.revision,1);
 assert.ok(docs.body.items.some(x=>x.status==='unknown'));
 const planned=await request('plan',{opportunityId:'OPP-1',revision:1,deadlineId:op.deadlines.find(x=>x.state==='confirmed').deadlineId,durationMinutes:120,bufferMinutes:30});
 assert.equal(planned.status,200);assert.equal(planned.body.actualDurationVerified,false);
 const prep=await request('prepare',{requestId:'portal-stale-01',opportunityId:'OPP-1',revision:1,confirmed:true});
 const proposal=(await request('proposal',{proposalId:prep.body.proposalIds[0]})).body;
 f.opportunities.ingest({...op,title:'변경된 공고',observedAt:'2026-12-03T01:00:00Z'});
 const blocked=await request('decide',{proposalId:proposal.proposalId,version:proposal.version,digest:proposal.digest,decision:'approve',idempotencyKey:'portal-stale-decision',confirmed:true});
 assert.equal(blocked.status,409);assert.equal(f.db.prepare('SELECT count(*) AS n FROM prep_decision').get().n,0);
});

test('gateway rejects foreign-owned requests, proposals and decisions using the fixed owner',async t=>{
 const f=await workspaceFixture(t),{createPortalWorkspace}=await load(),request=createPortalWorkspace({env:f.env});
 const foreign=createPortalWorkspace({env:{...f.env,CAREERON_PORTAL_WORKSPACE_USER_REF:'usr_foreign_fixture'}});
 const created=await foreign('prepare',{requestId:'foreign-request-01',opportunityId:'OPP-1',revision:1,confirmed:true});assert.equal(created.status,201);
 const proposal=(await foreign('proposal',{proposalId:created.body.proposalIds[0]})).body;
 assert.equal((await request('request',{requestId:created.body.requestId})).status,404);
 assert.equal((await request('proposal',{proposalId:proposal.proposalId})).status,404);
 const denied=await request('decide',{proposalId:proposal.proposalId,version:proposal.version,digest:proposal.digest,decision:'approve',idempotencyKey:'foreign-decision-01',confirmed:true});
 assert.equal(denied.status,403);assert.equal(f.db.prepare('SELECT count(*) AS n FROM prep_decision').get().n,0);
});
