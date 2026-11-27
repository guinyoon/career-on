import {makePortal,ManualOperation} from '../src/manual-company-portal.mjs';
import {openV1StagingStore,readV1CompanyNextActions} from '../src/v1-staging.mjs';
import {runV1ManagementCycle} from '../src/v1-company-cycle.mjs';
import {Academy} from '../src/academy.mjs';
try{
 const [root,workspace,portText,...extra]=process.argv.slice(2),port=Number(portText??5190);
 if(!root||!workspace||extra.length||!Number.isInteger(port)||port<1024||port>65535)throw Error('explicit local staging scope required');
 let raw='';for await(const b of process.stdin){raw+=b;if(raw.length>1024)throw Error('input limit');}
 const {adminSecret,managementToken}=JSON.parse(raw);raw='';
 if(!/^[A-Za-z0-9_-]{43}$/.test(managementToken))throw Error('invalid management token');
 const check=openV1StagingStore(root);
 try{const p=check.authenticate(managementToken);if(p.workspace!==workspace||p.id!=='v1-local-management'||p.scopes!=='["management:operate"]')throw Error('scope');}finally{check.close();}
 const op=new ManualOperation({run:()=>runV1ManagementCycle(root,{workspace,token:managementToken,workerTokens:[]})});
 const server=makePortal({adminSecret,operation:op,readStatus:()=>{const r=readV1CompanyNextActions(root,workspace);return {staff:r.staff.length,active:r.staff.filter(x=>x.recordedActiveEligible).length,projects:r.delivery.projectCount,openIssues:r.operations.openIssues,noGo:r.security.noGo};},readStaff:token=>{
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
}catch{console.error('Portal rejected; check local scope and credentials.');process.exitCode=1;}
