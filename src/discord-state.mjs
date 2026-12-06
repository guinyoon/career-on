// P1-K2: once-per-installation migration of the iseol (apps/discord) data/*.json state into the Enterprise database,
// placed entity by entity as docs/program/erd/iseol.md §2 decides:
//  - backend: PROJECT core -> project (+ integration_hook, integration_source, source_cursor), PROJECT_TASK -> task
//    (+ external_link), CONTEST_VOTE -> team_vote/team_vote_ballot, DAILY_SCRUM_RECORD -> scrum_entry,
//    REVIEW_STATE -> review_run, CALENDAR_MAPPING -> calendar_sync, COMMIT_FEED_STATE/AUTOMATION_POLL_REPO -> source_cursor.
//  - apps/discord (not migrated, stays in the JSON files): channel/message/category/guild IDs, contest feeds, GitHub user
//    links, scrum reminder dates, music, voice study time. The JSON files are only read, never written or deleted.
//  - secret store (never read here): google-oauth.json / google-oauth.enc. job-feed.json is obsolete and not read.
// Every migrated row is listed in discord_state_migration_row with its digest; rollback deletes exactly those rows after
// checking they are unchanged, which restores the touched tables to their pre-migration contents.
// Reports carry counts, file digests and field locations only, never field values.
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {ENTERPRISE_SCHEMAS} from './store.mjs';
import {BASE_SCHEMA} from './schema-migration.mjs';

export const RECEIPT_SCHEMA='careeron-discord-state-migration/1';
export const MIGRATION_ACTOR='migration:iseol-discord-state';
const sha=v=>createHash('sha256').update(v).digest('hex');
const canonical=v=>Array.isArray(v)?'['+v.map(x=>x===undefined?'null':canonical(x)).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const pick=(o,keys)=>{const out={};for(const k of keys)if(has(o,k))out[k]=o[k];return out;};
const ident=/^[A-Za-z0-9_-]{1,80}$/;

// Field placement per file. `backend` fields are migrated; `discord` fields stay in apps/discord. Any other field fails.
export const PLACEMENT=Object.freeze({
 'projects.json':{backend:['id','name','organization','frontend','backend','repositories','frontendHookId','backendHookId','frontendAutomationHookId','backendAutomationHookId','calendarId','calendarUrl','figmaUrl','figmaFileKey','figmaWebhookId','figmaLastVersionId','figmaKnownCommentIds','notionUrl','notionPageId','notionLastEditedTime'],
  discord:['guildId','categoryId','frontendLogChannelId','backendLogChannelId','calendarChannelId','calendarPanelMessageId','hubPanelMessageId','hubGuideMessageId','scrumChannelId','scrumPanelMessageId','figmaChannelId','figmaGuideMessageId','notionChannelId','notionGuideMessageId']},
 'project-tasks.json':{backend:['id','projectId','creatorDiscordId','githubUsername','repositorySide','repository','issueNumber','issueUrl','calendarEventId','title','body','start','end','status','createdAt','updatedAt'],discord:['guildId','discordChannelId','discordMessageId']},
 'contest-votes.json':{backend:['id','title','url','sources','field','target','host','sponsor','period','initialDeadlineDays','deadlineDate','totalPrize','firstPrize','homepage','attachments','status','eligibleVoterIds','majority','voterIds','finalized','createdAt'],
  discord:['guildId','channelId','messageId','deadlineReminderMessageId','deadlineLastRenderedDate','prepCategoryId']},
 'daily-scrum.json':{backend:['projectId','userId','date','todo','did','updatedAt'],discord:['guildId','channelId','messageId']},
 'review-state.json':{backend:['repository','pullNumber','headSha','reviewedAt'],discord:[]},
 'calendar-state.json':{backend:['externalKey','projectId','calendarId','eventId','source','repository','number'],discord:[]},
 'github-commit-feed.json':{backend:['key','projectId','side','seenEventIds','seenCommitShas','initializedAt'],discord:['guildId']},
 'github-automation-polling.json':{backend:['milestones'],discord:[]},
});
export const MIGRATED_FILES=Object.freeze(Object.keys(PLACEMENT));
// Files that stay where they are. They are never opened: only their presence is reported.
export const RETAINED_FILES=Object.freeze({
 'contest-feed.json':'apps/discord (guild_feed / feed_delivery)',
 'contest-audience-feeds.json':'apps/discord (guild_feed / feed_delivery)',
 'github-users.json':'apps/discord (user_link)',
 'music-playlists.json':'apps/discord (community feature)',
 'voice-study-time.json':'apps/discord (community feature)',
 'job-feed.json':'obsolete (no writer)',
 'google-oauth.json':'secret store, never read by this migration',
 'google-oauth.enc':'secret store, never read by this migration',
});
const SNAPSHOT_FIELDS=['title','url','sources','field','target','host','sponsor','period','initialDeadlineDays','deadlineDate','totalPrize','firstPrize','homepage','attachments'];
const SIDES=['frontend','backend'];

// ---- source --------------------------------------------------------------------------------------------------------
export function readDiscordStateSource(dir){
 const st=lstatSync(dir);
 if(st.isSymbolicLink()||!st.isDirectory())throw Error('ordinary source data directory required');
 const files={};
 for(const name of MIGRATED_FILES){
  const path=join(dir,name);
  if(!existsSync(path)){files[name]={present:false,sha256:null,bytes:0,value:null};continue;}
  const s=lstatSync(path);
  if(s.isSymbolicLink()||!s.isFile())throw Error('ordinary source file required: '+name);
  const raw=readFileSync(path);
  let value;try{value=JSON.parse(raw.toString('utf8').replace(/^﻿/,''));}catch{throw Error('source file is not valid JSON: '+name);}
  files[name]={present:true,sha256:sha(raw),bytes:raw.length,value};
 }
 const retained=Object.entries(RETAINED_FILES).map(([name,placement])=>({file:name,present:existsSync(join(dir,name)),placement}));
 const digest=sha(canonical(Object.fromEntries(MIGRATED_FILES.map(n=>[n,files[n].sha256]))));
 return {files,retained,digest};
}

// Records of a file, as the bot reads them (missing file = empty).
function records(name,value){
 if(value==null)return name==='github-automation-polling.json'?{}:[];
 if(name==='daily-scrum.json'){
  if(typeof value!=='object'||Array.isArray(value))throw Error(name+': object required');
  for(const k of Object.keys(value))if(!['records','reminderDates'].includes(k))throw Error(name+': unknown top-level field '+k);
  if(value.records!==undefined&&!Array.isArray(value.records))throw Error(name+': records must be an array');
  return value.records??[];
 }
 if(name==='github-automation-polling.json'){
  if(typeof value!=='object'||Array.isArray(value))throw Error(name+': object required');
  for(const k of Object.keys(value))if(k!=='repositories')throw Error(name+': unknown top-level field '+k);
  const repos=value.repositories??{};
  if(typeof repos!=='object'||Array.isArray(repos))throw Error(name+': repositories must be an object');
  return repos;
 }
 if(!Array.isArray(value))throw Error(name+': array required');
 return value;
}
const sortedDigest=list=>sha(list.map(canonical).sort().join('\n'));
// Backend projection: the migrated part of every record. Rollback/verification compares these digests.
export function sourceProjection(source){
 const out={};
 for(const name of MIGRATED_FILES){
  const rs=records(name,source.files[name].value),{backend}=PLACEMENT[name];
  if(name==='github-automation-polling.json'){out[name]={count:Object.keys(rs).length,digest:sha(canonical(Object.fromEntries(Object.entries(rs).map(([k,v])=>[k,pick(v,backend)]))))};continue;}
  out[name]={count:rs.length,digest:sortedDigest(rs.map(r=>pick(r,backend)))};
 }
 return out;
}

// ---- validation and mapping ------------------------------------------------------------------------------------------
class Problems{
 constructor(){this.list=[];}
 add(where,reason){if(this.list.length<200)this.list.push(where+': '+reason);this.count=(this.count??0)+1;}
}
const isStr=v=>typeof v==='string';
const isInt=v=>Number.isSafeInteger(v);
const strArray=v=>Array.isArray(v)&&v.every(isStr);
const repoRef=v=>v&&typeof v==='object'&&!Array.isArray(v)&&isStr(v.owner)&&isStr(v.repo)&&isStr(v.url)&&Object.keys(v).every(k=>['owner','repo','url'].includes(k));
const kstDay=v=>{const t=Date.parse(v);return Number.isFinite(t)?new Date(t+9*3600000).toISOString().slice(0,10):null;};

function checkFields(p,where,r,name){
 if(!r||typeof r!=='object'||Array.isArray(r)){p.add(where,'object required');return false;}
 const {backend,discord}=PLACEMENT[name];
 for(const k of Object.keys(r))if(!backend.includes(k)&&!discord.includes(k))p.add(where+'.'+k,'unknown field (not placed by erd/iseol.md)');
 return true;
}
function need(p,where,r,field,test,label){if(!has(r,field)||!test(r[field])){p.add(where+'.'+field,label);return false;}return true;}
function opt(p,where,r,field,test,label){if(has(r,field)&&!test(r[field])){p.add(where+'.'+field,label);return false;}return true;}

// Maps the source to rows. Pure: no database access. Returns {rows, problems, entities}.
export function mapDiscordState(source,{workspace,department='H',at}){
 if(!ident.test(workspace??''))throw Error('invalid workspace');
 if(!/^[A-N]$/.test(department))throw Error('invalid department');
 const p=new Problems(),rows=[],entities={};
 const row=(table,values)=>rows.push({table,values:{workspace,...values}});
 const history=(entity,id,data)=>row('work_history',{entity,entity_id:id,version:1,actor:MIGRATION_ACTOR,at,data});
 const count=(k,n=1)=>{entities[k]=(entities[k]??0)+n;};
 const projectIds=new Set();

 const projects=records('projects.json',source.files['projects.json'].value);
 projects.forEach((r,i)=>{
  const w='projects.json['+i+']';if(!checkFields(p,w,r,'projects.json'))return;
  let ok=need(p,w,r,'id',v=>isStr(v)&&ident.test(v),'identifier required')&need(p,w,r,'name',v=>isStr(v)&&v.trim()&&v.length<=200,'1-200 characters required')
   &need(p,w,r,'organization',isStr,'string required')&need(p,w,r,'frontend',repoRef,'repository {owner,repo,url} required')&need(p,w,r,'backend',repoRef,'repository {owner,repo,url} required')
   &opt(p,w,r,'repositories',v=>Array.isArray(v)&&v.every(x=>x&&isStr(x.owner)&&isStr(x.repo)&&isStr(x.url)&&['frontend','backend','other'].includes(x.role)&&Object.keys(x).every(k=>['owner','repo','url','role'].includes(k))),'repository list required');
  for(const k of ['frontendHookId','backendHookId','frontendAutomationHookId','backendAutomationHookId'])ok&=opt(p,w,r,k,isInt,'integer required');
  for(const k of ['calendarId','calendarUrl','figmaUrl','figmaFileKey','figmaWebhookId','figmaLastVersionId','notionUrl','notionPageId','notionLastEditedTime'])ok&=opt(p,w,r,k,isStr,'string required');
  ok&=opt(p,w,r,'figmaKnownCommentIds',strArray,'string array required');
  if(!ok)return;
  if(projectIds.has(r.id)){p.add(w+'.id','duplicate project id');return;}
  projectIds.add(r.id);
  const data={title:r.name,kind:'development',department,sourceUrl:null,notes:'이설 projects.json에서 이전 (P1-K2)',duplicateCandidate:null,status:'active',origin:'iseol',
   organization:r.organization,repositories:SIDES.map(side=>({side,...r[side]})),...(has(r,'repositories')?{repositoryRoles:r.repositories}:{})};
  const json=JSON.stringify(data);
  row('project',{id:r.id,version:1,data:json,source_url:null,updated_at:at});history('project',r.id,json);count('project');
  for(const side of SIDES)for(const [purpose,field] of [['feed',side+'HookId'],['automation',side+'AutomationHookId']])
   if(has(r,field)){row('integration_hook',{project_id:r.id,provider:'github',side,purpose,repo:r[side].owner+'/'+r[side].repo,hook_id:r[field],created_at:at});count('integration_hook');}
  const source=(id,provider,ref,url,cursors)=>{
   row('integration_source',{source_id:id,project_id:r.id,provider,external_ref:ref,url});count('integration_source');
   for(const [kind,field] of cursors)if(has(r,field)){row('source_cursor',{source_id:id,cursor_kind:kind,cursor:JSON.stringify(r[field]),updated_at:at});count('source_cursor');}
  };
  if(has(r,'calendarId')||has(r,'calendarUrl'))source('google-calendar:'+r.id,'google-calendar',r.calendarId??null,r.calendarUrl??null,[]);
  if(['figmaUrl','figmaFileKey','figmaWebhookId','figmaLastVersionId','figmaKnownCommentIds'].some(k=>has(r,k)))
   source('figma:'+r.id,'figma',r.figmaFileKey??null,r.figmaUrl??null,[['webhook-id','figmaWebhookId'],['last-version-id','figmaLastVersionId'],['known-comment-ids','figmaKnownCommentIds']]);
  if(['notionUrl','notionPageId','notionLastEditedTime'].some(k=>has(r,k)))source('notion:'+r.id,'notion',r.notionPageId??null,r.notionUrl??null,[['last-edited-time','notionLastEditedTime']]);
 });

 const taskIds=new Set();
 records('project-tasks.json',source.files['project-tasks.json'].value).forEach((r,i)=>{
  const w='project-tasks.json['+i+']';if(!checkFields(p,w,r,'project-tasks.json'))return;
  let ok=need(p,w,r,'id',v=>isStr(v)&&ident.test(v),'identifier required')&need(p,w,r,'projectId',v=>isStr(v)&&ident.test(v),'identifier required')
   &need(p,w,r,'creatorDiscordId',isStr,'string required')&opt(p,w,r,'githubUsername',isStr,'string required')
   &need(p,w,r,'repositorySide',v=>SIDES.includes(v),'frontend|backend required')&need(p,w,r,'repository',v=>isStr(v)&&v.length>0,'string required')
   &need(p,w,r,'issueNumber',isInt,'integer required')&need(p,w,r,'issueUrl',isStr,'string required')&opt(p,w,r,'calendarEventId',isStr,'string required')
   &need(p,w,r,'title',v=>isStr(v)&&v.trim()&&v.length<=200,'1-200 characters required')&need(p,w,r,'body',v=>isStr(v)&&v.length<=3000,'at most 3000 characters required')
   &need(p,w,r,'start',isStr,'string required')&need(p,w,r,'end',isStr,'string required')&need(p,w,r,'status',v=>['open','completed'].includes(v),'open|completed required')
   &need(p,w,r,'createdAt',isStr,'string required')&need(p,w,r,'updatedAt',isStr,'string required');
  if(!ok)return;
  if(taskIds.has(r.id)){p.add(w+'.id','duplicate task id');return;}
  taskIds.add(r.id);
  const data={title:r.title,department,roleSlot:null,dueDay:kstDay(r.end),description:r.body,acceptance:'이설 GitHub 이슈 처리 상태를 따른다 (P1-K2 이전)',status:r.status,blockReason:null,submittedBy:null,evidence:null,review:null,origin:'iseol',
   iseol:{creatorRef:'discord:'+r.creatorDiscordId,...pick(r,['githubUsername']),repositorySide:r.repositorySide,start:r.start,end:r.end,createdAt:r.createdAt,updatedAt:r.updatedAt}};
  const json=JSON.stringify(data);
  row('task',{id:r.id,project_id:r.projectId,version:1,data:json,due_day:data.dueDay,status:r.status,updated_at:at});history('task',r.id,json);count('task');
  row('external_link',{task_id:r.id,provider:'github-issue',ref:r.repository+'#'+r.issueNumber,url:r.issueUrl});count('external_link');
  if(has(r,'calendarEventId')){row('external_link',{task_id:r.id,provider:'google-calendar-event',ref:r.calendarEventId,url:null});count('external_link');}
 });

 const voteIds=new Set();
 records('contest-votes.json',source.files['contest-votes.json'].value).forEach((r,i)=>{
  const w='contest-votes.json['+i+']';if(!checkFields(p,w,r,'contest-votes.json'))return;
  let ok=need(p,w,r,'id',v=>isStr(v)&&v.length>0,'string required')&need(p,w,r,'title',isStr,'string required')&need(p,w,r,'url',isStr,'string required')
   &need(p,w,r,'voterIds',v=>strArray(v)&&new Set(v).size===v.length,'distinct string array required')&need(p,w,r,'finalized',v=>typeof v==='boolean','boolean required')
   &need(p,w,r,'createdAt',isStr,'string required')&opt(p,w,r,'eligibleVoterIds',strArray,'string array required')&opt(p,w,r,'majority',isInt,'integer required')&opt(p,w,r,'status',isStr,'string required');
  if(!ok)return;
  if(voteIds.has(r.id)){p.add(w+'.id','duplicate vote id');return;}
  voteIds.add(r.id);
  row('team_vote',{vote_id:r.id,subject_kind:'contest-card',subject_id:r.url,subject_snapshot:JSON.stringify(pick(r,SNAPSHOT_FIELDS)),
   eligible_refs:has(r,'eligibleVoterIds')?JSON.stringify(r.eligibleVoterIds.map(x=>'discord:'+x)):null,majority:r.majority??null,status:r.status??null,finalized:r.finalized?1:0,created_at:r.createdAt});count('team_vote');
  r.voterIds.forEach((voter,n)=>row('team_vote_ballot',{vote_id:r.id,seq:n+1,voter_ref:'discord:'+voter,choice:'participate'}));count('team_vote_ballot',r.voterIds.length);
 });

 const scrumKeys=new Set();
 records('daily-scrum.json',source.files['daily-scrum.json'].value).forEach((r,i)=>{
  const w='daily-scrum.json.records['+i+']';if(!checkFields(p,w,r,'daily-scrum.json'))return;
  let ok=true;for(const k of ['projectId','userId','date','todo','did','updatedAt'])ok&=need(p,w,r,k,isStr,'string required');
  if(!ok)return;
  const k=canonical([r.projectId,r.userId,r.date]);
  if(scrumKeys.has(k)){p.add(w,'duplicate project/member/date entry');return;}
  scrumKeys.add(k);
  row('scrum_entry',{project_id:r.projectId,member_ref:'discord:'+r.userId,date_kst:r.date,todo:r.todo,did:r.did,updated_at:r.updatedAt});count('scrum_entry');
 });

 const reviewKeys=new Set();
 records('review-state.json',source.files['review-state.json'].value).forEach((r,i)=>{
  const w='review-state.json['+i+']';if(!checkFields(p,w,r,'review-state.json'))return;
  if(!(need(p,w,r,'repository',isStr,'string required')&need(p,w,r,'pullNumber',isInt,'integer required')&need(p,w,r,'headSha',isStr,'string required')&need(p,w,r,'reviewedAt',isStr,'string required')))return;
  const k=canonical([r.repository,r.pullNumber,r.headSha]);
  if(reviewKeys.has(k)){p.add(w,'duplicate review');return;}
  reviewKeys.add(k);
  row('review_run',{repo:r.repository,pull_number:r.pullNumber,head_sha:r.headSha,state:'reviewed',reviewed_at:r.reviewedAt});count('review_run');
 });

 const calendarKeys=new Set();
 records('calendar-state.json',source.files['calendar-state.json'].value).forEach((r,i)=>{
  const w='calendar-state.json['+i+']';if(!checkFields(p,w,r,'calendar-state.json'))return;
  let ok=true;for(const k of ['externalKey','projectId','calendarId','eventId'])ok&=need(p,w,r,k,isStr,'string required');
  ok&=need(p,w,r,'source',v=>['issue','milestone','discord'].includes(v),'issue|milestone|discord required')&opt(p,w,r,'repository',isStr,'string required')&opt(p,w,r,'number',isInt,'integer required');
  if(!ok)return;
  if(calendarKeys.has(r.externalKey)){p.add(w+'.externalKey','duplicate external key');return;}
  calendarKeys.add(r.externalKey);
  row('calendar_sync',{external_key:r.externalKey,provider:'google',project_id:r.projectId,calendar_id:r.calendarId,event_id:r.eventId,source:r.source,repository:r.repository??null,number:r.number??null});count('calendar_sync');
 });

 const sourceIds=new Set(rows.filter(x=>x.table==='integration_source').map(x=>x.values.source_id));
 records('github-commit-feed.json',source.files['github-commit-feed.json'].value).forEach((r,i)=>{
  const w='github-commit-feed.json['+i+']';if(!checkFields(p,w,r,'github-commit-feed.json'))return;
  if(!(need(p,w,r,'key',v=>isStr(v)&&v.length>0,'string required')&need(p,w,r,'projectId',isStr,'string required')&need(p,w,r,'side',v=>SIDES.includes(v),'frontend|backend required')
   &need(p,w,r,'seenEventIds',strArray,'string array required')&need(p,w,r,'seenCommitShas',strArray,'string array required')&need(p,w,r,'initializedAt',isStr,'string required')))return;
  const id='github-commit-feed:'+r.key;
  if(sourceIds.has(id)){p.add(w+'.key','duplicate key');return;}
  sourceIds.add(id);
  row('integration_source',{source_id:id,project_id:r.projectId,provider:'github',external_ref:r.side,url:null});count('integration_source');
  row('source_cursor',{source_id:id,cursor_kind:'commit-feed',cursor:JSON.stringify(pick(r,['seenEventIds','seenCommitShas','initializedAt'])),updated_at:at});count('source_cursor');
 });

 for(const [repoKey,v] of Object.entries(records('github-automation-polling.json',source.files['github-automation-polling.json'].value))){
  const w='github-automation-polling.json.repositories['+JSON.stringify(repoKey)+']',sep=repoKey.indexOf(':');
  if(sep<1||sep===repoKey.length-1){p.add(w,'key must be projectId:repository');continue;}
  if(!checkFields(p,w,v,'github-automation-polling.json'))continue;
  if(!need(p,w,v,'milestones',m=>m&&typeof m==='object'&&!Array.isArray(m)&&Object.values(m).every(isStr),'string map required'))continue;
  const id='github-automation:'+repoKey;
  row('integration_source',{source_id:id,project_id:repoKey.slice(0,sep),provider:'github',external_ref:repoKey.slice(sep+1),url:null});count('integration_source');
  row('source_cursor',{source_id:id,cursor_kind:'milestones',cursor:JSON.stringify(v.milestones),updated_at:at});count('source_cursor');
 }
 return {rows,problems:p,entities,projectIds,taskIds};
}

// ---- reconstruction (inverse of the mapping, used for verification) -------------------------------------------------
const parse=s=>JSON.parse(s);
export function reconstructProjection(byTable){
 const t=n=>byTable[n]??[];
 const sources=new Map(t('integration_source').map(s=>[s.source_id,{...s,cursors:{}}]));
 for(const c of t('source_cursor'))sources.get(c.source_id).cursors[c.cursor_kind]=parse(c.cursor);
 const projects=t('project').map(row=>{
  const d=parse(row.data),r={id:row.id,name:d.title,organization:d.organization};
  for(const x of d.repositories){const {side,...ref}=x;r[side]=ref;}
  if(has(d,'repositoryRoles'))r.repositories=d.repositoryRoles;
  for(const h of t('integration_hook').filter(h=>h.project_id===row.id))r[h.side+(h.purpose==='automation'?'AutomationHookId':'HookId')]=h.hook_id;
  const cal=sources.get('google-calendar:'+row.id),fig=sources.get('figma:'+row.id),no=sources.get('notion:'+row.id);
  if(cal){if(cal.external_ref!==null)r.calendarId=cal.external_ref;if(cal.url!==null)r.calendarUrl=cal.url;}
  if(fig){if(fig.url!==null)r.figmaUrl=fig.url;if(fig.external_ref!==null)r.figmaFileKey=fig.external_ref;
   for(const [k,f] of [['webhook-id','figmaWebhookId'],['last-version-id','figmaLastVersionId'],['known-comment-ids','figmaKnownCommentIds']])if(has(fig.cursors,k))r[f]=fig.cursors[k];}
  if(no){if(no.url!==null)r.notionUrl=no.url;if(no.external_ref!==null)r.notionPageId=no.external_ref;if(has(no.cursors,'last-edited-time'))r.notionLastEditedTime=no.cursors['last-edited-time'];}
  return r;
 });
 const tasks=t('task').map(row=>{
  const d=parse(row.data),links=new Map(t('external_link').filter(l=>l.task_id===row.id).map(l=>[l.provider,l]));
  const gh=links.get('github-issue'),cut=gh.ref.lastIndexOf('#');
  const r={id:row.id,projectId:row.project_id,creatorDiscordId:d.iseol.creatorRef.replace(/^discord:/,''),...pick(d.iseol,['githubUsername']),repositorySide:d.iseol.repositorySide,
   repository:gh.ref.slice(0,cut),issueNumber:Number(gh.ref.slice(cut+1)),issueUrl:gh.url,title:d.title,body:d.description,start:d.iseol.start,end:d.iseol.end,status:row.status,createdAt:d.iseol.createdAt,updatedAt:d.iseol.updatedAt};
  if(links.has('google-calendar-event'))r.calendarEventId=links.get('google-calendar-event').ref;
  return r;
 });
 const votes=t('team_vote').map(v=>{
  const r={id:v.vote_id,...parse(v.subject_snapshot),voterIds:t('team_vote_ballot').filter(b=>b.vote_id===v.vote_id).sort((a,b)=>a.seq-b.seq).map(b=>b.voter_ref.replace(/^discord:/,'')),finalized:v.finalized===1,createdAt:v.created_at};
  if(v.eligible_refs!==null)r.eligibleVoterIds=parse(v.eligible_refs).map(x=>x.replace(/^discord:/,''));
  if(v.majority!==null)r.majority=v.majority;if(v.status!==null)r.status=v.status;
  return r;
 });
 const scrum=t('scrum_entry').map(s=>({projectId:s.project_id,userId:s.member_ref.replace(/^discord:/,''),date:s.date_kst,todo:s.todo,did:s.did,updatedAt:s.updated_at}));
 const reviews=t('review_run').map(x=>({repository:x.repo,pullNumber:x.pull_number,headSha:x.head_sha,reviewedAt:x.reviewed_at}));
 const calendar=t('calendar_sync').map(x=>({externalKey:x.external_key,projectId:x.project_id,calendarId:x.calendar_id,eventId:x.event_id,source:x.source,...(x.repository!==null?{repository:x.repository}:{}),...(x.number!==null?{number:x.number}:{})}));
 const feeds=[],automation={};
 for(const s of sources.values()){
  if(s.source_id.startsWith('github-commit-feed:'))feeds.push({key:s.source_id.slice('github-commit-feed:'.length),projectId:s.project_id,side:s.external_ref,...s.cursors['commit-feed']});
  if(s.source_id.startsWith('github-automation:'))automation[s.source_id.slice('github-automation:'.length)]={milestones:s.cursors.milestones};
 }
 const list=v=>({count:v.length,digest:sortedDigest(v)});
 return {'projects.json':list(projects),'project-tasks.json':list(tasks),'contest-votes.json':list(votes),'daily-scrum.json':list(scrum),'review-state.json':list(reviews),
  'calendar-state.json':list(calendar),'github-commit-feed.json':list(feeds),'github-automation-polling.json':{count:Object.keys(automation).length,digest:sha(canonical(automation))}};
}

// ---- database helpers ----------------------------------------------------------------------------------------------
export const KEYS=Object.freeze({
 project:['workspace','id'],task:['workspace','id'],work_history:['workspace','entity','entity_id','version'],
 integration_hook:['workspace','project_id','provider','side','purpose'],integration_source:['workspace','source_id'],source_cursor:['workspace','source_id','cursor_kind'],
 external_link:['workspace','task_id','provider'],team_vote:['workspace','vote_id'],team_vote_ballot:['workspace','vote_id','seq'],
 scrum_entry:['workspace','project_id','member_ref','date_kst'],review_run:['workspace','repo','pull_number','head_sha'],calendar_sync:['workspace','external_key'],
});
export const TOUCHED_TABLES=Object.freeze([...Object.keys(KEYS),'discord_state_migration','discord_state_migration_row'].sort());
// Insert order respects foreign keys; rollback deletes in reverse.
const ORDER=['project','task','work_history','external_link','integration_hook','integration_source','source_cursor','team_vote','team_vote_ballot','scrum_entry','review_run','calendar_sync'];
const where=table=>KEYS[table].map(c=>c+'=?').join(' AND ');
const keyOf=(table,values)=>KEYS[table].map(c=>values[c]);
const select=(db,table,key)=>db.prepare('SELECT * FROM '+table+' WHERE '+where(table)).get(...key);
const rowDigest=r=>sha(canonical({...r}));
export function tableDigests(db,tables=TOUCHED_TABLES){
 const out={};
 for(const n of tables){const rows=db.prepare('SELECT * FROM '+n).all();out[n]={count:rows.length,digest:sha(rows.map(x=>canonical({...x})).sort().join('\n'))};}
 return out;
}
const receiptOf=(db,workspace,installationId)=>db.prepare('SELECT * FROM discord_state_migration WHERE workspace=? AND installation_id=?').get(workspace,installationId);
function migratedRows(db,migrationId){
 const byTable={};
 for(const m of db.prepare('SELECT table_name,row_key FROM discord_state_migration_row WHERE migration_id=? ORDER BY seq').all(migrationId)){
  const r=select(db,m.table_name,JSON.parse(m.row_key));
  if(r)(byTable[m.table_name]??=[]).push({...r});
 }
 return byTable;
}
const sorted=rows=>[...rows].sort((a,b)=>ORDER.indexOf(a.table)-ORDER.indexOf(b.table));
function insertRows(db,rows){
 const placed=[];
 for(const {table,values} of sorted(rows)){
  const cols=Object.keys(values);
  db.prepare('INSERT INTO '+table+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')').run(...cols.map(c=>values[c]));
  const key=keyOf(table,values);
  placed.push({table,key,digest:rowDigest(select(db,table,key))});
 }
 return placed;
}
const countsOf=rows=>{const c={};for(const r of rows)c[r.table]=(c[r.table]??0)+1;return c;};
const compare=(expected,actual)=>MIGRATED_FILES.filter(n=>expected[n].count!==actual[n].count||expected[n].digest!==actual[n].digest);
function validateOptions({workspace,installationId}){
 if(!ident.test(workspace??''))throw Error('invalid workspace');
 if(!ident.test(installationId??''))throw Error('invalid installation id');
}

// Dry run: validates and maps, checks collisions and references against the real database (read only), then rehearses
// insert + reconstruction in an in-memory copy of the schema. Writes nothing.
export function planDiscordStateMigration(db,source,{workspace,installationId,department='H',at=new Date().toISOString()}){
 validateOptions({workspace,installationId});
 const projection=sourceProjection(source),mapped=mapDiscordState(source,{workspace,department,at}),problems=mapped.problems;
 const existing=receiptOf(db,workspace,installationId);
 const conflicts={};
 for(const r of mapped.rows)if(select(db,r.table,keyOf(r.table,r.values)))conflicts[r.table]=(conflicts[r.table]??0)+1;
 const known=new Set([...mapped.projectIds,...db.prepare('SELECT id FROM project WHERE workspace=?').all(workspace).map(x=>x.id)]);
 for(const r of mapped.rows)if(r.table==='task'&&!known.has(r.values.project_id))problems.add('project-tasks.json(id='+r.values.id+')','projectId has no project in source or workspace');
 let rehearsal=null;
 if(!problems.count){
  const mem=new DatabaseSync(':memory:');
  try{
   mem.exec(BASE_SCHEMA);for(const s of ENTERPRISE_SCHEMAS)mem.exec(s);mem.exec('PRAGMA foreign_keys=ON');
   // Stand-ins for projects that already exist in the workspace, so foreign keys behave as in the real database.
   for(const id of known)if(!mapped.projectIds.has(id))mem.prepare('INSERT INTO project VALUES(?,?,1,?,NULL,?)').run(workspace,id,'{}',at);
   const placed=insertRows(mem,mapped.rows),byTable={};
   for(const x of placed)(byTable[x.table]??=[]).push({...select(mem,x.table,x.key)});
   const rebuilt=reconstructProjection(byTable),mismatch=compare(projection,rebuilt);
   rehearsal={inserted:placed.length,roundTrip:mismatch.length?'mismatch':'identical',mismatch};
  }catch(e){problems.add('rehearsal',e.message);}finally{mem.close();}
 }
 const ready=!problems.count&&!Object.keys(conflicts).length&&rehearsal?.roundTrip==='identical';
 return {status:existing?(existing.source_digest===source.digest?'already_migrated':'source_changed_since_migration'):ready?'ready':'blocked',
  workspace,installationId,department,sourceDigest:source.digest,
  sourceFiles:Object.fromEntries(MIGRATED_FILES.map(n=>[n,{present:source.files[n].present,sha256:source.files[n].sha256,bytes:source.files[n].bytes,records:projection[n].count}])),
  retainedFiles:source.retained,entities:mapped.entities,rows:countsOf(mapped.rows),conflicts,problems:problems.list,problemCount:problems.count??0,rehearsal};
}

// One transaction: insert, re-read, verify the reconstruction equals the source projection, write the receipt, COMMIT.
export function applyDiscordStateMigration(db,source,{workspace,installationId,department='H',at=new Date().toISOString()}){
 validateOptions({workspace,installationId});
 db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
 try{
  const existing=receiptOf(db,workspace,installationId);
  if(existing){
   if(existing.source_digest!==source.digest)throw Error('installation already migrated from a different source; roll back first');
   db.exec('ROLLBACK');return {status:'already_migrated',migrationId:existing.migration_id,changed:false};
  }
  const plan=planDiscordStateMigration(db,source,{workspace,installationId,department,at});
  if(plan.status!=='ready')throw Error('migration blocked: '+(plan.problems[0]??(Object.keys(plan.conflicts).map(t=>t+' rows already exist').join(', ')||'rehearsal mismatch')));
  const pre=tableDigests(db),mapped=mapDiscordState(source,{workspace,department,at});
  const migrationId='DSM-'+randomUUID(),placed=insertRows(db,mapped.rows);
  const projection=sourceProjection(source),byTable={};
  for(const x of placed)(byTable[x.table]??=[]).push({...select(db,x.table,x.key)});
  const mismatch=compare(projection,reconstructProjection(byTable));
  if(mismatch.length)throw Error('verification failed for '+mismatch.join(', '));
  const receipt={schema:RECEIPT_SCHEMA,task:'P1-K2',department,sourceFiles:plan.sourceFiles,retainedFiles:plan.retainedFiles,entities:plan.entities,rows:countsOf(mapped.rows),projection,preMigration:pre};
  db.prepare('INSERT INTO discord_state_migration VALUES(?,?,?,?,?,?)').run(workspace,installationId,migrationId,source.digest,JSON.stringify(receipt),at);
  const ins=db.prepare('INSERT INTO discord_state_migration_row VALUES(?,?,?,?,?)');
  placed.forEach((x,i)=>ins.run(migrationId,i+1,x.table,JSON.stringify(x.key),x.digest));
  if(db.prepare('PRAGMA foreign_key_check').get())throw Error('foreign key integrity failed');
  db.exec('COMMIT');
  return {status:'migrated_and_verified',migrationId,changed:true,rows:receipt.rows,entities:receipt.entities,projection};
 }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}
}

// Re-reads the migrated rows of an installation and compares their reconstruction with the stored projection.
export function verifyDiscordStateMigration(db,{workspace,installationId},source=null){
 validateOptions({workspace,installationId});
 const r=receiptOf(db,workspace,installationId);
 if(!r)return {status:'not_migrated'};
 const receipt=JSON.parse(r.receipt),rows=db.prepare('SELECT table_name,row_key,row_digest FROM discord_state_migration_row WHERE migration_id=?').all(r.migration_id);
 const changed=rows.filter(x=>{const now=select(db,x.table_name,JSON.parse(x.row_key));return !now||rowDigest(now)!==x.row_digest;}).length;
 const mismatch=compare(receipt.projection,reconstructProjection(migratedRows(db,r.migration_id)));
 const sourceMismatch=source?compare(receipt.projection,sourceProjection(source)):[];
 return {status:changed||mismatch.length||sourceMismatch.length?'drift':'verified',migrationId:r.migration_id,rows:rows.length,changedRows:changed,projectionMismatch:mismatch,
  sourceMatches:source?source.digest===r.source_digest&&!sourceMismatch.length:null};
}

// Deletes exactly the receipt's rows (refusing if any changed since migration), then the receipt itself.
export function rollbackDiscordStateMigration(db,{workspace,installationId}){
 validateOptions({workspace,installationId});
 db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
 try{
  const r=receiptOf(db,workspace,installationId);
  if(!r){db.exec('ROLLBACK');return {status:'not_migrated',changed:false};}
  const receipt=JSON.parse(r.receipt),rows=db.prepare('SELECT seq,table_name,row_key,row_digest FROM discord_state_migration_row WHERE migration_id=? ORDER BY seq DESC').all(r.migration_id);
  for(const x of rows){
   const key=JSON.parse(x.row_key),now=select(db,x.table_name,key);
   if(!now)throw Error('migrated row missing: '+x.table_name);
   if(rowDigest(now)!==x.row_digest)throw Error('migrated row changed since migration: '+x.table_name+'; resolve before rollback');
  }
  // Work items created after the migration under a migrated project block the rollback through the foreign key.
  for(const x of rows)db.prepare('DELETE FROM '+x.table_name+' WHERE '+where(x.table_name)).run(...JSON.parse(x.row_key));
  db.prepare('DELETE FROM discord_state_migration_row WHERE migration_id=?').run(r.migration_id);
  db.prepare('DELETE FROM discord_state_migration WHERE migration_id=?').run(r.migration_id);
  if(db.prepare('PRAGMA foreign_key_check').get())throw Error('foreign key integrity failed');
  const after=tableDigests(db),drift=TOUCHED_TABLES.filter(n=>after[n].count!==receipt.preMigration[n].count||after[n].digest!==receipt.preMigration[n].digest);
  db.exec('COMMIT');
  return {status:'rolled_back',migrationId:r.migration_id,changed:true,removedRows:rows.length,identicalToPreMigration:drift.length===0,driftTables:drift};
 }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}
}
