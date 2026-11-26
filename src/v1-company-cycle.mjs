import {Management} from './management.mjs';
import {openV1StagingStore,readV1StagingManagementStatus} from './v1-staging.mjs';
export const MANAGEMENT_ID='v1-local-management';
const check=(v,m)=>{if(!v)throw Error(m);};
const workspaceOk=w=>typeof w==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(w);
function checkWorkspace(store,workspace){
 check(workspaceOk(workspace),'explicit workspace required');
 check(store.db.prepare('SELECT 1 FROM project WHERE workspace=? LIMIT 1').get(workspace),'existing V1 workspace required');
 // V2 business development is deferred. Refuse mixed V1/V2 workspaces.
 check(!store.db.prepare("SELECT 1 FROM project WHERE workspace=? AND json_extract(data,'$.kind') NOT IN ('contest','development','internal') LIMIT 1").get(workspace),'V1 workspace only');
}
export function provisionV1Management(root,workspace){
 const store=openV1StagingStore(root);
 try{checkWorkspace(store,workspace);return store.provision({workspace,id:MANAGEMENT_ID,scopes:['management:operate']});}
 finally{store.close();}
}
export function runV1ManagementCycle(root,{workspace,token,clock=Date.now}){
 const store=openV1StagingStore(root);
 try{
  checkWorkspace(store,workspace);
  const p=store.authenticate(token);
  check(p.id===MANAGEMENT_ID&&p.workspace===workspace&&p.scopes==='["management:operate"]','exact management principal required');
  const r=new Management(store,{clock,v1Only:true}).tick(p);
  check(r.externalAuthorized===false&&r.paidBudget===0&&r.business.created===0,'unexpected management contract');
  return {workspace,at:clock(),replayed:r.replayed===true,queued:r.queued.length,recovered:r.recovered,openIssues:r.openIssues,pipeline:r.pipeline,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false};
 }finally{store.close();}
}
export function readV1CompanyCycle(root,workspace){
 check(workspaceOk(workspace),'explicit workspace required');
 return readV1StagingManagementStatus(root,workspace);
}
