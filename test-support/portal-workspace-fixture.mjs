import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createV1Api} from '../src/api-v1/router.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';
import {createPreparationLedger} from '../src/api-v1/preparation.mjs';
export async function workspaceFixture(t,{scopes=['opportunity:read','prep:write','proposal:read','decision:write'],componentSearch=null}={}) {
 const db=new DatabaseSync(':memory:'),clock=()=>Date.parse('2026-12-03T00:00:00Z');
 const opportunities=new OpportunityRevisionStore(db,'synthetic',{clock});
 const fixture=JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/opportunity/revision-1.json',import.meta.url)));
 opportunities.ingest({...fixture,category:'sw_contest',title:'합성 대회 <script>fixture</script>'});
 const other=new OpportunityRevisionStore(db,'other',{clock});other.ingest({...fixture,opportunityId:'OTHER-PRIVATE'});
 const preparation=createPreparationLedger(db,{workspace:'synthetic',clock,componentSearch}),token=randomBytes(32).toString('base64url');
 const source={get:(id,{revision}={})=>opportunities.get(id,revision??undefined),list:options=>opportunities.list(options)};
 const api=createV1Api({clock,opportunities:source,preparation,principalsConfig:JSON.stringify([{id:'jebris',scopes,tokenSha256:hashToken(token)}])});
 const backend=createServer(api.handle);await new Promise(r=>backend.listen(0,'127.0.0.1',r));
 t.after(async()=>{backend.closeAllConnections();await new Promise(r=>backend.close(r));db.close();});
 const base='http://127.0.0.1:'+backend.address().port,userRef='usr_portal_fixture';
 return {db,opportunities,preparation,base,token,userRef,env:{CAREERON_PORTAL_WORKSPACE_API:base,CAREERON_PORTAL_WORKSPACE_TOKEN:token,CAREERON_PORTAL_WORKSPACE_USER_REF:userRef},
  direct:async(path,{method='GET',body,key,auth=token}={})=>fetch(base+path,{method,headers:{...(auth?{Authorization:'Bearer '+auth}:{}),...(body?{'Content-Type':'application/json','Idempotency-Key':key??body.requestId??body.idempotencyKey}:{})},...(body?{body:JSON.stringify(body)}:{})})};
}
