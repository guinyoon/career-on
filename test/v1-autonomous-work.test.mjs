import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,unlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {Staff} from '../src/staff.mjs';
import {promoteV1AutonomousCandidates} from '../src/v1-autonomous-work.mjs';

const SOURCE='https://trends.google.com/trending/rss?geo=KR';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-autonomous-work-')),now=Date.parse('2026-11-29T14:00:00Z'),day=new Date(now+9*3600000).toISOString().slice(0,10),hour=new Date(now+9*3600000).getUTCHours(),start=Math.floor(hour/6)*6,bucket=String(start).padStart(2,'0')+'-'+String(start+6).padStart(2,'0');
 const radar=join(root,'opportunities'),folder=join(radar,day+'-'+bucket);mkdirSync(radar);mkdirSync(folder);
 writeFileSync(join(root,'GUINYOON-V1-STAGING'),'guinyoon-v1-staging-v1\n');
 writeFileSync(join(radar,'GUINYOON-OPPORTUNITY-RADAR'),'guinyoon-opportunity-radar-v1\n');
 const id='OPP-0123456789ABCDEF',sourceDigest='a'.repeat(64);
 const candidate={schemaVersion:1,id,createdAt:new Date(now).toISOString(),day,bucket,status:'RESEARCH_CANDIDATE',decision:'HOLD',
  source:{kind:'google_trends_public_rss',url:SOURCE,rawDigest:sourceDigest,sourceCount:1,sourceIndependenceConfirmed:false},
  signal:{title:'AI customer support automation',tags:['ai'],relevanceScore:70,companyRelevance:'high',departmentHints:['C','E','F'],approxTraffic:'1000+',priorSnapshotCount:0},
  researchQuestion:'반복적인 고객지원 문제를 해결할 수 있는가?',requiredEvidence:['independent_source_corroboration'],
  claims:{problemObserved:false,marketValidated:false,willingnessToPayVerified:false,causalEffectVerified:false,officialFactsVerifiedBySystem:false},
  authority:{projectCreated:false,taskCreated:false,taskGrantCreated:false,customerContactAuthorized:false,externalAuthorized:false,submissionAuthorized:false,productionAuthorized:false,modelCalled:false,additionalSpendAuthorizedKrw:0},nextStep:'독립 출처 조사'};
 const report={day,bucket,sourceDigest,sourceCount:1,status:'candidates_created',candidates:[{id,title:candidate.signal.title,relevance:'high',departments:['C','E','F']}],
  marketValidated:false,willingnessToPayVerified:false,modelCalled:false,externalAuthorized:false};
 writeFileSync(join(folder,id+'.json'),JSON.stringify(candidate));writeFileSync(join(folder,'report.json'),JSON.stringify(report));
 const store=new Store(join(root,'db'),{initialize:true}),token=store.provision({id:'autonomous-founder',workspace:'A',scopes:['work:read','work:write']}),principal=store.authenticate(token),reviewerToken=store.provision({id:'autonomous-reviewer',workspace:'A',scopes:['work:review']}),reviewer=store.authenticate(reviewerToken);
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 return {root,now,store,principal,reviewer,work:new WorkStore(store),folder};
}
test('idle opportunity candidate becomes an auditable autonomous research project with bounded role tasks',t=>{
 const {root,now,store,principal,work}=fixture(t);
 const result=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now});
 assert.equal(result.status,'autonomous_research_work_created');assert.equal(result.projectsCreated,1);assert.equal(result.tasksCreated,4);
 assert.equal(result.openAutonomousProjects,1);assert.equal(result.founderOpenTasks,0);
 const projects=work.listProjects(principal);assert.equal(projects.length,1);
 const project=projects[0];assert.equal(project.kind,'research');assert.equal(project.status,'active');assert.match(project.notes,/origin=autonomous/);assert.match(project.notes,/marketValidated=false/);
 const tasks=work.listTasks(principal,project.id);assert.equal(tasks.length,4);
 assert.deepEqual(tasks.map(x=>x.roleSlot).sort(),['C-R001','E-R001','F-R001','J-R001']);
 const dependencyLine=project.notes.split(String.fromCharCode(10)).find(x=>x.startsWith('taskDependencies=')),plan=JSON.parse(dependencyLine.slice('taskDependencies='.length)),byTaskId=new Map(tasks.map(x=>[x.id,x]));
 assert.equal(plan.length,4);assert.deepEqual(plan.map(x=>byTaskId.get(x.taskId).roleSlot),['C-R001','E-R001','F-R001','J-R001']);assert.equal(byTaskId.get(plan[0].taskId).status,'open');assert.ok(plan.slice(1).every(x=>byTaskId.get(x.taskId).status==='blocked'&&byTaskId.get(x.taskId).blockReason));assert.ok(tasks.every(x=>x.dueDay===null));
 assert.ok(new Staff(store).assignmentCandidates(principal).every(x=>x.employeeId===null&&x.executionAuthorized===false));
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM task_grant').get().n,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
 assert.equal(result.marketValidated,false);assert.equal(result.externalAuthorized,false);assert.equal(result.additionalSpendAuthorizedKrw,0);
});
test('founder-directed backlog pauses autonomous promotion before report availability is checked',t=>{
 const {root,now,store,principal,work,folder}=fixture(t);
 const p=work.createProject(principal,{requestKey:'founder-no-report',project:{title:'Founder priority',kind:'internal',department:'B',sourceUrl:null,notes:'directed work',duplicateCandidate:null,status:'active'}});
 work.createTask(principal,p.id,{requestKey:'founder-no-report-task',task:{title:'Finish founder work',department:'B',roleSlot:'B-R001',dueDay:null,description:'Founder-directed task',acceptance:'Complete the task.'}});
 unlinkSync(join(folder,'report.json'));
 const result=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now});
 assert.equal(result.status,'paused_for_founder_priority');assert.equal(result.founderOpenTasks,1);assert.equal(result.openAutonomousProjects,0);assert.equal(result.projectsCreated,0);
});

test('founder-directed open work blocks autonomous project creation',t=>{
 const {root,now,store,principal,work}=fixture(t);
 const p=work.createProject(principal,{requestKey:'founder-project',project:{title:'Founder project',kind:'internal',department:'B',sourceUrl:null,notes:'founder instruction',duplicateCandidate:null,status:'active'}});
 work.createTask(principal,p.id,{requestKey:'founder-task',task:{title:'Founder task',department:'B',roleSlot:'B-R001',dueDay:null,description:'Founder directed task',acceptance:'Complete the requested work.'}});
 const result=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now});
 assert.equal(result.status,'paused_for_founder_priority');assert.equal(result.founderOpenTasks,1);assert.equal(result.projectsCreated,0);
 assert.equal(work.listProjects(principal).length,1);assert.equal(work.listTasks(principal,p.id).length,1);
});
test('autonomous WIP cap and duplicate candidate detection prevent backlog inflation',t=>{
 const {root,now,store,principal,work}=fixture(t);
 const first=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now,maxProjects:1});
 assert.equal(first.projectsCreated,1);
 const second=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now,maxProjects:1});
 assert.equal(second.status,'autonomous_wip_limit');assert.equal(second.projectsCreated,0);
 assert.equal(work.listProjects(principal).length,1);assert.equal(work.listTasks(principal,work.listProjects(principal)[0].id).length,4);
});


function completeReviewedTask(work,principal,reviewer,taskId){
 const task=work.listTasks(principal,work.db.prepare('SELECT project_id FROM task WHERE workspace=? AND id=?').get(principal.workspace,taskId).project_id).find(x=>x.id===taskId);
 const started=work.transition(principal,taskId,{expectedVersion:task.version,status:'in_progress',reason:''});
 const submitted=work.transition(principal,taskId,{expectedVersion:started.version,status:'in_review',evidence:'공식 근거와 확인 시각을 포함한 독립 검수 가능 초안'});
 return work.review(reviewer,taskId,{expectedVersion:submitted.version,decision:'pass',reason:'독립 검수 통과'});
}
test('autonomous market research releases dependent tasks only after predecessor review',t=>{
 const {root,now,store,principal,reviewer,work}=fixture(t);
 const first=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now});
 const project=work.listProjects(principal)[0],line=project.notes.split(String.fromCharCode(10)).find(x=>x.startsWith('taskDependencies='));
 const plan=JSON.parse(line.slice('taskDependencies='.length)),tasks=()=>new Map(work.listTasks(principal,project.id).map(x=>[x.id,x]));
 assert.equal(tasks().get(plan[0].taskId).status,'open');
 assert.equal(tasks().get(plan[1].taskId).status,'blocked');
 completeReviewedTask(work,principal,reviewer,plan[0].taskId);
 const second=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now});
 assert.equal(second.dependenciesReleased,1);assert.equal(tasks().get(plan[1].taskId).status,'open');assert.equal(tasks().get(plan[2].taskId).status,'blocked');
 completeReviewedTask(work,principal,reviewer,plan[1].taskId);
 const third=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now});
 assert.equal(third.dependenciesReleased,1);assert.equal(tasks().get(plan[2].taskId).status,'open');assert.equal(tasks().get(plan[3].taskId).status,'blocked');
 completeReviewedTask(work,principal,reviewer,plan[2].taskId);
 const fourth=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now});
 assert.equal(fourth.dependenciesReleased,1);assert.equal(tasks().get(plan[3].taskId).status,'open');
 completeReviewedTask(work,principal,reviewer,plan[3].taskId);
 const final=promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now});
 assert.equal(final.dependenciesReleased,0);assert.equal(final.projectsCreated,0);assert.equal(work.listTasks(principal,project.id).every(x=>x.status==='completed'),true);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM task_grant').get().n,0);assert.equal(store.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
});

test('autonomous project creation rolls back its tasks and audit rows if a later insert fails',t=>{
 const {root,now,store,principal,work}=fixture(t);
 store.db.exec("CREATE TEMP TRIGGER fail_autonomous_task BEFORE INSERT ON task WHEN json_extract(NEW.data,'$.roleSlot')='F-R001' BEGIN SELECT RAISE(ABORT,'injected test failure'); END");
 assert.throws(()=>promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now}),/injected test failure/);
 for(const name of ['project','task','work_history','work_outbox'])assert.equal(store.db.prepare('SELECT count(*) AS n FROM '+name).get().n,0);
 store.db.exec('DROP TRIGGER fail_autonomous_task');
 assert.equal(promoteV1AutonomousCandidates(store,principal,root,{workspace:'A',clock:()=>now}).tasksCreated,4);
 assert.equal(work.listProjects(principal).length,1);
});
