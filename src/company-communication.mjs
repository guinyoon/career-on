import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {People} from './people.mjs';
import {roleSlot} from './roster.mjs';

const fail=(status,message)=>{throw new DomainError(status,message);};
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const departments=new Set('ABCDEFGHIJKLMN'.split(''));
const safeBody=v=>{
 if(typeof v!=='string'||!v.trim()||v.length>4000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v))fail(400,'invalid message body');
 return v.trim();
};
const directKey=ids=>createHash('sha256').update([...ids].sort().join('\n')).digest('hex');
const sameMessage=(row,{channelId,body,replyToId})=>row&&row.channel_id===channelId&&row.body===body&&row.reply_to_id===replyToId;

export class CompanyCommunication{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;this.people=new People(store,{clock});}
 actor(p,scope){
  const scopes=JSON.parse(p.scopes);
  if(scopes.length===1&&scopes[0]==='runtime:worker'){this.people.worker(p);return p;}
  return this.store.require(p,scope);
 }
 audit(p,action,resource,detail={}){
  this.db.prepare('INSERT INTO company_chat_audit(workspace,actor,action,resource,at,detail) VALUES(?,?,?,?,?,?)')
   .run(p.workspace,p.id,action,resource,this.clock(),JSON.stringify(detail));
 }
 channel(p,channelId,{includeArchived=false}={}){
  if(!channelId||!/^CH-[0-9a-f-]{36}$/.test(channelId))fail(400,'invalid channel id');
  const c=this.db.prepare('SELECT * FROM company_channel WHERE workspace=? AND id=?'+(includeArchived?'':' AND archived_at IS NULL')).get(p.workspace,channelId);
  if(!c)fail(404,'channel not found');return c;
 }
 validMember(workspace,principalId,channel,actorId){
  const principal=this.db.prepare('SELECT id,scopes FROM principal WHERE workspace=? AND id=? AND active=1').get(workspace,principalId);
  if(!principal)fail(404,'active principal not found');
  const scopes=JSON.parse(principal.scopes);
  const manager=principalId===actorId&&scopes.includes('chat:manage');
  const e=this.db.prepare('SELECT e.id,e.role_slot,e.state,s.state AS service_state FROM employee e LEFT JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id WHERE e.workspace=? AND e.principal_id=?').get(workspace,principalId);
  if(!e){if(manager)return;fail(409,'non-employee identities may only join as the channel manager');}
  if(!['active','service'].includes(e.state)||e.state==='service'&&e.service_state!=='active')fail(409,'employee is not active for communication');
  if(manager)return;
  if(channel.kind==='department'&&roleSlot(e.role_slot)?.department!==channel.department)fail(403,'department membership mismatch');
  if(channel.kind==='project'){
   const grant=this.db.prepare("SELECT 1 FROM task_grant g JOIN task t ON t.workspace=g.workspace AND t.id=g.task_id JOIN project pr ON pr.workspace=t.workspace AND pr.id=t.project_id JOIN principal issuer ON issuer.workspace=g.workspace AND issuer.id=g.grantor AND issuer.active=1 WHERE g.workspace=? AND g.employee_id=? AND pr.id=? AND g.revoked_at IS NULL AND g.expires_at>? AND g.task_version=t.version AND g.project_version=pr.version LIMIT 1").get(workspace,e.id,channel.project_id,this.clock());
   if(!grant)fail(403,'current project task grant required for project channel');
  }
 }
 member(p,channelId){
  const channel=this.channel(p,channelId);
  const row=this.db.prepare('SELECT 1 FROM company_channel_member m JOIN principal p ON p.id=m.principal_id AND p.workspace=m.workspace AND p.active=1 WHERE m.workspace=? AND m.channel_id=? AND m.principal_id=? AND m.revoked_at IS NULL').get(p.workspace,channelId,p.id);
  if(!row)fail(404,'channel not found');
  try{this.validMember(p.workspace,p.id,channel,p.id);}catch(e){if(e instanceof DomainError)fail(404,'channel not found');throw e;}
  return channel;
 }
 listPeople(p){
  p=this.store.require(p,'chat:manage');
  const rows=this.db.prepare("SELECT e.id AS employeeId,e.principal_id AS principalId,e.role_slot AS roleSlot,e.state FROM employee e JOIN principal x ON x.workspace=e.workspace AND x.id=e.principal_id AND x.active=1 LEFT JOIN service_worker s ON s.workspace=e.workspace AND s.employee_id=e.id WHERE e.workspace=? AND (e.state='active' OR e.state='service' AND s.state='active') ORDER BY e.role_slot,e.id").all(p.workspace);
  const self=this.db.prepare('SELECT 1 FROM employee WHERE workspace=? AND principal_id=?').get(p.workspace,p.id);
  return {people:[...(!self?[{employeeId:null,principalId:p.id,roleSlot:'FOUNDER',state:'active',self:true}]:[]),...rows.map(x=>({...x,self:x.principalId===p.id}))]};
 }
 createChannel(p,input){
  p=this.store.require(p,'chat:manage');
  if(!exact(input,['name','kind','department','projectId','memberPrincipalIds']))fail(400,'invalid channel fields');
  const name=text(input.name,80,'channel name'),kind=input.kind,department=input.department,projectId=input.projectId;
  if(!['general','department','project','direct'].includes(kind))fail(400,'invalid channel kind');
  if(!Array.isArray(input.memberPrincipalIds)||input.memberPrincipalIds.length>50||input.memberPrincipalIds.some(x=>!id(x))||new Set(input.memberPrincipalIds).size!==input.memberPrincipalIds.length)fail(400,'invalid channel members');
  const members=[...input.memberPrincipalIds];if(!members.includes(p.id))members.unshift(p.id);
  if(members.length>50)fail(400,'channel member limit');
  if(kind==='department'?!departments.has(department)||projectId!==null:department!==null)fail(400,'invalid department channel scope');
  if(kind==='project'?(typeof projectId!=='string'||!id(projectId)||department!==null):kind!=='department'&&projectId!==null)fail(400,'invalid project channel scope');
  if(kind==='direct'&&members.length!==2)fail(400,'direct channel requires exactly two members');
  if(kind==='general'&&(department!==null||projectId!==null))fail(400,'general channel has no scoped owner');
  if(kind==='project'&&!this.db.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(p.workspace,projectId))fail(404,'project not found');
  const context={kind,department:kind==='department'?department:null,project_id:kind==='project'?projectId:null};
  const now=this.clock(),channelId='CH-'+randomUUID(),key=kind==='direct'?directKey(members):null;
  this.db.exec('BEGIN IMMEDIATE');
  try{
   for(const principalId of members)this.validMember(p.workspace,principalId,context,p.id);
   this.db.prepare('INSERT INTO company_channel VALUES(?,?,?,?,?,?,?,?,?,NULL)').run(p.workspace,channelId,name,kind,context.department,context.project_id,key,p.id,now);
   for(const principalId of members)this.db.prepare('INSERT INTO company_channel_member VALUES(?,?,?,?,?,NULL)').run(p.workspace,channelId,principalId,principalId===p.id?'owner':'member',now);
   this.audit(p,'channel_created',channelId,{kind,members:members.length});
   this.db.exec('COMMIT');
  }catch(e){this.db.exec('ROLLBACK');if(String(e.message).includes('UNIQUE constraint failed: company_channel.workspace, company_channel.direct_key'))fail(409,'direct channel already exists');throw e;}
  return {id:channelId,name,kind,department:context.department,projectId:context.project_id,members,createdAt:now};
 }
 ensureProjectChannel(p,projectId,name,principalId){
  p=this.store.require(p,'chat:manage');
  if(!id(projectId)||!id(principalId))fail(400,'invalid project channel scope');
  const project=this.db.prepare('SELECT data FROM project WHERE workspace=? AND id=?').get(p.workspace,projectId);
  if(!project)fail(404,'project not found');
  const existing=this.db.prepare("SELECT id FROM company_channel WHERE workspace=? AND kind='project' AND project_id=? AND archived_at IS NULL ORDER BY created_at DESC,id LIMIT 1").get(p.workspace,projectId);
  if(existing){const result=this.addMembers(p,existing.id,{principalIds:[principalId]});return {channelId:existing.id,created:false,added:result.added};}
  const channel=this.createChannel(p,{name:text(name,80,'channel name'),kind:'project',department:null,projectId,memberPrincipalIds:[principalId]});
  return {channelId:channel.id,created:true,added:1};
 }
 addMembers(p,channelId,input){
  p=this.store.require(p,'chat:manage');
  if(!exact(input,['principalIds'])||!Array.isArray(input.principalIds)||input.principalIds.length<1||input.principalIds.length>50||input.principalIds.some(x=>!id(x))||new Set(input.principalIds).size!==input.principalIds.length)fail(400,'invalid member list');
  const channel=this.channel(p,channelId);
  this.db.exec('BEGIN IMMEDIATE');
  try{
   let added=0;
   let count=this.db.prepare('SELECT COUNT(*) AS n FROM company_channel_member WHERE workspace=? AND channel_id=? AND revoked_at IS NULL').get(p.workspace,channelId).n;
   for(const principalId of input.principalIds){
    this.validMember(p.workspace,principalId,channel,p.id);
    const old=this.db.prepare('SELECT revoked_at FROM company_channel_member WHERE workspace=? AND channel_id=? AND principal_id=?').get(p.workspace,channelId,principalId);
    if(old?.revoked_at===null)continue;
    if(count>=50)fail(409,'channel member limit reached');
    if(old)this.db.prepare("UPDATE company_channel_member SET member_role='member',joined_at=?,revoked_at=NULL WHERE workspace=? AND channel_id=? AND principal_id=?").run(this.clock(),p.workspace,channelId,principalId);
    else this.db.prepare("INSERT INTO company_channel_member VALUES(?,?,?,'member',?,NULL)").run(p.workspace,channelId,principalId,this.clock());
    added++;count++;
   }
   this.audit(p,'members_added',channelId,{added});
   this.db.exec('COMMIT');return {channelId,added};
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 revokeMember(p,channelId,principalId){
  p=this.store.require(p,'chat:manage');this.channel(p,channelId);
  if(!id(principalId))fail(400,'invalid principal');
  const m=this.db.prepare('SELECT member_role,revoked_at FROM company_channel_member WHERE workspace=? AND channel_id=? AND principal_id=?').get(p.workspace,channelId,principalId);
  if(!m)fail(404,'member not found');
  if(m.member_role==='owner')fail(409,'transfer channel ownership before revoking owner');
  if(m.revoked_at===null){this.db.prepare('UPDATE company_channel_member SET revoked_at=? WHERE workspace=? AND channel_id=? AND principal_id=?').run(this.clock(),p.workspace,channelId,principalId);this.audit(p,'member_revoked',channelId,{principalId});}
  return {channelId,principalId,revoked:true};
 }
 archive(p,channelId){
  p=this.store.require(p,'chat:manage');this.channel(p,channelId);
  const now=this.clock();this.db.prepare('UPDATE company_channel SET archived_at=? WHERE workspace=? AND id=? AND archived_at IS NULL').run(now,p.workspace,channelId);
  this.audit(p,'channel_archived',channelId);return {channelId,archivedAt:now};
 }
 listChannels(p){
  this.actor(p,'chat:read');
  const rows=this.db.prepare('SELECT c.id,c.name,c.kind,c.department,c.project_id AS projectId,c.created_by AS createdBy,c.created_at AS createdAt,'+
   '(SELECT COUNT(*) FROM company_message m LEFT JOIN company_message_receipt r ON r.workspace=m.workspace AND r.message_id=m.id AND r.principal_id=? '+
   'WHERE m.workspace=c.workspace AND m.channel_id=c.id AND m.author_id<>? AND r.read_at IS NULL) AS unreadCount,'+
   '(SELECT COUNT(*) FROM company_channel_member x WHERE x.workspace=c.workspace AND x.channel_id=c.id AND x.revoked_at IS NULL) AS memberCount '+
   'FROM company_channel c JOIN company_channel_member m ON m.workspace=c.workspace AND m.channel_id=c.id '+
   'WHERE c.workspace=? AND c.archived_at IS NULL AND m.principal_id=? AND m.revoked_at IS NULL ORDER BY c.created_at DESC,c.id')
   .all(p.id,p.id,p.workspace,p.id);
  return rows.filter(row=>{try{this.validMember(p.workspace,p.id,{kind:row.kind,department:row.department,project_id:row.projectId},p.id);return true;}catch(e){if(e instanceof DomainError)return false;throw e;}});
 }
 listMessages(p,channelId,{limit=50,before=null}={}){
  this.actor(p,'chat:read');this.member(p,channelId);
  if(!Number.isInteger(limit)||limit<1||limit>100)fail(400,'invalid message page');
  if(before!==null&&(!exact(before,['createdAt','id'])||!Number.isSafeInteger(before.createdAt)||before.createdAt<0||!/^MSG-[0-9a-f-]{36}$/.test(before.id)))fail(400,'invalid message cursor');
  const rows=this.db.prepare('SELECT m.id,m.channel_id AS channelId,m.author_id AS authorId,m.reply_to_id AS replyToId,m.body,m.created_at AS createdAt,'+
   'e.id AS employeeId,e.role_slot AS roleSlot,e.state AS employeeState '+
   'FROM company_message m LEFT JOIN employee e ON e.workspace=m.workspace AND e.principal_id=m.author_id '+
   'WHERE m.workspace=? AND m.channel_id=? AND (? IS NULL OR m.created_at<? OR (m.created_at=? AND m.id<?)) ORDER BY m.created_at DESC,m.id DESC LIMIT ?')
   .all(p.workspace,channelId,before?.createdAt??null,before?.createdAt??null,before?.createdAt??null,before?.id??null,limit);
  return rows.reverse();
 }
 postMessage(p,channelId,input){
  this.actor(p,'chat:write');
  if(!exact(input,['body','requestKey','replyToId']))fail(400,'invalid message fields');
  const body=safeBody(input.body),requestKey=input.requestKey,replyToId=input.replyToId;
  if(!id(requestKey)||replyToId!==null&&!/^MSG-[0-9a-f-]{36}$/.test(replyToId))fail(400,'invalid message idempotency or reply');
  const identity={channelId,body,replyToId};
  const replay=row=>({id:row.id,channelId,authorId:p.id,replyToId:row.reply_to_id,body:row.body,createdAt:row.created_at,replayed:true});
  this.db.exec('BEGIN IMMEDIATE');
  try{
   this.member(p,channelId);
   if(replyToId!==null&&!this.db.prepare('SELECT 1 FROM company_message WHERE workspace=? AND channel_id=? AND id=?').get(p.workspace,channelId,replyToId))fail(404,'reply target not found');
   const old=this.db.prepare('SELECT * FROM company_message WHERE workspace=? AND author_id=? AND request_key=?').get(p.workspace,p.id,requestKey);
   if(old){if(!sameMessage(old,identity))fail(409,'message request key conflict');this.db.exec('COMMIT');return replay(old);}
   const messageId='MSG-'+randomUUID(),now=this.clock();
   this.db.prepare('INSERT INTO company_message VALUES(?,?,?,?,?,?,?,?)').run(p.workspace,messageId,channelId,p.id,requestKey,replyToId,body,now);
   this.audit(p,'message_posted',messageId,{channelId,replyToId});
   this.db.exec('COMMIT');
   return {id:messageId,channelId,authorId:p.id,replyToId,body,createdAt:now,replayed:false};
  }catch(e){
   if(this.db.isTransaction)this.db.exec('ROLLBACK');
   if(String(e.message).includes('UNIQUE constraint failed: company_message.workspace, company_message.author_id, company_message.request_key')){
    const old=this.db.prepare('SELECT * FROM company_message WHERE workspace=? AND author_id=? AND request_key=?').get(p.workspace,p.id,requestKey);
    if(old&&sameMessage(old,identity))return replay(old);
    fail(409,'message request key conflict');
   }
   throw e;
  }
 }
 markRead(p,channelId,messageId){
  this.actor(p,'chat:read');
  this.db.exec('BEGIN IMMEDIATE');
  try{
   this.member(p,channelId);
   const message=this.db.prepare('SELECT id FROM company_message WHERE workspace=? AND channel_id=? AND id=?').get(p.workspace,channelId,messageId);
   if(!message)fail(404,'message not found');
   const now=this.clock();
   this.db.prepare('INSERT INTO company_message_receipt VALUES(?,?,?,?) ON CONFLICT(workspace,message_id,principal_id) DO UPDATE SET read_at=excluded.read_at')
    .run(p.workspace,messageId,p.id,now);
   this.audit(p,'message_read',messageId,{channelId});
   this.db.exec('COMMIT');return {channelId,messageId,readAt:now};
  }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e;}
 }
}
