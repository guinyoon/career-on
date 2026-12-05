import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {hashToken,parsePrincipals} from '../src/api-v1/principals.mjs';
import {validateContract} from '../src/contract-validate.mjs';
export async function evidenceFixture(t){
 const directory=mkdtempSync(join(tmpdir(),'careeron-portfolio-fixture-')),activity=join(directory,'activity');mkdirSync(activity);const store=new Store(join(directory,'synthetic.sqlite'),{initialize:true});
 for(const workspace of ['fixture','other'])store.db.prepare('INSERT INTO project VALUES(?,?,1,?,NULL,?)').run(workspace,'PRJ-fixture','{}','2026-12-04');
 const token=randomBytes(32).toString('base64url'),noScope=randomBytes(32).toString('base64url');
 const principalsConfig=JSON.stringify([{id:'studio',scopes:['portfolio:read','opportunity:read','event:read'],tokenSha256:hashToken(token)},{id:'plugin:other',scopes:['opportunity:read'],tokenSha256:hashToken(noScope)}]);
 const env={CAREERON_V1_ACTIVITY_DIR:activity,CAREERON_V1_ACTIVITY_PROJECT_GRANTS:JSON.stringify([{principalId:'studio',workspace:'fixture',projectId:'PRJ-fixture'}]),CAREERON_V1_PORTFOLIO_ACTOR_GRANTS:JSON.stringify([{principalId:'studio',workspace:'fixture',projectId:'PRJ-fixture',actorRef:'actor-fixture'}])};
 const server=makeServer(store,{v1:{env,principalsConfig}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));store.close();assert.equal(dirname(realpathSync(directory)),realpathSync(tmpdir()));assert(basename(directory).startsWith('careeron-portfolio-fixture-'));rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:50});});
 const base='http://127.0.0.1:'+server.address().port;
 return{store,base,token,noScope,env,principalsConfig,get:(path,auth=token)=>fetch(base+path,{headers:auth?{Authorization:'Bearer '+auth}:{}})};
}
test('portfolio read endpoint admits only scoped Studio with project and actor grants',async t=>{
 assert.equal(parsePrincipals(JSON.stringify([{id:'studio',scopes:['portfolio:read'],tokenSha256:hashToken('s'.repeat(40))}])).state,'ok');
 const f=await evidenceFixture(t),path='/v1/portfolio/evidence?projectId=PRJ-fixture&actorRef=actor-fixture';
 assert.equal((await f.get(path,null)).status,401);assert.equal((await f.get(path,f.noScope)).status,403);
 assert.equal((await f.get(path.replace('actor-fixture','actor-other'))).status,404);assert.equal((await f.get(path.replace('PRJ-fixture','PRJ-other'))).status,404);
 const response=await f.get(path);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const page=await response.json();assert.equal(page.generatedWithAi,false);assert.deepEqual(page.items,[]);
});
test('export pages preserve provenance, unknown AI and cursor query binding without producing metrics',async t=>{
 const f=await evidenceFixture(t);const {DatabaseSync}=await import('node:sqlite');const {createActivityLedger}=await import('../src/activity-ledger.mjs');
 const db=new DatabaseSync(join(JSON.parse(JSON.stringify(f.env)).CAREERON_V1_ACTIVITY_DIR,'activity.sqlite'));const ledger=createActivityLedger(db);
 const item=(id,actor='actor-fixture')=>({activityId:id,actorRef:actor,occurredAt:'2026-12-04T00:00:00Z',url:'https://example.invalid/records/'+id,projectId:'PRJ-fixture',taskId:null,aiAssisted:'unknown',source:'github',repo:'fixture/repository',kind:'commit'});
 ledger.ingest({workspace:'fixture',projectId:'PRJ-fixture',items:[item('ACT-1'),item('ACT-2'),item('ACT-other','actor-other')]});db.close();
 const path='/v1/portfolio/evidence?projectId=PRJ-fixture&actorRef=actor-fixture&limit=1';const res=await f.get(path);const a=await res.json();assert.equal(res.status,200,JSON.stringify(a));assert.equal(a.items.length,1);assert(validateContract('portfolio-evidence',a.items[0]));assert.equal(a.items[0].aiAssisted,null);assert.equal(a.items[0].verificationStatus,'unreviewed');assert.equal(a.counts.commitCount,1);assert(a.nextCursor);
 const b=await(await f.get(path+'&cursor='+encodeURIComponent(a.nextCursor))).json();assert.equal(b.items[0].activityId,'ACT-2');assert.equal(b.nextCursor,null);assert.equal(b.hasMore,false);assert(b.resumeCursor);const empty=await(await f.get(path+'&cursor='+encodeURIComponent(b.resumeCursor))).json();assert.deepEqual(empty.items,[]);assert.equal(empty.resumeCursor,b.resumeCursor);assert.equal(JSON.stringify([a,b]).includes('ACT-other'),false);assert.equal(Object.hasOwn(a,'performance'),false);
 assert.equal((await f.get(path+'&cursor=!!')).status,400);
});
