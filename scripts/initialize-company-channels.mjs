import {resolve} from 'node:path';
import {Store} from '../src/store.mjs';
import {CompanyCommunication} from '../src/company-communication.mjs';
import {getPrincipalToken} from '../src/windows-credential-vault.mjs';
import {roleSlot} from '../src/roster.mjs';

const names={A:'경영진',B:'경영전략·운영실',C:'세계전략연구소',D:'공모전사업본부',E:'트렌드사업본부',F:'일반사업본부',G:'크리에이티브센터',H:'기술개발센터',I:'재무회계실',J:'독립감사실',K:'영업·마케팅·홍보실',L:'정보자산관리실',M:'인사·플랫폼운영실',N:'정보보호실'};
const store=new Store(resolve('.enterprise-data'));
try{
 const token=await getPrincipalToken('local-founder-admin');
 if(!token)throw Error('local admin token missing');
 const p=store.authenticate(token),chat=new CompanyCommunication(store);
 const workers=store.db.prepare("SELECT e.id,e.principal_id AS principalId,e.role_slot AS roleSlot FROM employee e JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id JOIN principal x ON x.workspace=e.workspace AND x.id=e.principal_id AND x.active=1 WHERE e.workspace=? AND e.state='service' AND s.state='active' ORDER BY e.role_slot").all(p.workspace);
 if(workers.length!==14)throw Error('expected one active service lead for each of the 14 departments');
 const existing=(kind,name)=>store.db.prepare('SELECT id FROM company_channel WHERE workspace=? AND kind=? AND name=? AND archived_at IS NULL').get(p.workspace,kind,name);
 const created=[],skipped=[];
 const general='전사 공지';
 if(existing('general',general))skipped.push(general);
 else{const c=chat.createChannel(p,{name:general,kind:'general',department:null,projectId:null,memberPrincipalIds:workers.map(x=>x.principalId)});created.push({id:c.id,name:general,kind:'general',members:c.members.length});}
 for(const department of Object.keys(names)){
  const name=department+' · '+names[department];
  if(existing('department',name)){skipped.push(name);continue;}
  const members=workers.filter(x=>roleSlot(x.roleSlot)?.department===department);
  if(members.length!==1)throw Error('department lead missing or duplicated: '+department);
  const c=chat.createChannel(p,{name,kind:'department',department,projectId:null,memberPrincipalIds:members.map(x=>x.principalId)});
  created.push({id:c.id,name,kind:'department',department,members:c.members.length});
 }
 console.log(JSON.stringify({status:'initialized',created,skipped,activeServiceLeads:workers.length,projectChannels:'not created; exact task grants required',executionAuthorized:false,modelCalled:false},null,2));
}finally{store.close();}
