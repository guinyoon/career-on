import {createHash} from 'node:crypto';
import {DomainError,text,day} from './store.mjs';
import {WorkStore} from './work.mjs';
import {buildJudgingSelfCheck} from './judging-self-check.mjs';
import {acceptedDevelopmentHandoff} from './development-workflow.mjs';
import {captureLineageValid} from './research-lineage.mjs';
import {officialResearchAccessComplete} from './official-source-access.mjs';
const fail=(status,message)=>{throw new DomainError(status,message);};
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const active=(db,w,id)=>!!db.prepare('SELECT 1 FROM principal WHERE workspace=? AND id=? AND active=1').get(w,id);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const checkKeys=['officialRequirements','eligibility','aiRules','deadline','submissionFormat'];
const outputKinds=['document','prototype','presentation','video','design','data'];
const pDigest=(project,version,body)=>sha(JSON.stringify([project,version,body]));
const briefKeys=['projectVersion','officialSourceIds','deadlineKst','eligibility','aiRules','submissionFormat','requirements','outputs','participationNotes','productionPolicy'];

function normalizeJudgingCriteria(criteria){
 if(!Array.isArray(criteria)||criteria.length>50)fail(400,'invalid judging criteria');
 return Array.from(criteria,entry=>{
  if(!exact(entry,['criterion','scoring','sourceRevision']))fail(400,'invalid judging criterion');
  const criterion=text(entry.criterion,200,'judging criterion');
  const scoring=text(entry.scoring,100,'judging scoring');
  const revision=entry.sourceRevision;
  if(revision===null){
   if(scoring!=='unknown')fail(400,'judging scoring requires a source revision');
   return {criterion,scoring,sourceRevision:null};
  }
  if(!exact(revision,['sourceId','digest'])||!id(revision.sourceId)||typeof revision.digest!=='string'||!/^[a-f0-9]{64}$/.test(revision.digest))fail(400,'invalid judging source revision');
  return {criterion,scoring,sourceRevision:{sourceId:revision.sourceId,digest:revision.digest}};
 });
}

function normalize(input){
 const keys=[...briefKeys];
 const hasDevelopmentHandoff=input&&Object.hasOwn(input,'developmentHandoff');
 if(hasDevelopmentHandoff)keys.push('developmentHandoff');
 const hasStageDueDays=input!=null&&Object.hasOwn(input,'stageDueDays');
 if(hasStageDueDays)keys.push('stageDueDays');
 const hasJudgingCriteria=input!=null&&Object.hasOwn(input,'judgingCriteria');
 if(hasJudgingCriteria)keys.push('judgingCriteria');
 if(!exact(input,keys)||!Number.isSafeInteger(input.projectVersion)||input.projectVersion<1||!Array.isArray(input.officialSourceIds)||input.officialSourceIds.length<1||input.officialSourceIds.length>5||new Set(input.officialSourceIds).size!==input.officialSourceIds.length||!input.officialSourceIds.every(id)||!Array.isArray(input.outputs)||!input.outputs.length||input.outputs.length>6||new Set(input.outputs).size!==input.outputs.length||!input.outputs.every(x=>outputKinds.includes(x)))fail(400,'invalid contest brief');
 if(typeof input.deadlineKst!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d\+09:00$/.test(input.deadlineKst))fail(400,'exact confirmed KST deadline required');
 const handoff=input.developmentHandoff;
 if(hasDevelopmentHandoff&&(!input.outputs.includes('prototype')||!exact(handoff,['projectId','digest'])||
   !id(handoff.projectId)||typeof handoff.digest!=='string'||!(/^[0-9a-f]{64}$/u.test(handoff.digest)))) {
  fail(400,'prototype handoff requires a development project and artifact digest');
 }
 const policy=input.productionPolicy;
 if(!exact(policy,['aiUse','deferredOutputs','notes'])||!['application_allowed','application_allowed_with_limits','unknown','application_prohibited'].includes(policy.aiUse)||!Array.isArray(policy.deferredOutputs)||policy.deferredOutputs.length>6||new Set(policy.deferredOutputs).size!==policy.deferredOutputs.length||!policy.deferredOutputs.every(x=>outputKinds.includes(x)&&!input.outputs.includes(x)))fail(400,'explicit production restrictions required; application and deferred outputs must be disjoint');
 const date=input.deadlineKst.slice(0,10);day(date);
 if(!Number.isFinite(Date.parse(input.deadlineKst)))fail(400,'invalid deadline');
 const body={projectVersion:input.projectVersion,officialSourceIds:[...input.officialSourceIds].sort(),deadlineKst:input.deadlineKst,eligibility:text(input.eligibility,1000,'eligibility'),aiRules:text(input.aiRules,1000,'AI rules'),submissionFormat:text(input.submissionFormat,2000,'submission format'),requirements:text(input.requirements,2000,'requirements'),outputs:[...input.outputs].sort(),participationNotes:text(input.participationNotes,2000,'participation / finals / travel notes'),productionPolicy:{aiUse:policy.aiUse,deferredOutputs:[...policy.deferredOutputs].sort(),notes:text(policy.notes,2000,'production restriction notes')},...(hasDevelopmentHandoff?{developmentHandoff:{projectId:handoff.projectId,digest:handoff.digest}}:{})};
 // Omitted criteria preserve the approval digest for existing briefs.
 if(hasJudgingCriteria)body.judgingCriteria=normalizeJudgingCriteria(input.judgingCriteria);
 // Optional internal milestones are approved as part of the immutable brief.
 if(hasStageDueDays)body.stageDueDays=normalizeStageDueDays(input.stageDueDays,body);
 return body;
}
const productionAllowed=b=>['application_allowed','application_allowed_with_limits'].includes(b.productionPolicy?.aiUse);
function sources(db,w,project,body,now){
 const result=[];
 for(const id of body.officialSourceIds){
  const s=db.prepare("SELECT s.*,r.actor AS reviewer,r.decision,r.checks,r.at AS reviewed_at FROM evidence_source s JOIN evidence_review r ON r.workspace=s.workspace AND r.source_id=s.id LEFT JOIN evidence_quarantine q ON q.workspace=s.workspace AND q.source_id=s.id WHERE s.workspace=? AND s.project_id=? AND s.id=? AND q.source_id IS NULL").get(w,project,id);
  if(!s||s.decision!=='PASS'||s.actor===s.reviewer||![s.actor,s.reviewer].every(x=>active(db,w,x))||s.observed_at>now||s.reviewed_at>now||sha(JSON.stringify([s.project_id,s.source_url,s.title,s.excerpt,s.observed_at,s.limitations]))!==s.digest||!['provenance','usageRights','privacy'].every(k=>JSON.parse(s.checks)[k]==='PASS')||!captureLineageValid(db,w,s,now))return null;
  result.push(s);
 }
 for(const {sourceRevision} of body.judgingCriteria??[]){
  if(sourceRevision&&!result.some(s=>s.id===sourceRevision.sourceId&&s.digest===sourceRevision.digest))return null;
 }
 return result;
}
export function contestStages(outputs){
 const list=[
  {stage:'research',role:'C-R004',title:'문제·사용자·기존 대안 자료조사',acceptance:'원문 근거와 반례, 문제 규모와 기존 대안 한계, 확인 불가 항목을 기록. 사실과 추정을 분리.',depends:[]},
  {stage:'plan',role:'D-R008',title:'주제·문제·해결책 및 검증 계획',acceptance:'문제-원인-해결-산출물-검증 논리 및 대안 비교, 창립자 기획 승인 기록 확인. 승인 없이 중대한 방향 변경 금지.',depends:['research']}
 ];
 const outputMap={document:['D-R013','제안서·신청서 원고','공식 문항·서식·분량 충족, 주장별 근거 및 한계.'],prototype:['H-R002','프로토타입 설계·개발','구현 및 테스트 증거, 재현 방법, 실제 기능과 모의 기능 구분.'],presentation:['D-R010','발표·시연 및 Q&A','공식 시간·형식, 시연 실패 대안 및 질문 근거.'],video:['G-R012','영상 제작','공식 길이·해상도·파일 형식, 저작권·자막 및 재생 검수.'],design:['G-R010','디자인 산출물 제작','공식 규격·해상도·원본 및 가독성 검수, 권리 확인.'],data:['H-R016','데이터 분석·재현 산출물','원본 출처·전처리·검증·재현 절차 및 데이터 권리 확인.']};
 for(const kind of [...outputs].sort()){const [role,title,acceptance]=outputMap[kind];list.push({stage:'output-'+kind,role,title,acceptance,depends:['plan']});}
 list.push({stage:'audit',role:'J-R005',title:'독립 사실·논리·산출물 검수',acceptance:'공식 요건 전수 대조, 오류·반례·제약·저작권 및 테스트 증거. 실제 제출 승인 아님.',depends:outputs.map(x=>'output-'+x).sort()});
 list.push({stage:'package',role:'D-R012',title:'원본 양식·렌더·제출 패키지 최종 검수',acceptance:'실제 파일 목록, 원본 서식, 페이지·용량·재생/열기 확인, 미확인 개인정보·서명·필수 첨부 요청. 제출은 별도 창립자 승인 필요.',depends:['audit']});
 return list;
}
const stageDueDay=(brief,stage)=>brief.stageDueDays?.[stage]??brief.deadlineKst.slice(0,10);
function normalizeStageDueDays(value,brief){
 const stages=contestStages(brief.outputs),known=new Set(stages.map(s=>s.stage));
 if(!value||typeof value!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Object.keys(value).some(k=>!known.has(k)))fail(400,'invalid stage due days');
 const result={};
 for(const {stage} of stages){
  if(Object.hasOwn(value,stage)){
   const due=day(value[stage]);
   if(due>brief.deadlineKst.slice(0,10))fail(400,'stage due day exceeds official deadline');
   result[stage]=due;
  }
 }
 const configured={...brief,stageDueDays:result};
 if(stages.some(s=>s.depends.some(p=>stageDueDay(configured,p)>stageDueDay(configured,s.stage))))fail(400,'stage due days reverse dependency order');
 return result;
}
const stageId=(project,version,stage)=>'CST-'+sha(JSON.stringify([project,version,stage])).slice(0,36);
function currentBrief(db,w,project,version,now,{allowElapsed=false}={}){
 const p=db.prepare('SELECT * FROM project WHERE workspace=? AND id=?').get(w,project);
 if(!p||p.version!==version)return null;
 const pd=JSON.parse(p.data);if(pd.kind!=='contest'||pd.status!=='active'||pd.duplicateCandidate)return null;
 const r=db.prepare('SELECT b.*,a.actor AS approver,a.digest AS approval_digest FROM contest_brief b JOIN contest_brief_approval a ON a.workspace=b.workspace AND a.project_id=b.project_id AND a.project_version=b.project_version WHERE b.workspace=? AND b.project_id=? AND b.project_version=?').get(w,project,version);
 if(!r||r.actor===r.approver||![r.actor,r.approver].every(x=>active(db,w,x))||r.digest!==r.approval_digest||pDigest(project,version,r.body)!==r.digest)return null;
 try{const b=JSON.parse(r.body);if(JSON.stringify(normalize(b))!==r.body||!productionAllowed(b)||(!allowElapsed&&Date.parse(b.deadlineKst)<=now))return null;
 const s=sources(db,w,project,b,now);if(!s||s.some(x=>[x.actor,x.reviewer].includes(r.approver)))return null;
 return {row:r,body:b,sources:s,stages:contestStages(b.outputs)};
 }catch{return null;}
}
// Read-only F-4 projection. Execution keeps the original currentBrief gate.
// Unapproved/unknown/prohibited policies are not promoted into trusted rules.
export function contestAiUsageEvidenceContext(db, workspace, projectId, now) {
 const project=db.prepare('SELECT version FROM project WHERE workspace=? AND id=?').get(workspace,projectId);
 if(!project)return {state:'unavailable',scope:'application_assistance'};
 const brief=currentBrief(db,workspace,projectId,project.version,now,{allowElapsed:true});
 if(!brief)return {state:'unavailable',scope:'application_assistance'};
 return {
  state:'current_approved',scope:'application_assistance',projectVersion:project.version,
  briefDigest:brief.row.digest,aiRules:brief.body.aiRules,
  applicationAiUse:brief.body.productionPolicy.aiUse,notes:brief.body.productionPolicy.notes,
  sourceReferences:brief.sources.map(source=>({sourceId:source.id,digest:source.digest,sourceUrl:source.source_url})),
  deadlineElapsed:Date.parse(brief.body.deadlineKst)<=now,
  officialFactsVerifiedBySystem:false,
 };
}

// Calendar projection only: elapsed deadlines remain visible while the same brief is current.
// Never relax the execution gate or mutate independently entered calendar records.
export function contestCalendarProjection(db,w,month,now){
 const rows=db.prepare("SELECT p.id,p.version,p.data FROM project p JOIN contest_brief_approval a ON a.workspace=p.workspace AND a.project_id=p.id AND a.project_version=p.version WHERE p.workspace=? AND json_extract(p.data,'$.kind')='contest' AND json_extract(p.data,'$.status')='active' ORDER BY p.id").all(w);
 const events=[],supersededProjects=[];
 for(const p of rows){
  const b=currentBrief(db,w,p.id,p.version,now,{allowElapsed:true});if(!b)continue;
  const date=b.body.deadlineKst.slice(0,10),instant=new Date(b.body.deadlineKst).toISOString();
  supersededProjects.push(p.id);
  if(date.slice(0,7)!==month)continue;
  const evidence=b.sources.map(s=>({sourceId:s.id,sourceUrl:s.source_url,digest:s.digest}));
  events.push({id:'CBR-'+sha(JSON.stringify([p.id,p.version,b.row.digest])).slice(0,36),projectId:p.id,version:p.version,title:JSON.parse(p.data).title,kind:'application_deadline',dateKind:'time',start:instant,end:instant,startDay:date,endDay:date,sourceType:'official',sourceUrl:evidence.length===1?evidence[0].sourceUrl:null,condition:'none',attendance:'not_required',status:'confirmed',origin:'contest_brief',briefDigest:b.row.digest,sourceReferences:evidence,deadlineElapsed:Date.parse(instant)<=now,officialFactsVerifiedBySystem:false,submissionAuthorized:false});
 }
 return {events,supersededProjects};
}
export function acceptedStage(db,w,project,version,taskId){
 const a=db.prepare("SELECT a.id AS artifact_id,a.run_id,a.generation,a.body,a.digest,a.created_by,r.actor AS reviewer,r.checks,d.actor AS approver,d.digest AS accepted_digest,t.data,t.version,a.task_version FROM task t JOIN draft_artifact a ON a.workspace=t.workspace AND a.task_id=t.id JOIN artifact_context c ON c.workspace=a.workspace AND c.artifact_id=a.id AND c.project_version=? JOIN artifact_review r ON r.workspace=a.workspace AND r.artifact_id=a.id AND r.decision='PASS' JOIN artifact_decision d ON d.workspace=a.workspace AND d.artifact_id=a.id AND d.task_version=t.version AND d.decision='accept' LEFT JOIN knowledge_quarantine q ON q.workspace=a.workspace AND q.artifact_id=a.id WHERE t.workspace=? AND t.project_id=? AND t.id=? AND t.status='completed' AND q.artifact_id IS NULL").get(version,w,project,taskId);
 return a&&a.version===a.task_version+1&&sha(a.body)===a.digest&&a.accepted_digest===a.digest&&JSON.parse(a.data).evidence==='artifact:'+a.artifact_id+' sha256:'+a.digest&&new Set([a.created_by,a.reviewer,a.approver]).size===3&&[a.reviewer,a.approver].every(x=>active(db,w,x))&&['acceptance','evidence','safety'].every(k=>JSON.parse(a.checks)[k]==='PASS')?a:null;
}
function prototypeHandoff(db, workspace, {developmentHandoff}) {
 return developmentHandoff&&acceptedDevelopmentHandoff(db,workspace,developmentHandoff.projectId,developmentHandoff.digest);
}
export function contestStageGate(db,w,taskId,now){
 const row=db.prepare('SELECT * FROM contest_stage WHERE workspace=? AND task_id=?').get(w,taskId);if(!row)return null;
 const b=currentBrief(db,w,row.project_id,row.project_version,now);
 if(!b||taskId!==stageId(row.project_id,row.project_version,row.stage))return false;
 const s=b.stages.find(x=>x.stage===row.stage);if(!s)return false;
 const handoffReady=stage=>stage!=='output-prototype'||!b.body.developmentHandoff||Boolean(prototypeHandoff(db,w,b.body));
 if(!handoffReady(row.stage))return false;
 const t=db.prepare('SELECT project_id,data FROM task WHERE workspace=? AND id=?').get(w,taskId);
 if(!t||t.project_id!==row.project_id)return false;
 const td=JSON.parse(t.data);if(td.roleSlot!==s.role||td.title!==s.title||td.acceptance!==s.acceptance||td.dueDay!==stageDueDay(b.body,row.stage))return false;
 const seen=new Set();
 function ok(stage){
  if(seen.has(stage))return true;seen.add(stage);
  const node=b.stages.find(x=>x.stage===stage),tid=stageId(row.project_id,row.project_version,stage);
  const binding=db.prepare('SELECT 1 FROM contest_stage WHERE workspace=? AND task_id=? AND project_id=? AND project_version=? AND stage=?').get(w,tid,row.project_id,row.project_version,stage);
   const a=acceptedStage(db,w,row.project_id,row.project_version,tid);
  if(!node||!binding||!a||!handoffReady(stage))return false;
  if(stage==='research'&&!officialResearchAccessComplete(db,w,a.run_id,a.generation,tid,a.created_by,now,{historical:true}))return false;
  if(stage==='plan'){
   const r=db.prepare('SELECT * FROM contest_plan_release WHERE workspace=? AND project_id=? AND project_version=?').get(w,row.project_id,row.project_version);
   if(!r||!active(db,w,r.actor)||[a.created_by,a.reviewer].includes(r.actor)||r.artifact_id!==a.artifact_id||r.digest!==a.digest)return false;
  }
  return node.depends.every(ok);
 }
 return s.depends.every(ok);
}
// Scope-bound handoff metadata and direct predecessor records only. Never fetch raw source excerpts.
export function contestStageContext(db,w,taskId,now){
 const row=db.prepare('SELECT * FROM contest_stage WHERE workspace=? AND task_id=?').get(w,taskId);if(!row)return null;
 if(contestStageGate(db,w,taskId,now)!==true)fail(409,'contest stage context no longer current');
 const b=currentBrief(db,w,row.project_id,row.project_version,now),s=b.stages.find(x=>x.stage===row.stage);
 const predecessors=s.depends.map(stage=>{
  const id=stageId(row.project_id,row.project_version,stage),a=acceptedStage(db,w,row.project_id,row.project_version,id);
  if(!a)fail(409,'predecessor no longer current');
  return {stage,taskId:id,artifactId:a.artifact_id,digest:a.digest,body:a.body};
 });
 const developmentHandoff=row.stage==='output-prototype'?prototypeHandoff(db,w,b.body):null;
 return {kind:'contest',projectId:row.project_id,projectVersion:row.project_version,stage:row.stage,briefDigest:b.row.digest,brief:b.body,predecessors,
  ...(developmentHandoff?{developmentHandoff}:{}),officialFactsVerifiedBySystem:false};
}
export class ContestWorkflow{
 constructor(store,{clock=Date.now}={}){this.store=store;this.db=store.db;this.clock=clock;this.work=new WorkStore(store);}
 propose(p,project,input){
  p=this.store.require(p,'workflow:configure');project=text(project,80,'project id');const b=normalize(input);
  return this.work.transaction(()=>{
   const row=this.db.prepare('SELECT * FROM project WHERE workspace=? AND id=?').get(p.workspace,project);
   if(!row)fail(404,'project not found');
   const pd=JSON.parse(row.data),now=this.clock();
   if(b.developmentHandoff&&!prototypeHandoff(this.db,p.workspace,b))fail(409,'current accepted development handoff required');
   if(row.version!==b.projectVersion||pd.kind!=='contest'||pd.status!=='active'||pd.duplicateCandidate||Date.parse(b.deadlineKst)<=now)fail(409,'active current nonduplicate contest and future confirmed deadline required');
   if(!sources(this.db,p.workspace,project,b,now))fail(409,'current independently reviewed official source records required');
   if(this.db.prepare('SELECT 1 FROM contest_brief WHERE workspace=? AND project_id=? AND project_version=?').get(p.workspace,project,row.version))fail(409,'immutable contest brief');
   const body=JSON.stringify(b),digest=pDigest(project,row.version,body);
   this.db.prepare('INSERT INTO contest_brief VALUES(?,?,?,?,?,?,?)').run(p.workspace,project,row.version,body,digest,p.id,now);
   return {projectId:project,projectVersion:row.version,digest,approved:false,stages:productionAllowed(b)?contestStages(b.outputs):[],productionBlocked:!productionAllowed(b),deferredOutputs:b.productionPolicy.deferredOutputs,submissionAuthorized:false};
  });
 }
 approve(p,project,input){
  p=this.store.require(p,'workflow:approve');this.store.require(p,'work:write');project=text(project,80,'project id');
  if(!exact(input,['projectVersion','digest','checks','reason'])||!Number.isSafeInteger(input.projectVersion)||!exact(input.checks,checkKeys)||!checkKeys.every(k=>input.checks[k]==='PASS'))fail(400,'all independent brief checks must pass');
  const reason=text(input.reason,2000,'reason');
  return this.work.transaction(()=>{
   const w=p.workspace,r=this.db.prepare('SELECT * FROM contest_brief WHERE workspace=? AND project_id=? AND project_version=?').get(w,project,input.projectVersion);
   if(!r||!active(this.db,w,r.actor)||r.digest!==input.digest||pDigest(project,r.project_version,r.body)!==r.digest)fail(409,'current brief required');
   if(r.actor===p.id)fail(403,'independent brief approval required');
   const b=normalize(JSON.parse(r.body)),s=sources(this.db,w,project,b,this.clock());
   if(!productionAllowed(b))fail(409,'application AI assistance not established; no production authorized');
   if(!s)fail(409,'current source records required');
   if(s.some(x=>[x.actor,x.reviewer].includes(p.id)))fail(403,'independent official requirements approver required');
   if(this.db.prepare('SELECT 1 FROM contest_brief_approval WHERE workspace=? AND project_id=? AND project_version=?').get(w,project,r.project_version))fail(409,'immutable brief approval');
   this.db.prepare('INSERT INTO contest_brief_approval VALUES(?,?,?,?,?,?,?)').run(w,project,r.project_version,p.id,r.digest,reason,this.clock());
   const current=currentBrief(this.db,w,project,r.project_version,this.clock());if(!current)fail(409,'brief no longer current');
   const tasks=current.stages.map(s=>{
    const id=stageId(project,r.project_version,s.stage);
    const task=this.work.insertTask(p,id,project,{title:s.title,department:s.role[0],roleSlot:s.role,dueDay:stageDueDay(b,s.stage),description:'공식 요건과 승인된 공모전 계획에 따른 단계: '+s.stage,acceptance:s.acceptance,status:'open',blockReason:null,submittedBy:null,evidence:null,review:null});
    this.db.prepare('INSERT INTO contest_stage VALUES(?,?,?,?,?)').run(w,id,project,r.project_version,s.stage);
    return {id:task.id,stage:s.stage,role:s.role,depends:s.depends};
   });
   return {projectId:project,projectVersion:r.project_version,approved:true,tasks,deferredOutputs:b.productionPolicy.deferredOutputs,submissionAuthorized:false,externalAuthorized:false};
  });
 }
 releasePlan(p,project,input){
  p=this.store.require(p,'contest:release-plan');project=text(project,80,'project id');
  if(!exact(input,['projectVersion','artifactId','digest','reason'])||!Number.isSafeInteger(input.projectVersion)||!id(input.artifactId))fail(400,'exact accepted plan required');
  const reason=text(input.reason,2000,'release reason');
  return this.work.transaction(()=>{
   const w=p.workspace,b=currentBrief(this.db,w,project,input.projectVersion,this.clock()),tid=stageId(project,input.projectVersion,'plan');
   const a=acceptedStage(this.db,w,project,input.projectVersion,tid);
   if(!b||!a||a.artifact_id!==input.artifactId||a.digest!==input.digest||contestStageGate(this.db,w,tid,this.clock())!==true)fail(409,'current accepted plan required');
   if([a.created_by,a.reviewer].includes(p.id))fail(403,'independent authorized plan release required');
   if(this.db.prepare('SELECT 1 FROM contest_plan_release WHERE workspace=? AND project_id=? AND project_version=?').get(w,project,input.projectVersion))fail(409,'immutable plan release');
   this.db.prepare('INSERT INTO contest_plan_release VALUES(?,?,?,?,?,?,?,?)').run(w,project,input.projectVersion,a.artifact_id,a.digest,p.id,reason,this.clock());
   return {projectId:project,projectVersion:input.projectVersion,planReleased:true,submissionAuthorized:false,externalAuthorized:false};
  });
 }
 judgingSelfCheck(p, project, input){
  p=this.store.require(p,'work:read');
  const version=this.work.row(p,'project',project).version;
  const now=this.clock();
  const approved=currentBrief(this.db,p.workspace,project,version,now);
  if(!approved)fail(409,'current independently approved contest brief required');
  const findEvidence=(id,digest)=>{
   for(const {stage} of approved.stages){
    if(stage!=='plan'&&!stage.startsWith('output-'))continue;
    const taskId=stageId(project,version,stage);
    const artifact=acceptedStage(this.db,p.workspace,project,version,taskId);
    if(artifact?.artifact_id===id&&artifact.digest===digest&&contestStageGate(this.db,p.workspace,taskId,now)===true){
     return {artifactId:id,digest,stage};
    }
   }
   return null;
  };
  return buildJudgingSelfCheck({projectId:project,projectVersion:version,briefDigest:approved.row.digest,
   criteria:approved.body.judgingCriteria??[],sources:approved.sources,findEvidence},input);
 }
 list(p,project){
  p=this.store.require(p,'work:read');project=text(project,80,'project id');this.work.row(p,'project',project);
  const w=p.workspace,rows=this.db.prepare('SELECT b.*,a.actor AS approver FROM contest_brief b LEFT JOIN contest_brief_approval a ON a.workspace=b.workspace AND a.project_id=b.project_id AND a.project_version=b.project_version WHERE b.workspace=? AND b.project_id=? ORDER BY b.project_version DESC LIMIT 20').all(w,project);
  return {briefs:rows.map(r=>({projectVersion:r.project_version,digest:r.digest,body:JSON.parse(r.body),approved:!!r.approver,current:!!currentBrief(this.db,w,project,r.project_version,this.clock()),tasks:this.db.prepare('SELECT s.stage,s.task_id,t.status FROM contest_stage s JOIN task t ON t.workspace=s.workspace AND t.id=s.task_id WHERE s.workspace=? AND s.project_id=? AND s.project_version=? ORDER BY s.stage').all(w,project,r.project_version).map(t=>({...t,prerequisitesReady:contestStageGate(this.db,w,t.task_id,this.clock())===true}))})),submissionAuthorized:false,officialFactsVerifiedBySystem:false};
 }
}
