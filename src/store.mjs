import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync, lstatSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { WORK_SCHEMA, INTAKE_DIGEST_SCHEMA } from './work-schema.mjs';
import { OPS_SCHEMA } from './ops-schema.mjs';
import { QUALITY_SCHEMA } from './quality-schema.mjs';
import { PEOPLE_SCHEMA } from './people-schema.mjs';
import { SERVICE_WORKER_SCHEMA } from './service-worker-schema.mjs';
import { COMMUNICATION_SCHEMA } from './communication-schema.mjs';
import { PROVIDER_SCHEMA } from './provider-schema.mjs';
import { AI_PROVIDER_SCHEMA } from './ai-provider-schema.mjs';
import { RESOURCE_SCHEMA } from './resource-schema.mjs';
import { MANAGEMENT_SCHEMA } from './management-schema.mjs';
import { COORDINATION_SCHEMA } from './coordination-schema.mjs';
import { ACADEMY_SCHEMA, ACADEMY_REMEDIATION_SCHEMA } from './academy-schema.mjs';
import { KNOWLEDGE_SCHEMA } from './knowledge-schema.mjs';
import { FINANCE_SCHEMA } from './finance-schema.mjs';
import { BUSINESS_SCHEMA } from './business-schema.mjs';
import { CREATIVE_SCHEMA } from './creative-schema.mjs';
import { TOOL_SCHEMA } from './tool-schema.mjs';
import { PIPELINE_SCHEMA } from './pipeline-schema.mjs';
import { EVIDENCE_SCHEMA } from './evidence-schema.mjs';
import { REVALIDATION_SCHEMA } from './revalidation-schema.mjs';
import { DEPENDENCY_SCHEMA } from './dependency-schema.mjs';
import { RESEARCH_SCHEMA } from './research-schema.mjs';
import { SPECIALIST_SCHEMA } from './specialist-schema.mjs';
import { CONSULTATION_SCHEMA } from './consultation-schema.mjs';
import { IMPROVEMENT_SCHEMA } from './improvement-schema.mjs';
import { BUSINESS_LINEAGE_SCHEMA } from './business-lineage-schema.mjs';
import { RECONCILIATION_SCHEMA } from './reconciliation-schema.mjs';
import { CONTEST_WORKFLOW_SCHEMA } from './contest-workflow-schema.mjs';
import { DEVELOPMENT_WORKFLOW_SCHEMA } from './development-workflow-schema.mjs';
import { PACKAGE_INSPECTION_SCHEMA } from './package-inspection-schema.mjs';
import { REPOSITORY_INSPECTION_SCHEMA } from './repository-inspection-schema.mjs';
import { SPECIAL_INSTRUCTION_SCHEMA } from './special-instruction-schema.mjs';
import { CANDIDATE_LEDGER_SCHEMA } from './candidate-ledger-schema.mjs';
import { V1_API_SCHEMA } from './v1-api-schema.mjs';
import { COLLECTION_EVENT_SCHEMA } from './collection-event-schema.mjs';
import { DISCORD_STATE_SCHEMA } from './discord-state-schema.mjs';
import { migrateSchema } from './schema-migration.mjs';

export const ENTERPRISE_SCHEMAS=Object.freeze([WORK_SCHEMA,OPS_SCHEMA,QUALITY_SCHEMA,PEOPLE_SCHEMA,PROVIDER_SCHEMA,RESOURCE_SCHEMA,MANAGEMENT_SCHEMA,COORDINATION_SCHEMA,ACADEMY_SCHEMA,KNOWLEDGE_SCHEMA,FINANCE_SCHEMA,BUSINESS_SCHEMA,CREATIVE_SCHEMA,TOOL_SCHEMA,PIPELINE_SCHEMA,EVIDENCE_SCHEMA,REVALIDATION_SCHEMA,DEPENDENCY_SCHEMA,RESEARCH_SCHEMA,SPECIALIST_SCHEMA,CONSULTATION_SCHEMA,IMPROVEMENT_SCHEMA,BUSINESS_LINEAGE_SCHEMA,RECONCILIATION_SCHEMA,CONTEST_WORKFLOW_SCHEMA,DEVELOPMENT_WORKFLOW_SCHEMA,PACKAGE_INSPECTION_SCHEMA,REPOSITORY_INSPECTION_SCHEMA,ACADEMY_REMEDIATION_SCHEMA,SERVICE_WORKER_SCHEMA,COMMUNICATION_SCHEMA,AI_PROVIDER_SCHEMA,SPECIAL_INSTRUCTION_SCHEMA,INTAKE_DIGEST_SCHEMA,CANDIDATE_LEDGER_SCHEMA,V1_API_SCHEMA,COLLECTION_EVENT_SCHEMA,DISCORD_STATE_SCHEMA]);
const MARKER = 'careeron-enterprise-v1';
const scopeNames = new Set(['calendar:read','calendar:write','work:read','work:write','work:review','work:approve','runtime:worker','people:manage','people:assess','people:grant','people:activate','provider:assess','provider:review','resource:report','management:operate','management:delegate','knowledge:read','knowledge:curate','finance:read','finance:record','finance:review','reward:propose','reward:approve','performance:read','business:research','business:propose','business:review','business:approve','business:read','creative:configure','creative:review','tool:configure','tool:approve','evidence:record','evidence:review','evidence:grant','evidence:read','workflow:configure','workflow:approve','research:plan','research:approve','research:execute','research:read','contest:release-plan','development:approve','delivery:inspect','development:inspect','chat:read','chat:write','chat:manage','agent-account:read','agent-account:manage']);
export const hash = token => createHash('sha256').update(token).digest('hex');
export class DomainError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = message => { throw new DomainError(400, message); };
const deny = () => { throw new DomainError(403, 'forbidden'); };
export const text = (v, max, field, optional=false) => {
  if (optional && (v === null || v === undefined || v === '')) return null;
  if (typeof v !== 'string' || !v.trim() || v.length > max) bad('invalid '+field);
  return v.trim();
};
export const choice = (v, allowed, field) => { if (!allowed.includes(v)) bad('invalid '+field); return v; };
export const day = v => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) bad('invalid date');
  const d = new Date(v+'T00:00:00Z');
  if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0,10)!==v) bad('invalid date');
  return v;
};
const instant = v => {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)) bad('explicit offset required');
  day(v.slice(0,10));
  const d=new Date(v);
  if(!Number.isFinite(d.valueOf())) bad('invalid time');
  return d.toISOString();
};
const kstDay = v => new Date(Date.parse(v)+9*3600000).toISOString().slice(0,10);
export const url = v => {
  if(v==null||v==='') return null;
  const s=text(v,2048,'sourceUrl');
  let u; try {u=new URL(s);} catch {bad('invalid source URL');}
  if(u.protocol!=='https:'||u.username||u.password) bad('HTTPS source required');
  return u.href;
};
const months = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function normalizeEvent(input) {
  if(!input||typeof input!=='object'||Array.isArray(input)) bad('object required');
  const known=new Set(['projectId','title','kind','dateKind','start','end','sourceType','sourceUrl','checkedAt','condition','attendance','venue','travelNote','notes','status','evidence','resultEvidence']);
  for(const key of Object.keys(input)) if(!known.has(key)) bad('unknown field '+key);
  const kind=choice(input.kind,['application_deadline','result','finalist_event','presentation_deadline','briefing','travel','internal_deadline','milestone','meeting','other'],'kind');
  const dateKind=choice(input.dateKind,['unknown','day','time'],'dateKind');
  let start=null,end=null,startDay=null,endDay=null;
  if(dateKind==='unknown') {if(input.start!=null||input.end!=null) bad('unknown date must not contain time');}
  if(dateKind==='day') {start=day(input.start);end=input.end==null?start:day(input.end);startDay=start;endDay=end;}
  if(dateKind==='time') {start=instant(input.start);end=input.end==null?start:instant(input.end);startDay=kstDay(start);endDay=kstDay(end);}
  if(end!==null&&end<start) bad('end before start');
  const sourceType=choice(input.sourceType,['official','portal','internal'],'sourceType');
  const sourceUrl=url(input.sourceUrl);
  const checkedAt=input.checkedAt==null?null:instant(input.checkedAt);
  const evidence=text(input.evidence,1000,'evidence',true);
  const status=choice(input.status??'tentative',['tentative','confirmed','cancelled'],'status');
  if(status==='confirmed'&&dateKind==='unknown') bad('confirmed date required');
  if(sourceType==='official'&&(!sourceUrl||!checkedAt||!evidence)) bad('official source needs URL, check time and evidence');
  if(sourceType==='portal'&&status==='confirmed') bad('portal alone cannot confirm');
  if(sourceType==='internal'&&!['travel','internal_deadline','milestone','meeting','other'].includes(kind)) bad('external milestone needs an external source');
  const condition=choice(input.condition??'none',['none','finalist'],'condition');
  const attendance=choice(input.attendance??'not_required',['not_required','pending','accepted','declined','attended'],'attendance');
  const resultEvidence=text(input.resultEvidence,1000,'resultEvidence',true);
  if(kind==='finalist_event'&&condition!=='finalist') bad('finalist event must be conditional');
  if(condition==='finalist'&&['accepted','attended'].includes(attendance)&&!resultEvidence) bad('finalist result evidence required');
  if(['accepted','attended'].includes(attendance)&&status!=='confirmed') bad('attendance requires confirmed event');
  return {projectId:text(input.projectId,80,'projectId'),title:text(input.title,200,'title'),kind,dateKind,start,end,startDay,endDay,sourceType,sourceUrl,checkedAt,condition,attendance,venue:text(input.venue,300,'venue',true),travelNote:text(input.travelNote,1000,'travelNote',true),notes:text(input.notes,2000,'notes',true),status,evidence,resultEvidence};
}

function pathFor(root, create) {
  const p=resolve(root);
  if(create) {
    if(existsSync(p)) throw new Error('initialization requires a new directory');
    mkdirSync(p,{recursive:false,mode:0o700});
    writeFileSync(join(p,'ENTERPRISE'),'careeron-enterprise-v1\n',{flag:'wx',mode:0o600});
  }
  // Do not open arbitrary SQLite files or follow a linked data directory.
  if(realpathSync(p).toLowerCase()!==p.toLowerCase()||lstatSync(p).isSymbolicLink()) throw new Error('linked data directory rejected');
  if(lstatSync(join(p,'ENTERPRISE')).isSymbolicLink()||readFileSync(join(p,'ENTERPRISE'),'utf8').trim()!==MARKER) throw new Error('not an enterprise data directory');
  for(const file of ['enterprise.sqlite','enterprise.sqlite-wal','enterprise.sqlite-shm']) if(existsSync(join(p,file))&&lstatSync(join(p,file)).isSymbolicLink()) throw new Error('linked database rejected');
  return join(p,'enterprise.sqlite');
}
export class Store {
  constructor(root,{initialize=false,allowLegacyMigration=false}={}) {
    this.db=new DatabaseSync(pathFor(root,initialize));
    try{this.migration=migrateSchema(this.db,ENTERPRISE_SCHEMAS,{initialize,allowLegacyMigration});this.db.exec('PRAGMA journal_mode=WAL');}catch(e){this.db.close();throw e;}
  }
  close(){this.db.close();}
  provision({workspace,id,scopes}) {
    text(workspace,80,'workspace');text(id,80,'id');
    if(!Array.isArray(scopes)||!scopes.length||scopes.some(s=>!scopeNames.has(s))) bad('invalid scope');
    const token=randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO principal(id,workspace,token_hash,scopes) VALUES(?,?,?,?)').run(id,workspace,hash(token),JSON.stringify(scopes));
    return token;
  }
  authenticate(token) {
    if(typeof token!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(token)) throw new DomainError(401,'unauthorized');
    const p=this.db.prepare('SELECT id, workspace, scopes FROM principal WHERE token_hash=? AND active=1').get(hash(token));
    if(!p) throw new DomainError(401,'unauthorized');
    return p;
  }
  require(p, scope) {
    // Recheck active scopes instead of trusting a cached or client-provided principal.
    const current=p&&this.db.prepare('SELECT id,workspace,scopes FROM principal WHERE id=? AND active=1').get(p.id);
    if(!current||current.workspace!==p.workspace||!JSON.parse(current.scopes).includes(scope)) deny();
    return current;
  }
  revoke(id){this.db.prepare('UPDATE principal SET active=0 WHERE id=?').run(id);}
  create(p,input){
    p=this.require(p,'calendar:write');const data=normalizeEvent(input);const id=randomUUID();
    return this.write(p,id,0,data);
  }
  update(p,id,version,input){
    p=this.require(p,'calendar:write');
    if(!Number.isInteger(version)||version<1) bad('expected version required');
    return this.write(p,id,version,normalizeEvent(input));
  }
  write(p,id,expected,data){
    const now=new Date().toISOString(),value=JSON.stringify(data),version=expected+1;
    this.db.exec('BEGIN IMMEDIATE');
    try{
      // A calendar event must reference a real project in the same workspace.
      const project=this.db.prepare('SELECT data FROM project WHERE workspace=? AND id=?').get(p.workspace,data.projectId);
      if(!project) throw new DomainError(404,'project not found');
      if(JSON.parse(project.data).duplicateCandidate&&data.sourceType!=='internal'&&data.status!=='cancelled') throw new DomainError(409,'resolve duplicate project before external schedule');
      if(expected===0) this.db.prepare('INSERT INTO calendar VALUES(?,?,?,?,?,?,?)').run(id,p.workspace,version,value,data.startDay,data.endDay,now);
      else {
        const old=this.db.prepare('SELECT version,data FROM calendar WHERE id=? AND workspace=?').get(id,p.workspace);
        if(!old) throw new DomainError(404,'not found');
        if(old.version!==expected) throw new DomainError(409,'version conflict');
        if(JSON.parse(old.data).projectId!==data.projectId) throw new DomainError(400,'project link is immutable');
        this.db.prepare('UPDATE calendar SET version=?,data=?,start_day=?,end_day=?,updated_at=? WHERE id=? AND workspace=? AND version=?').run(version,value,data.startDay,data.endDay,now,id,p.workspace,expected);
      }
      this.db.prepare('INSERT INTO calendar_history VALUES(?,?,?,?,?,?)').run(id,p.workspace,version,p.id,now,value);
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
    return {id,version,updatedAt:now,...data};
  }
  list(p,month){
    p=this.require(p,'calendar:read');
    if(typeof month!=='string'||!months.test(month)||month<'0001-01'||month>'9998-12') bad('invalid month');
    const first=month+'-01';const [y,m]=month.split('-').map(Number);
    const next=m===12?String(y+1).padStart(4,'0')+'-01-01':String(y).padStart(4,'0')+'-'+String(m+1).padStart(2,'0')+'-01';
    const rows=this.db.prepare('SELECT id,version,data,updated_at FROM calendar WHERE workspace=? AND (start_day IS NULL OR (start_day<? AND end_day>=?)) ORDER BY start_day IS NULL,start_day,id').all(p.workspace,next,first);
    return rows.map(r=>({id:r.id,version:r.version,updatedAt:r.updated_at,...JSON.parse(r.data)}));
  }
  history(p,id){
    p=this.require(p,'calendar:read');
    const r=this.db.prepare('SELECT id FROM calendar WHERE id=? AND workspace=?').get(id,p.workspace);
    if(!r) throw new DomainError(404,'not found');
    return this.db.prepare('SELECT version,actor,at,data FROM calendar_history WHERE event_id=? AND workspace=? ORDER BY version').all(id,p.workspace).map(r=>({...r,data:JSON.parse(r.data)}));
  }
}
