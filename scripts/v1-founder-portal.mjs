import {makePortal,ManualOperation} from '../src/manual-company-portal.mjs';
import {openV1StagingStore,readV1CompanyNextActions} from '../src/v1-staging.mjs';
import {createV1OperationSession} from '../src/v1-operation-session.mjs';
import {Academy} from '../src/academy.mjs';
try{
 const [root,workspace,portText,...extra]=process.argv.slice(2),port=Number(portText??5190),checkOnly=extra.length===1&&extra[0]==='--check';
 if(!root||!workspace||extra.length&&!checkOnly||!Number.isInteger(port)||port<1024||port>65535)throw Error('explicit local staging scope required');
 let raw='';for await(const b of process.stdin){raw+=b;if(raw.length>32768)throw Error('input limit');}
 const {adminSecret,managementToken,workerTokens=[],candidateRoster=null}=JSON.parse(raw);raw='';
 const session=createV1OperationSession(root,{workspace,managementToken,workerTokens,candidateRoster});
 if(checkOnly){
  console.log(JSON.stringify({portalReady:true,configuredWorkers:session.configuredWorkers,configuredCandidates:session.configuredCandidates,operationStarted:false,modelCalled:false}));
 }else{
 const op=new ManualOperation({run:session.run});
 const server=makePortal({adminSecret,operation:op,readStatus:()=>{const r=readV1CompanyNextActions(root,workspace);return {staff:r.staff.length,active:r.staff.filter(x=>x.recordedActiveEligible).length,projects:r.delivery.projectCount,openIssues:r.operations.openIssues,noGo:r.security.noGo};},readTechnicalStatus:()=>{const r=readV1CompanyNextActions(root,workspace);return {observedAt:r.observedAt,security:r.security,operations:r.operations,departments:r.departments,modelPlan:r.modelPlan,staffing:r.staffing.reviewCapacity,modelCalled:false,productionAuthorized:false};},readStaff:token=>{
  const s=openV1StagingStore(root);try{const p=s.authenticate(token);if(p.workspace!==workspace||p.scopes!=='["runtime:worker"]')throw Error('scope');
  const e=s.db.prepare('SELECT id,role_slot,state FROM employee WHERE workspace=? AND principal_id=?').get(workspace,p.id);
  if(!e)throw Error('employee required');
  const a=new Academy(s).state(p,e.id);return {roleSlot:e.role_slot,state:e.state,passed:a.passed,nextStage:a.nextStage,executionAuthorized:false};
  }finally{s.close();}
 }});
 const timer=setInterval(()=>op.pulse(),1000);
 server.once('close',()=>{clearInterval(timer);op.stop('server_closed');});
 server.once('error',()=>{clearInterval(timer);console.error('Portal listen failed');process.exitCode=1;});
 server.listen(port,'127.0.0.1',()=>console.log('GUINYOON portal: http://127.0.0.1:'+port+' (operation stopped)'));
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{op.stop('shutdown');clearInterval(timer);server.close();});
 }
}catch{console.error('Portal rejected; check local scope and credentials.');process.exitCode=1;}
