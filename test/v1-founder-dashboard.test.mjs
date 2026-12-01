import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {readV1FounderDashboard,readV1FounderTaskDetail,readV1FounderProjectDetail} from '../src/v1-founder-dashboard.mjs';

function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-founder-dashboard-')),store=new Store(join(root,'db'),{initialize:true}),db=store.db;
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const project=(workspace,id,title,kind='contest')=>db.prepare('INSERT INTO project(workspace,id,version,data,source_url,updated_at) VALUES(?,?,?,?,?,?)').run(workspace,id,1,JSON.stringify({title,kind,status:'intake'}),null,'2026-11-30T00:00:00.000Z');
 const task=(workspace,id,projectId,title,status='open')=>db.prepare('INSERT INTO task(workspace,id,project_id,version,data,due_day,status,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(workspace,id,projectId,1,JSON.stringify({title,department:'D',roleSlot:'D-R004'}),null,status,'2026-11-30T00:00:00.000Z');
 return {db,project,task};
}
test('founder dashboard counts real task states and only reports an active run with a live lease',t=>{
 const {db,project,task}=fixture(t),now=1795996800000;
 project('A','P-1','공모전 A');task('A','T-1','P-1','공식 공고 확인','open');task('A','T-2','P-1','참가 자격 검증','in_progress');task('A','T-3','P-1','독립 검수','in_review');task('A','T-4','P-1','완료된 조사','completed');project('B','P-2','다른 워크스페이스');task('B','T-5','P-2','다른 업무','open');
 db.prepare('INSERT INTO run(workspace,id,task_id,task_version,status,priority,attempts,generation,available_at,created_at,updated_at,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('A','R-1','T-2',1,'running',1,1,1,now,now-1000,now-500,now+5000);
 db.prepare('INSERT INTO run_log(workspace,run_id,seq,actor,action,at,detail) VALUES(?,?,?,?,?,?,?)').run('A','R-1',1,'worker','started',now-400,JSON.stringify({message:'started'}));
 db.prepare('INSERT INTO management_cycle(workspace,bucket,actor,at,result) VALUES(?,?,?,?,?)').run('A',1,'manager',now-300,JSON.stringify({queued:[],openIssues:2}));
 const d=readV1FounderDashboard(db,'A',{now});
 assert.deepEqual(d.work.counts,{total:4,waiting:1,inProgress:1,blocked:0,review:1,rework:0,completed:1,cancelled:0});
 assert.equal(d.work.runCounts.running,1);assert.equal(d.work.activeRuns.length,1);assert.equal(d.work.activeRuns[0].taskTitle,'참가 자격 검증');
 assert.equal(d.work.projects.length,1);assert.equal(d.work.projects[0].title,'공모전 A');
 assert.equal(d.activity.length,2);assert.equal(d.activity[0].type,'management');assert.equal(d.activity[1].type,'task');
 assert.equal(d.truth.databaseReadOnlyProjection,true);assert.equal(d.truth.modelCalled,false);
});
test('expired leases and other workspaces are not presented as active company work',t=>{
 const {db,project,task}=fixture(t),now=1795996800000;
 project('A','P-1','내 프로젝트');task('A','T-1','P-1','대기 업무','open');project('B','P-2','다른 프로젝트');task('B','T-2','P-2','다른 작업','in_progress');
 db.prepare('INSERT INTO run(workspace,id,task_id,task_version,status,priority,attempts,generation,available_at,created_at,updated_at,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('A','R-1','T-1',1,'running',1,1,1,now-10000,now-10000,now-10000,now-1);
 const d=readV1FounderDashboard(db,'A',{now});
 assert.equal(d.work.counts.total,1);assert.equal(d.work.runCounts.running,0);assert.equal(d.work.runCounts.staleRunning,1);assert.equal(d.work.activeRuns.length,0);assert.equal(d.work.tasks[0].title,'대기 업무');
 assert.equal(JSON.stringify(d).includes('different workspace'),false);
});
test('invalid workspace and clock are rejected',t=>{
 const {db}=fixture(t);
 assert.throws(()=>readV1FounderDashboard(db,'../outside'));
 assert.throws(()=>readV1FounderDashboard(db,'A',{now:NaN}));
});

test('founder task detail exposes acceptance criteria and only that task real execution history',t=>{
 const {db,project,task}=fixture(t),now=1795996800000;
 project('A','P-1','공모전 준비');
 task('A','T-1','P-1','공식 공고 확인','in_progress');
 db.prepare('UPDATE task SET data=? WHERE workspace=? AND id=?').run(JSON.stringify({title:'공식 공고 확인',department:'D',roleSlot:'D-R004',description:'주최기관 공식 홈페이지에서 참가 자격과 제출 규칙을 확인한다.',acceptance:'공식 공고 URL과 자격 요건 근거를 기록한다.'}),'A','T-1');
 db.prepare('INSERT INTO run(workspace,id,task_id,task_version,status,priority,attempts,generation,available_at,created_at,updated_at,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('A','R-1','T-1',1,'running',1,2,1,now,now-1000,now-500,now-1);
 db.prepare('INSERT INTO run_log(workspace,run_id,seq,actor,action,at,detail) VALUES(?,?,?,?,?,?,?)').run('A','R-1',1,'worker','started',now-400,JSON.stringify({message:'공식 공고 페이지를 열고 참가 자격 항목을 확인 중'}));
 db.prepare('INSERT INTO work_history(workspace,entity,entity_id,version,actor,at,data) VALUES(?,?,?,?,?,?,?)').run('A','task','T-1',1,'founder','2026-11-29T23:00:00.000Z',JSON.stringify({title:'공식 공고 확인',department:'D',roleSlot:'D-R004',status:'open'}));
 db.prepare('INSERT INTO work_history(workspace,entity,entity_id,version,actor,at,data) VALUES(?,?,?,?,?,?,?)').run('A','task','T-1',2,'founder','2026-11-30T00:00:00.000Z',JSON.stringify({title:'공식 공고 확인',department:'D',roleSlot:'D-R004',status:'in_progress'}));
 const d=readV1FounderTaskDetail(db,'A','T-1',{now});
 assert.equal(d.title,'공식 공고 확인');
 assert.match(d.description,/공식 홈페이지/);
 assert.match(d.acceptance,/공식 공고 URL/);
 assert.equal(d.runs.length,1);assert.equal(d.runs[0].active,false);assert.equal(d.runs[0].leaseExpired,true);assert.equal(d.runs[0].statusLabel,'임대 만료 · 확인 필요');
 assert.equal(d.reviewHandoff,null);
 assert.equal(d.events[0].label,'실제 실행 시작');
 assert.match(d.events[0].detail,/참가 자격/);
 assert.equal(d.history.length,2);assert.equal(d.history[0].version,2);assert.equal(d.history[0].status,'in_progress');assert.equal(d.history[1].summary,'최초 등록');
 assert.equal(readV1FounderTaskDetail(db,'B','T-1',{now}),null);
 assert.throws(()=>readV1FounderTaskDetail(db,'A','../T-1',{now}));
});


test('founder project detail groups only its own tasks, notes, source and revision history',t=>{
 const {db,project,task}=fixture(t),now=1795996800000;
 project('A','P-1','공모전 준비');
 const dependencyPlan=[{key:'notice',taskId:'T-1',dependsOn:[]},{key:'requirements',taskId:'T-2',dependsOn:['notice']}],notes=['주최기관 공식 공고를 확인하고 참가 자격과 제출 요건을 검증한다.','taskDependencies='+JSON.stringify(dependencyPlan)].join(String.fromCharCode(10));
 db.prepare('UPDATE project SET data=?,source_url=? WHERE workspace=? AND id=?').run(JSON.stringify({title:'공모전 준비',kind:'contest',department:'D',status:'intake',notes}),'https://example.org/contest','A','P-1');
 task('A','T-1','P-1','공식 공고 확인','in_progress');
 task('A','T-2','P-1','제출 요건 검토','open');
 project('B','P-2','다른 프로젝트');
 task('B','T-3','P-2','다른 업무','open');
 db.prepare('INSERT INTO work_history(workspace,entity,entity_id,version,actor,at,data) VALUES(?,?,?,?,?,?,?)').run('A','project','P-1',1,'founder','2026-11-29T23:00:00.000Z',JSON.stringify({title:'공모전 준비',kind:'contest',status:'intake'}));
 const d=readV1FounderProjectDetail(db,'A','P-1',{now});
 assert.equal(d.title,'공모전 준비');assert.equal(d.kind,'공모전');assert.equal(d.sourceUrl,'https://example.org/contest');
 assert.match(d.notes,/참가 자격/);assert.equal(d.tasks.length,2);assert.equal(d.counts.total,2);assert.equal(d.counts.waiting,1);assert.equal(d.counts.inProgress,1);const requirements=d.tasks.find(x=>x.id==='T-2');assert.equal(requirements.dependencyStatus,'waiting');assert.equal(requirements.prerequisites[0].title,'공식 공고 확인');assert.equal(requirements.prerequisites[0].status,'in_progress');
 assert.equal(d.history.length,1);assert.equal(d.history[0].summary,'프로젝트 등록');assert.equal(d.truth.executionAuthorized,false);
 assert.equal(readV1FounderProjectDetail(db,'B','P-1',{now}),null);
 assert.throws(()=>readV1FounderProjectDetail(db,'A','../P-1',{now}));
});

test('founder review controls require an independent reviewer and block generic approval for AI-run artifacts',t=>{
 const {db,project,task}=fixture(t),now=1795996800000;
 project('A','P-1','검수 대상');
 task('A','T-1','P-1','일반 조사 결과','in_review');
 task('A','T-2','P-1','AI 실행 결과','in_review');
 db.prepare('UPDATE task SET data=? WHERE workspace=? AND id=?').run(JSON.stringify({title:'일반 조사 결과',department:'D',roleSlot:'D-R004',status:'in_review',submittedBy:'employee-1',evidence:'근거 자료를 확인했습니다.'}),'A','T-1');
 db.prepare('UPDATE task SET data=? WHERE workspace=? AND id=?').run(JSON.stringify({title:'AI 실행 결과',department:'D',roleSlot:'D-R004',status:'in_review',submittedBy:'employee-1',evidence:'실행 결과를 확인했습니다.'}),'A','T-2');
 db.prepare('INSERT INTO run(workspace,id,task_id,task_version,status,priority,attempts,generation,available_at,created_at,updated_at,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('A','R-2','T-2',1,'completed',1,1,1,now,now-1000,now-500,now-1);
 const simple=readV1FounderTaskDetail(db,'A','T-1',{now,reviewActorId:'founder-1'});
 assert.equal(simple.canReview,true);assert.equal(simple.canApprove,true);assert.equal(simple.canRequestRework,true);assert.deepEqual(simple.reviewBlockers,[]);assert.equal(simple.reviewHandoff.awaitingReview,true);assert.equal(simple.reviewHandoff.taskVersion,1);assert.ok(simple.reviewHandoff.markdown.includes('일반 검수 경로 제한 없음'));
 const self=readV1FounderTaskDetail(db,'A','T-1',{now,reviewActorId:'employee-1'});
 assert.equal(self.canReview,false);assert.equal(self.canApprove,false);
 const ai=readV1FounderTaskDetail(db,'A','T-2',{now,reviewActorId:'founder-1'});
 assert.equal(ai.canReview,true);assert.equal(ai.canApprove,false);assert.equal(ai.canRequestRework,true);
 assert.ok(ai.reviewBlockers.includes('AI 실행 결과 산출물 검수 경로 필요'));assert.equal(ai.reviewHandoff.specializedReviewRequired,true);assert.ok(ai.reviewHandoff.markdown.includes('전용 검수 경로'));
});

test('founder attention reads review, blocked tasks and Korea-local deadlines without a model',t=>{
 const {db,project,task}=fixture(t),now=1795996800000;
 const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected network request during founder lookup');});
 project('A','P-1','운영 일정');
 task('A','T-OVERDUE','P-1','기한을 넘긴 업무','open');
 task('A','T-SOON','P-1','이틀 안에 마감','in_progress');
 task('A','T-REVIEW','P-1','검수 요청 업무','in_review');
 task('A','T-BLOCKED','P-1','공식 첨부 누락','blocked');
 task('A','T-DONE','P-1','완료된 과거 업무','completed');
 project('B','P-2','다른 워크스페이스');
 task('B','T-OTHER','P-2','다른 워크스페이스 차단 업무','blocked');
 db.prepare('UPDATE task SET due_day=? WHERE workspace=? AND id=?').run('2026-11-29','A','T-OVERDUE');
 db.prepare('UPDATE task SET due_day=? WHERE workspace=? AND id=?').run('2026-12-02','A','T-SOON');
 db.prepare('UPDATE task SET due_day=? WHERE workspace=? AND id=?').run('2026-11-30','A','T-DONE');
 const d=readV1FounderDashboard(db,'A',{now}),byId=new Map(d.work.alerts.map(x=>[x.taskId,x]));
 assert.equal(byId.get('T-OVERDUE').kind,'overdue');
 assert.equal(byId.get('T-SOON').kind,'due_soon');
 assert.equal(byId.get('T-REVIEW').kind,'review_required');
 assert.equal(byId.get('T-BLOCKED').kind,'blocked');
 assert.equal(byId.has('T-OTHER'),false);
 assert.equal(byId.has('T-DONE'),false);
 assert.equal(d.work.alertCounts.overdue,1);assert.equal(d.work.alertCounts.dueSoon,1);assert.equal(d.work.alertCounts.reviewRequired,1);
 assert.equal(d.work.alertCounts.blocked,1);
 assert.equal(d.truth.modelCalled,false);
 assert.equal(fetch.mock.callCount(),0);
});

test('dashboard distinguishes old task revision leases, results awaiting review and unknown outcomes',t=>{
 const {db,project,task}=fixture(t),now=1795996800000;
 project('A','P-1','Fixture');
 for(const [id,status] of [['T-1','running'],['T-2','result_ready'],['T-3','blocked_unknown'],['T-4','stale']]){
  task('A',id,'P-1',id);
  db.prepare('INSERT INTO run(workspace,id,task_id,task_version,status,priority,attempts,generation,available_at,created_at,updated_at,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('A','R-'+id,id,1,status,1,1,1,now,now-1000,now-500,status==='running'?now+5000:null);
 }
 db.prepare('UPDATE task SET version=2 WHERE workspace=? AND id=?').run('A','T-1');
 const d=readV1FounderDashboard(db,'A',{now});
 assert.equal(d.work.runCounts.running,0);assert.equal(d.work.runCounts.staleRunning,1);assert.equal(d.work.activeRuns.length,0);
 assert.equal(d.work.runCounts.resultReady,1);assert.equal(d.work.runCounts.unknownOutcome,1);assert.equal(d.work.runCounts.stale,1);assert.equal(d.work.runCounts.other,0);
 assert.equal(readV1FounderTaskDetail(db,'A','T-2',{now}).runs[0].statusLabel,'결과 생성 · 검수 필요');
});

test('executive metrics count full workspace task states without inventing performance or provider access',t=>{
 const {db,project,task}=fixture(t);project('A','P-1','Fixture');task('A','T-1','P-1','Done','completed');task('A','T-2','P-1','Blocked','blocked');project('B','P-2','Other');task('B','T-3','P-2','Other','completed');
 const d=readV1FounderDashboard(db,'A',{now:1795996800000});assert.equal(d.metrics.departments.length,1);assert.equal(d.metrics.departments[0].total,2);assert.equal(d.metrics.departments[0].completed,1);assert.equal(d.metrics.departments[0].blocked,1);assert.equal(d.metrics.performanceScore,null);assert.equal(d.metrics.gpt.liveProviderConnected,false);assert.equal(d.metrics.training.qualifiedActive,0);
});
