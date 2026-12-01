import {createHash,randomUUID} from 'node:crypto';
import {DomainError,text} from './store.mjs';
import {WorkStore,projectData} from './work.mjs';
import {Staff} from './staff.mjs';
import {roleSlot} from './roster.mjs';

const fail=(status,message)=>{throw new DomainError(status,message);};
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const URL_PATTERN=/https?:\/\/[^\s<>"'`]+/giu;
const CONTEST_HOSTS=['allforyoung.com','linkareer.com','wevity.com','contestkorea.com','thinkcontest.com','all-con.co.kr','dacon.io','kcontest.org','prompt2026.sto.or.kr'];

function normalizeUrl(value){
 if(typeof value!=='string'||!value.trim()||value.length>2048)fail(400,'invalid source URL');
 const candidate=value.trim().replace(/[)\]}>.,!?;:]+$/u,'');
 let parsed;try{parsed=new URL(candidate);}catch{fail(400,'invalid source URL');}
 if(parsed.protocol!=='https:'||parsed.username||parsed.password)fail(400,'HTTPS source URL without credentials required');
 return {url:parsed.href,host:parsed.hostname.toLowerCase()};
}
function collectLinks(instruction,provided){
 if(!Array.isArray(provided)||provided.length>10)fail(400,'up to 10 explicit links required');
 const found=[...instruction.matchAll(URL_PATTERN)].map(x=>x[0]);
 const unique=new Map();
 for(const raw of [...found,...provided]){
  const parsed=normalizeUrl(raw);if(!unique.has(parsed.url))unique.set(parsed.url,parsed);
 }
 if(unique.size>10)fail(400,'up to 10 unique links required');
 return [...unique.values()];
}
function classify(instruction,links){
 const s=instruction.toLocaleLowerCase('ko-KR');
 if(/공모전|대회|해커톤|프롬프톤|프롬프트톤|경진대회|contest|hackathon|challenge/.test(s)||links.some(x=>CONTEST_HOSTS.some(h=>x.host===h||x.host.endsWith('.'+h))))return 'contest';
 if(/개발|구현|코드|프로그램|웹사이트|웹앱|앱 만들|오류 수정|버그|implement|build|refactor/.test(s))return 'development';
 if(/사업|창업|서비스 기획|사업 아이디어|고객|수익 모델|시장 진입/.test(s))return 'business';
 if(/조사|분석|리서치|자료 수집|시장 동향|논문|연구/.test(s)||links.length)return 'research';
 return 'internal';
}
function makeTitle(instruction,classification,links){
 const plain=instruction.replace(URL_PATTERN,' ').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim();
 if(plain)return plain.slice(0,180);
 const host=links[0]?.host??'미지정';
 return ({contest:'공모전 검토',development:'개발 요청',business:'사업 검토',research:'자료 조사',internal:'특별 지시'})[classification]+' · '+host;
}

const TASK_PLANS=Object.freeze({
 contest:[
  ['notice','공식 공고·첨부파일·수정 공지 수집','D-R002','주최기관 공식 원문과 첨부파일을 확보하고 게시·수정 시각 및 버전을 기록한다.','공식 출처 URL, 원문 스냅샷, 첨부 목록, 확인 시각, 변경 여부가 기록되어야 한다.',[]],
  ['eligibility','참가 자격·마감·제출 요건 검증','D-R004','공식 원문을 기준으로 참가 자격, 팀 구성, 접수 마감, 제출 형식, AI 활용 규정, 저작권·개인정보 조건을 확인한다.','각 요건에 원문 근거를 연결하고 불명확한 항목은 미확인으로 남긴다.',['notice']],
  ['organizer','주최기관·심사 기준·유사 수상 사례 조사','D-R005','주최기관의 목적, 심사위원·평가 기준, 과거 수상작과 공식 참고자료를 조사한다.','실제 확인한 출처와 사실·추론·가정을 구분한다.',['notice']],
  ['strategy','참가 적격성·수상 전략 및 프로젝트 방향 수립','D-R001','자격·평가 기준·팀 역량을 비교해 참가 여부와 차별화 전략을 제안한다.','대안, 위험, 근거, 미해결 질문을 포함한 기획안을 작성한다.',['eligibility','organizer']],
  ['production','제출물 유형별 제작 계획·일정·도구 분해','G-R001','문서, 발표자료, 영상, 시제품, 소스코드 등 실제 공고에서 요구하는 제출물 유형을 확인하고 제작 업무를 분해한다.','공고에서 확인된 제출물만 계획하고 각 산출물의 완료 기준·도구·내부 마감을 제안한다.',['strategy']],
  ['schedule','마감·본선·발표·이동 일정 관리안 작성','B-R006','접수, 결과 발표, 본선, 발표자료 제출, 현장 참석과 이동 일정을 구분해 관리안을 작성한다.','공식 확인 전 일정은 잠정으로 표시하고 달력 반영 후보를 제시한다.',['eligibility','production']],
  ['independent_review','공식 요건·출처·기획 독립 검수','J-R001','조사와 기획의 출처 정확성, 누락, 참가 적격성, 제출 요건 충족 여부를 독립적으로 점검한다.','작성자와 분리된 검수 근거 및 보완 항목을 남긴다.',['strategy','production','schedule']]
 ],
 development:[
  ['requirements','요구사항·사용자 시나리오 정리','H-R002','요청 원문을 기능·비기능 요구사항, 제약, 수락 조건으로 구조화한다.','추적 가능한 요구사항 목록과 미확인 질문을 작성한다.',[]],
  ['architecture','시스템 구조·데이터·보안 설계','H-R003','기존 코드와 환경을 확인한 뒤 구조, 데이터 흐름, 권한, 보안 경계를 설계한다.','변경 범위와 위험, 마이그레이션·롤백 계획을 포함한다.',['requirements']],
  ['implementation','구현 계획 및 코드 변경','H-R001','승인된 설계와 저장소 범위 안에서 구현 작업을 분해한다.','변경 파일, 테스트, 실행 방법, 롤백 기준을 명시한다.',['architecture']],
  ['testing','기능·회귀·실패 복구 테스트','J-R001','요구사항을 기준으로 단위·통합·브라우저 테스트와 실패 상황을 검증한다.','실행한 테스트와 결과를 증거로 남기고 미실행은 명시한다.',['implementation']],
  ['security','보안·권한·비용 영향 검토','N-R001','인증, 권한, 데이터 노출, 네트워크, 의존성 및 비용 영향을 점검한다.','재현 가능한 위험과 수정 우선순위를 보고한다.',['implementation']]
 ],
 research:[
  ['source_research','원문·공식 자료 수집 및 출처 등록','C-R001','제공된 링크를 출발점으로 공식 원문, 1차 자료, 최신 개정 및 독립 출처를 찾는다.','출처 URL, 게시·확인 시각, 원문 근거와 한계를 기록한다.',[]],
  ['analysis','자료 비교·사실 검증·핵심 분석','C-R002','서로 다른 출처를 비교하고 사실, 해석, 추론, 가정을 분리한다.','핵심 주장마다 근거를 연결하고 상충 자료를 표시한다.',['source_research']],
  ['review','조사 결과 독립 검수','J-R001','출처 신뢰도, 최신성, 누락, 인용 정확성 및 과장 여부를 점검한다.','검수 통과·보완 사유와 미확인 사항을 남긴다.',['analysis']]
 ],
 business:[
  ['market','시장·고객·문제 검증 조사','C-R002','목표 고객, 대체재, 시장 신호, 규제 및 실제 문제를 조사한다.','독립 출처와 관측 한계를 기록하고 수요를 검증했다고 과장하지 않는다.',[]],
  ['concept','서비스 가치·차별화·사업 모델 기획','F-R001','고객 문제와 근거를 연결해 서비스 대안과 수익·운영 모델을 제안한다.','대안 비교, 핵심 가정, 실패 조건을 명시한다.',['market']],
  ['plan','실행 로드맵·자원·비용 계획','B-R002','MVP, 기술·인력·비용·일정 및 검증 단계를 설계한다.','비용은 추정과 실제 지출을 구분하고 승인 없는 지출은 금지한다.',['concept']],
  ['review','사업 가설·근거 독립 검수','J-R001','시장 근거와 가정, 개인정보·저작권·보안 위험을 검토한다.','검수 결과와 추가 검증 항목을 기록한다.',['plan']]
 ],
 internal:[
  ['scope','지시 목적·범위·완료 기준 구조화','B-R006','창립자 지시를 목표, 범위, 우선순위, 의존성 및 완료 기준으로 정리한다.','원문을 보존하고 불명확한 필수 조건만 질문한다.',[]],
  ['administration','업무·일정·문서 관리 계획','B-R004','업무 책임, 내부 마감, 기록, 회의·결정 및 보고 형식을 정리한다.','담당 직무, 산출물, 검수 기준과 기록 위치를 명시한다.',['scope']],
  ['review','완료 기준·기록 독립 점검','J-R001','산출물과 근거가 지시의 완료 기준을 충족하는지 검토한다.','미완료 항목과 최종 승인 필요 여부를 구분한다.',['administration']]
 ]
});
const projectKind={contest:'contest',development:'development',research:'research',business:'business',internal:'internal'};
const statusLabel={plan_created:'업무 계획 생성',awaiting_official_review:'공식 공고 확인 대기',duplicate_review:'기존 프로젝트 중복 검토'};
function workOrderNo(now){
 const day=new Date(now+9*3600000).toISOString().slice(0,10).replaceAll('-','');
 return 'WO-'+day+'-'+randomUUID().slice(0,8).toUpperCase();
}
function taskRecord(spec,links){
 const slot=roleSlot(spec[2]);if(!slot)throw new Error('missing role slot '+spec[2]);
 const sourceNote=links.length?' 제공 링크: '+links.map(x=>x.url).join(' | '):'';
 return {key:spec[0],title:spec[1],department:slot.department,roleSlot:slot.id,alias:slot.alias,description:spec[3]+sourceNote,acceptance:spec[4],dependsOn:spec[5],taskId:null,assignmentStatus:'awaiting_assignment'};
}

export class SpecialInstructions{
 constructor(store,{clock=()=>Date.now()}={}){
  this.store=store;this.db=store.db;this.clock=clock;this.work=new WorkStore(store);this.staff=new Staff(store);
 }
 audit(p,instructionId,action,detail){
  this.db.prepare('INSERT INTO special_instruction_audit(workspace,instruction_id,actor,action,at,detail) VALUES(?,?,?,?,?,?)')
   .run(p.workspace,instructionId,p.id,action,this.clock(),JSON.stringify(detail));
 }
 row(p,instructionId){
  if(!id(instructionId))fail(400,'invalid special instruction id');
  const row=this.db.prepare('SELECT * FROM special_instruction WHERE workspace=? AND id=?').get(p.workspace,instructionId);
  if(!row)fail(404,'special instruction not found');return row;
 }
 publicRow(p,row,replayed=false){
  const plan=JSON.parse(row.plan_json),links=JSON.parse(row.source_urls);
  const actual=plan.tasks.filter(x=>x.taskId);
  const taskRows=actual.length?this.work.listTasks(p,row.project_id):[];
  const byId=new Map(taskRows.map(x=>[x.id,x]));
  const assignments=new Map(this.staff.assignmentCandidates(p).map(x=>[x.taskId,x]));
  const specByKey=new Map(plan.tasks.map(spec=>[spec.key,spec]));
  const tasks=plan.tasks.map(spec=>{
   const task=spec.taskId?byId.get(spec.taskId):null,assignment=spec.taskId?assignments.get(spec.taskId):null;
   const prerequisites=spec.dependsOn.map(key=>{
    const predecessor=specByKey.get(key),rowValue=predecessor?.taskId?byId.get(predecessor.taskId):null;
    return {key,taskId:predecessor?.taskId??null,title:predecessor?.title??key,status:rowValue?.status??'not_created'};
   });
   const dependenciesReady=prerequisites.every(x=>x.status==='completed');
   return {...spec,status:task?.status??(row.status==='duplicate_review'?'not_created_duplicate_check':'not_created'),version:task?.version??null,
    dependencyStatus:prerequisites.length?(dependenciesReady?'satisfied':'waiting'):'none',prerequisites,
    assignment:{employeeId:assignment?.employeeId??null,status:assignment?.status??'awaiting_qualified_employee_and_grant',
     reason:assignment?.reason??'현재 자격·업무 권한이 확인된 직원이 없어 직무 슬롯만 지정됨',
     candidateEmployeeIds:assignment?.candidateEmployeeIds??[],candidateCount:assignment?.candidateCount??0,executionAuthorized:false}};
  });
  return {id:row.id,workOrderNo:row.work_order_no,originalText:row.original_text,links,classification:row.classification,title:row.title,
   status:row.status,statusLabel:statusLabel[row.status]??row.status,projectId:row.project_id,plan:{...plan,tasks},createdAt:row.created_at,updatedAt:row.updated_at,
   replayed,modelCalled:false,executionAuthorized:false,externalAuthorized:false,additionalSpendKrw:0};
 }
 submit(p,input){
  p=this.store.require(p,'work:write');p=this.store.require(p,'work:read');
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['requestKey','instruction','links'].includes(k))||!id(input.requestKey))fail(400,'invalid special instruction fields');
  const raw=typeof input.instruction==='string'?input.instruction.trim():'';
  if(raw.length>8000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))fail(400,'instruction must be plain text up to 8000 characters');
  const links=collectLinks(raw,input.links??[]);
  if(!raw&&!links.length)fail(400,'instruction text or at least one HTTPS link required');
  const original=raw||'링크 자료를 조사하고 적합한 업무를 구성해 주세요.';
  const classification=classify(original,links),title=makeTitle(original,classification,links);
  const requestHash=sha(JSON.stringify({original,links:links.map(x=>x.url),classification}));
  return this.work.transaction(()=>{
   const old=this.db.prepare('SELECT * FROM special_instruction WHERE workspace=? AND actor=? AND request_key=?').get(p.workspace,p.id,input.requestKey);
   if(old){if(old.request_hash!==requestHash)fail(409,'request key already used with different instruction');return this.publicRow(p,old,true);}
   const idValue='SI-'+randomUUID(),now=this.clock(),plan=TASK_PLANS[classification].map((spec,index)=>({...taskRecord(spec,links),order:index+1}));
   const primaryUrl=links[0]?.url??null;
   const duplicate=primaryUrl?this.db.prepare('SELECT id,data FROM project WHERE workspace=? AND source_url=?').get(p.workspace,primaryUrl):null;
   let projectId,status;
   if(duplicate){
    projectId=duplicate.id;status='duplicate_review';
    for(const task of plan)task.assignmentStatus='not_created_duplicate_check';
   }else{
    const kind=projectKind[classification],department=plan[0].department;
    const note=('특별 지시 '+idValue+' · '+original+' · 제공 링크 '+links.length+'건').slice(0,1900);
    const data=projectData({title,kind,department,sourceUrl:primaryUrl,notes:note,status:'intake'});
    const project=this.work.insertProject(p,'PRJ-'+randomUUID(),data);projectId=project.id;
    for(const spec of plan)spec.taskId='TASK-'+randomUUID();
    const byKey=new Map(plan.map(spec=>[spec.key,spec]));
    for(const spec of plan){
     const predecessors=spec.dependsOn.map(key=>byKey.get(key));
     if(predecessors.some(x=>!x))fail(500,'invalid special instruction dependency plan');
     const ready=predecessors.length===0;
     const blockReason=ready?null:'선행 업무 완료 대기: '+predecessors.map(x=>x.title).join(', ');
     this.work.insertTask(p,spec.taskId,projectId,{
      title:spec.title,department:spec.department,roleSlot:spec.roleSlot,dueDay:null,
      description:(spec.description+' 링크 및 원문은 특별 지시 '+idValue+'에 보존됨.').slice(0,2900),
      acceptance:spec.acceptance,status:ready?'open':'blocked',blockReason,submittedBy:null,evidence:null,review:null
     });
     spec.assignmentStatus=ready?'awaiting_assignment':'blocked_by_dependencies';
    }
    status=classification==='contest'?'awaiting_official_review':'plan_created';
   }
   const order=workOrderNo(now),planJson={classification,projectKind:projectKind[classification],department:plan[0].department,
    tasks:plan,dependencyPlanStatus:'proposed_not_yet_approved',routing:'role_slot_then_current_qualified_employee_and_grant',
    sourceResearch:'pending',founderApprovalRequired:['external_submission','official_correspondence','publishing','payment','contract','permission_elevation'],
    executionAuthorized:false,externalAuthorized:false};
   this.db.prepare('INSERT INTO special_instruction(workspace,id,work_order_no,actor,request_key,request_hash,original_text,source_urls,classification,title,status,project_id,plan_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(p.workspace,idValue,order,p.id,input.requestKey,requestHash,original,JSON.stringify(links.map(x=>({url:x.url,host:x.host,source:'founder_supplied'}))),classification,title,status,projectId,JSON.stringify(planJson),now,now);
   this.audit(p,idValue,'received',{workOrderNo:order,classification,sourceCount:links.length,projectId,taskCount:status==='duplicate_review'?0:plan.length,status});
   return this.publicRow(p,this.row(p,idValue),false);
  });
 }
 list(p){
  p=this.store.require(p,'work:read');
  return this.db.prepare('SELECT * FROM special_instruction WHERE workspace=? ORDER BY created_at DESC,id DESC LIMIT 100').all(p.workspace).map(r=>this.publicRow(p,r));
 }
 inspect(p,instructionId){
  p=this.store.require(p,'work:read');return this.publicRow(p,this.row(p,instructionId));
 }
 history(p,instructionId){
  p=this.store.require(p,'work:read');const row=this.row(p,instructionId);
  return this.db.prepare('SELECT id,actor,action,at,detail FROM special_instruction_audit WHERE workspace=? AND instruction_id=? ORDER BY at DESC,id DESC LIMIT 100')
   .all(p.workspace,row.id).map(x=>({...x,detail:JSON.parse(x.detail)}));
 }
 reconcileReady(p,{limit=20}={}){
  p=this.store.require(p,'work:write');p=this.store.require(p,'work:read');
  if(!Number.isSafeInteger(limit)||limit<1||limit>50)fail(400,'bounded reconciliation required');
  // Only orders with a ready predecessor set are considered; waiting orders cannot starve the queue.
  const rows=this.db.prepare(`SELECT DISTINCT si.id,si.created_at FROM special_instruction si JOIN project pr ON pr.workspace=si.workspace AND pr.id=si.project_id JOIN json_each(si.plan_json,'$.tasks') spec JOIN task t ON t.workspace=si.workspace AND t.id=json_extract(spec.value,'$.taskId') WHERE si.workspace=? AND si.status<>'duplicate_review' AND json_extract(pr.data,'$.status') IN ('active','intake') AND t.status='blocked' AND json_array_length(json_extract(spec.value,'$.dependsOn'))>0 AND json_extract(t.data,'$.blockReason')=('선행 업무 완료 대기: '||(SELECT group_concat(json_extract(pred.value,'$.title'),', ') FROM json_each(spec.value,'$.dependsOn') dep JOIN json_each(si.plan_json,'$.tasks') pred ON json_extract(pred.value,'$.key')=dep.value)) AND NOT EXISTS(SELECT 1 FROM json_each(spec.value,'$.dependsOn') dep WHERE NOT EXISTS(SELECT 1 FROM json_each(si.plan_json,'$.tasks') pred JOIN task src ON src.workspace=si.workspace AND src.id=json_extract(pred.value,'$.taskId') AND src.project_id=si.project_id WHERE json_extract(pred.value,'$.key')=dep.value AND src.status='completed')) ORDER BY si.created_at,si.id LIMIT ?`).all(p.workspace,limit);
  let released=0;for(const row of rows)released+=this.reconcile(p,row.id).reconciliation.releasedTaskIds.length;
  return {ordersChecked:rows.length,dependenciesReleased:released,executionAuthorized:false};
 }
 reconcile(p,instructionId){
  p=this.store.require(p,'work:write');p=this.store.require(p,'work:read');
  const row=this.row(p,instructionId),plan=JSON.parse(row.plan_json);
  if(row.status==='duplicate_review')return {...this.publicRow(p,row),reconciliation:{releasedTaskIds:[],waitingTaskIds:[],status:'duplicate_review'}};
  const project=this.work.getProject(p,row.project_id);
  if(['on_hold','completed','cancelled'].includes(project.status))return {...this.publicRow(p,row),reconciliation:{releasedTaskIds:[],waitingTaskIds:[],status:'project_held'}};
  const tasks=this.work.listTasks(p,row.project_id),byId=new Map(tasks.map(x=>[x.id,x])),byKey=new Map(plan.tasks.map(x=>[x.key,x]));
  const releasedTaskIds=[],waitingTaskIds=[];
  for(const spec of plan.tasks){
   const task=spec.taskId?byId.get(spec.taskId):null;
   if(!task||task.status!=='blocked'||!spec.dependsOn.length)continue;
   const ready=spec.dependsOn.every(key=>{
    const predecessor=byKey.get(key),source=predecessor?.taskId?byId.get(predecessor.taskId):null;
    return source?.status==='completed';
   });
   const expected='선행 업무 완료 대기: '+spec.dependsOn.map(key=>byKey.get(key)?.title).join(', ');
   if(!ready||task.blockReason!==expected){waitingTaskIds.push(task.id);continue;}
   this.work.transition(p,task.id,{expectedVersion:task.version,status:'open',reason:''});
   releasedTaskIds.push(task.id);
  }
  this.audit(p,row.id,'dependencies_reconciled',{releasedTaskIds,waitingTaskIds,executionAuthorized:false});
  const current=this.row(p,row.id);
  return {...this.publicRow(p,current),reconciliation:{releasedTaskIds,waitingTaskIds,status:releasedTaskIds.length?'released':'waiting_or_current'}};
 }
}
