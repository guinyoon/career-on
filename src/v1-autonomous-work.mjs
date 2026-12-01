import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join,resolve} from 'node:path';
import {WorkStore,projectData} from './work.mjs';
import {roleSlot} from './roster.mjs';

const ROOT_MARKER='GUINYOON-V1-STAGING',ROOT_VALUE='guinyoon-v1-staging-v1';
const RADAR_MARKER='GUINYOON-OPPORTUNITY-RADAR',RADAR_VALUE='guinyoon-opportunity-radar-v1';
const SOURCE='https://trends.google.com/trending/rss?geo=KR';
const TASKS=Object.freeze([
 {key:'sources',title:'독립 출처 교차 검증',department:'C',roleSlot:'C-R001',dependsOn:[],
  description:'트렌드 신호를 출발점으로 공공기관·원문·독립적인 2차 출처를 추가 조사한다. 게시·수정 시각, 정의, 기간, 표본, 원문 근거와 반대 증거를 보존한다. Google Trends RSS는 단일 발견 신호일 뿐 시장 수요의 증거가 아니다. 사용자 접촉·인터뷰·설문은 별도 승인 전 금지한다.',
  acceptance:'서로 독립적인 출처 2개 이상, URL·발행기관·게시/갱신일·확인 시각·정확한 근거, 상충 자료와 미확인 항목이 기록되어야 한다. 출처 독립성이 확인되지 않으면 미확인으로 남긴다.'},
 {key:'signals',title:'트렌드 지속성·반대 신호 분석',department:'E',roleSlot:'E-R001',dependsOn:['sources'],
  description:'관측된 검색 신호의 반복성, 기간별 변화, 계절성, 플랫폼 편향과 대체 설명을 분석한다. 조회·검색량을 사용자 수요나 구매 의향으로 환산하지 않는다.',
  acceptance:'신호 관측 기간·스냅샷 수·한계, 반대 가설, 추가 관찰 기준과 중단 조건이 명시되어야 한다.'},
 {key:'problem',title:'문제·대체재·사업 가설 조사',department:'F',roleSlot:'F-R001',dependsOn:['sources','signals'],
  description:'반복되는 실제 문제인지, 현재 대체재와 우회 방법은 무엇인지, 비용·시간·접근성 측면의 공백이 있는지 조사한다. 인터뷰·고객 연락·설문은 별도 승인과 동의 계획 전 금지한다.',
  acceptance:'문제 가설, 대체재 비교, 문제 빈도·영향의 근거 수준, 공공 가치 또는 지불 의향의 미확인 항목, 검증 방법이 사실·가설로 구분되어야 한다.'},
 {key:'audit',title:'자율 시장조사 독립 검수',department:'J',roleSlot:'J-R001',dependsOn:['sources','signals','problem'],
  description:'조사 작성자와 분리하여 출처의 독립성·최신성·정확성, 반대 증거, 과장된 시장 규모·수요·매출 주장, 개인정보·저작권·접근성 위험을 검토한다.',
  acceptance:'PASS·FAIL·UNVERIFIED 판정과 근거, 수정 요청, 재검수 항목을 남긴다. 자기 검수는 금지한다.'}
]);
const check=(ok,message)=>{if(!ok)throw Error(message);};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(path,dir)=>{try{const s=lstatSync(path);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(path),path);}catch{return false;}};
const day=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const bucket=ms=>{const h=new Date(ms+9*3600000).getUTCHours(),start=Math.floor(h/6)*6;return String(start).padStart(2,'0')+'-'+String(start+6).padStart(2,'0');};
const clean=v=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
function readCandidate(root,folder,id,report){
 check(typeof id==='string'&&/^OPP-[A-F0-9]{16}$/.test(id),'invalid opportunity candidate id');
 const path=join(folder,id+'.json');check(ordinary(path,false)&&lstatSync(path).size<=65536,'bounded ordinary candidate file required');
 const candidate=JSON.parse(readFileSync(path,'utf8'));
 check(candidate.schemaVersion===1&&candidate.id===id&&candidate.status==='RESEARCH_CANDIDATE'&&candidate.decision==='HOLD','candidate decision must remain HOLD');
 check(candidate.day===report.day&&candidate.bucket===report.bucket&&candidate.source?.url===SOURCE&&candidate.source.rawDigest===report.sourceDigest&&candidate.source.sourceCount===1&&candidate.source.sourceIndependenceConfirmed===false,'candidate source lineage mismatch');
 check(candidate.claims?.problemObserved===false&&candidate.claims?.marketValidated===false&&candidate.claims?.willingnessToPayVerified===false&&candidate.authority?.modelCalled===false&&candidate.authority?.externalAuthorized===false&&candidate.authority?.taskGrantCreated===false&&candidate.authority?.additionalSpendAuthorizedKrw===0,'candidate authority or claim mismatch');
 return candidate;
}
function openWorkCounts(db,workspace){
 const founder=db.prepare("SELECT count(*) AS n FROM task t JOIN project p ON p.workspace=t.workspace AND p.id=t.project_id WHERE t.workspace=? AND t.status NOT IN ('completed','cancelled') AND instr(p.data,'AUTONOMOUS-OPPORTUNITY:')=0").get(workspace).n;
 const autonomous=db.prepare("SELECT count(DISTINCT p.id) AS n FROM project p JOIN task t ON t.workspace=p.workspace AND t.project_id=p.id WHERE p.workspace=? AND instr(p.data,'AUTONOMOUS-OPPORTUNITY:')>0 AND t.status NOT IN ('completed','cancelled')").get(workspace).n;
 return {founderOpenTasks:founder,openAutonomousProjects:autonomous};
}
function dependencyPlan(notes){
 const line=String(notes??'').split('\n').find(x=>x.startsWith('taskDependencies='));
 if(!line)return null;
 try{
  const plan=JSON.parse(line.slice('taskDependencies='.length)),keys=new Set();
  if(!Array.isArray(plan)||plan.length!==TASKS.length)return null;
  const ids=new Set();
  for(let i=0;i<plan.length;i++){
   const item=plan[i],expected=TASKS[i];
   if(!item||Object.keys(item).sort().join(',')!=='dependsOn,key,taskId'||item.key!==expected.key||keys.has(item.key)||typeof item.taskId!=='string'||!/^TASK-[0-9a-f-]{36}$/i.test(item.taskId)||ids.has(item.taskId)||!Array.isArray(item.dependsOn)||JSON.stringify(item.dependsOn)!==JSON.stringify(expected.dependsOn))return null;
   keys.add(item.key);ids.add(item.taskId);
  }
  return plan;
 }catch{return null;}
}
function reconcileAutonomousDependencies(work,store,principal,workspace){
 const projects=store.db.prepare("SELECT id,data FROM project WHERE workspace=? AND instr(data,'AUTONOMOUS-OPPORTUNITY:')>0 ORDER BY id").all(workspace),releasedTaskIds=[];
 for(const row of projects){
  const project=JSON.parse(row.data);if(project.kind!=='research'||project.status!=='active')continue;
  const plan=dependencyPlan(project.notes);if(!plan)continue;
  const byKey=new Map(plan.map(x=>[x.key,x])),tasks=work.listTasks(principal,row.id),byId=new Map(tasks.map(x=>[x.id,x]));
  for(const spec of plan){
   const task=byId.get(spec.taskId);if(!task||task.status!=='blocked'||!spec.dependsOn.length)continue;
   const ready=spec.dependsOn.every(key=>{const prerequisite=byKey.get(key),source=prerequisite?byId.get(prerequisite.taskId):null;return source?.status==='completed';});
   if(!ready)continue;
   const expected='선행 업무 완료 대기: '+spec.dependsOn.map(key=>TASKS.find(x=>x.key===key).title).join(', ');
   if(task.blockReason!==expected)continue;
   work.transition(principal,task.id,{expectedVersion:task.version,status:'open',reason:''});
   releasedTaskIds.push(task.id);
  }
 }
 return {releasedTaskIds,releasedCount:releasedTaskIds.length};
}
export function promoteV1AutonomousCandidates(store,principal,root,{workspace,clock=Date.now,maxProjects=2,maxNewPerCycle=2}={}){
 check(store?.db&&typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(workspace),'explicit staging workspace required');
 check(Number.isSafeInteger(maxProjects)&&maxProjects>=1&&maxProjects<=5&&Number.isSafeInteger(maxNewPerCycle)&&maxNewPerCycle>=1&&maxNewPerCycle<=3,'bounded autonomous WIP required');
 principal=store.require(principal,'work:read');principal=store.require(principal,'work:write');
 check(principal.workspace===workspace,'autonomous work principal workspace mismatch');
 for(const slot of ['C-R001','E-R001','F-R001','J-R001'])check(roleSlot(slot),'autonomous research role slot unavailable: '+slot);
 const base=resolve(root),rootMarker=join(base,ROOT_MARKER),radar=join(base,'opportunities'),radarMarker=join(radar,RADAR_MARKER);
 check(ordinary(base,true)&&ordinary(rootMarker,false)&&readFileSync(rootMarker,'utf8').trim()===ROOT_VALUE&&ordinary(radar,true)&&ordinary(radarMarker,false)&&readFileSync(radarMarker,'utf8').trim()===RADAR_VALUE,'isolated opportunity radar required');
 const now=clock();check(Number.isSafeInteger(now)&&now>0,'valid autonomous cycle clock required');
 const initialCounts=openWorkCounts(store.db,workspace);
 if(initialCounts.founderOpenTasks>0)return {status:'paused_for_founder_priority',...initialCounts,projectsCreated:0,tasksCreated:0,dependenciesReleased:0,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
 const work=new WorkStore(store),dependencyResult=reconcileAutonomousDependencies(work,store,principal,workspace);
 const folder=join(radar,day(now)+'-'+bucket(now)),reportPath=join(folder,'report.json');
 if(!ordinary(folder,true)||!ordinary(reportPath,false)||lstatSync(reportPath).size>65536)return {status:'no_current_opportunity_report',...openWorkCounts(store.db,workspace),projectsCreated:0,tasksCreated:0,dependenciesReleased:dependencyResult.releasedCount,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
 const report=JSON.parse(readFileSync(reportPath,'utf8'));
 check(report.day===day(now)&&report.bucket===bucket(now)&&report.sourceDigest&&report.modelCalled===false&&report.externalAuthorized===false&&report.marketValidated===false&&report.willingnessToPayVerified===false,'opportunity report evidence mismatch');
 const counts=openWorkCounts(store.db,workspace);
 if(counts.openAutonomousProjects>=maxProjects)return {status:'autonomous_wip_limit',...counts,projectsCreated:0,tasksCreated:0,dependenciesReleased:dependencyResult.releasedCount,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
 if(!Array.isArray(report.candidates)||report.candidates.length===0)return {status:'no_relevant_candidates',...counts,projectsCreated:0,tasksCreated:0,dependenciesReleased:dependencyResult.releasedCount,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
 const created=[];let tasksCreated=0;
 for(const entry of report.candidates.slice(0,10)){
  if(created.length>=Math.min(maxNewPerCycle,maxProjects-counts.openAutonomousProjects))break;
  const candidate=readCandidate(base,folder,entry.id,report),marker='AUTONOMOUS-OPPORTUNITY:'+candidate.id;
  if(store.db.prepare('SELECT 1 FROM project WHERE workspace=? AND instr(data,?)>0 LIMIT 1').get(workspace,marker))continue;
  const title=clean(candidate.signal?.title).slice(0,140);if(!title)continue;
  const question=clean(candidate.researchQuestion).slice(0,500)||'이 신호가 반복되는 실제 문제 또는 공공 가치와 연결되는가?';
  const taskPlan=TASKS.map(spec=>({...spec,taskId:'TASK-'+randomUUID()}));
  const dependencyMetadata=taskPlan.map(({key,taskId,dependsOn})=>({key,taskId,dependsOn}));
  const dependencyLine='taskDependencies='+JSON.stringify(dependencyMetadata);
  const notes=[marker,'origin=autonomous','source=Google Trends Korea public RSS','sourceDigest='+candidate.source.rawDigest,'sourceCount=1','sourceIndependenceConfirmed=false','marketValidated=false','willingnessToPayVerified=false','researchQuestion='+question,'requiredEvidence='+(candidate.requiredEvidence??[]).join(', '),'founderPriority=below_all_founder_directed_work'].join('\n').slice(0,1899-dependencyLine.length)+'\n'+dependencyLine;
  const outcome=work.transaction(()=>{
  principal=store.require(principal,'work:write');
  const current=openWorkCounts(store.db,workspace);
  if(current.founderOpenTasks>0||current.openAutonomousProjects>=maxProjects||store.db.prepare('SELECT 1 FROM project WHERE workspace=? AND instr(data,?)>0 LIMIT 1').get(workspace,marker))return null;
  const project=work.insertProject(principal,'PRJ-'+randomUUID(),projectData({title:'자율 시장조사: '+title,kind:'research',department:'C',sourceUrl:null,notes,duplicateCandidate:null,status:'active'}));
  let count=0;
  const byKey=new Map(taskPlan.map(x=>[x.key,x]));
  for(const spec of taskPlan){
   const prerequisites=spec.dependsOn.map(key=>byKey.get(key));
   if(prerequisites.some(x=>!x))throw Error('invalid autonomous dependency plan');
   const ready=prerequisites.length===0,blockReason=ready?null:'선행 업무 완료 대기: '+prerequisites.map(x=>x.title).join(', ');
   const task=work.insertTask(principal,spec.taskId,project.id,{
    title:spec.title+' · '+title.slice(0,75),department:spec.department,roleSlot:spec.roleSlot,dueDay:null,
    description:(marker+'\n조사 대상: '+title+'\n연구 질문: '+question+'\n발견 신호 출처: '+SOURCE+'\n원문 SHA-256: '+candidate.source.rawDigest+'\n'+spec.description).slice(0,2900),
    acceptance:spec.acceptance,status:ready?'open':'blocked',blockReason,submittedBy:null,evidence:null,review:null
   });
   if(task.id)count++;
  }
  return {candidateId:candidate.id,projectId:project.id,title:project.title,tasks:count,origin:'autonomous',executionAuthorized:false};
  });
  if(outcome){tasksCreated+=outcome.tasks;created.push(outcome);}
 }
 return {status:created.length?'autonomous_research_work_created':'no_new_candidates',...openWorkCounts(store.db,workspace),projectsCreated:created.length,tasksCreated,dependenciesReleased:dependencyResult.releasedCount,projects:created,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0,customerContactAuthorized:false,marketValidated:false,willingnessToPayVerified:false};
}
