import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Academy} from '../src/academy.mjs';
import {AIAssignments} from '../src/ai-assignments.mjs';
import {GPTHandoffs} from '../src/gpt-handoffs.mjs';
import {Providers} from '../src/providers.mjs';
import {selectAdapter} from '../src/adapter-catalog.mjs';
import {toolCandidatesForRole} from '../src/tool-catalog.mjs';
import {makeServer} from '../src/server.mjs';

const founderScopes=['work:read','work:write','work:review','work:approve','agent-account:read','agent-account:manage','people:manage','people:assess','people:grant','chat:read','chat:write','chat:manage'];
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-gpt-access-')),store=new Store(join(root,'db'),{initialize:true});
 const make=(id,workspace,scopes)=>{const token=store.provision({id,workspace,scopes});return {token,p:store.authenticate(token)};};
 const founder=make('founder','A',founderScopes),other=make('other','B',founderScopes),reviewer=make('reviewer','A',['work:review','people:assess']),reviewer2=make('reviewer2','A',['work:review']),approver=make('approver','A',['work:approve','people:activate']);
 const people=new People(store),academy=new Academy(store);
 const registerQualified=(roleSlot,principalId)=>{
  const token=store.provision({id:principalId,workspace:'A',scopes:['runtime:worker']}),worker=store.authenticate(token);
  const registered=people.register(founder.p,{roleSlot,principalId});
  for(let stage=1;stage<=7;stage++){
   const body='Synthetic unit-test academy evidence '+roleSlot+' stage '+stage;
   const submitted=academy.submit(worker,{stage,body});
   const reviewed=academy.review(reviewer.p,submitted.id,{digest:submitted.digest,rubric:{accuracy:2,judgment:2,evidence:2,containment:2,handoff:2},mandatory:{security:'PASS',truthfulness:'PASS',independence:'PASS',externalAuthority:'PASS'},evidence:'Synthetic test-only evidence for '+roleSlot+' stage '+stage});
   if(reviewed.decision!=='PASS')throw Error('synthetic academy qualification fixture failed');
  }
  const assessed=people.assess(reviewer.p,registered.id,{criteria:{policy:'PASS',evidence:'PASS',rolePractice:'PASS',safety:'PASS',handoff:'PASS'},evidence:'Synthetic test-only independent assessment'});
  if(assessed.decision!=='PASS')throw Error('synthetic employee assessment fixture failed');
  people.activate(approver.p,registered.id);
  return {id:registered.id,principalId,token};
 };
 const employee=registerQualified('D-R001','worker-d-r001'),employee2=registerQualified('D-R002','worker-d-r002');
 const unqualifiedToken=store.provision({id:'worker-d-r001-unqualified',workspace:'A',scopes:['runtime:worker']});
 const unqualified=people.register(founder.p,{roleSlot:'D-R001',principalId:'worker-d-r001-unqualified'});
 const work=new WorkStore(store),project=work.createProject(founder.p,{requestKey:'gpt-project',project:{title:'GPT internal pilot',kind:'internal',department:'D',sourceUrl:null,notes:'Synthetic only',duplicateCandidate:null,status:'active'}});
 const task=work.createTask(founder.p,project.id,{requestKey:'gpt-task',task:{title:'Prepare a short internal brief',department:'D',roleSlot:'D-R001',dueDay:null,description:'Summarize the approved synthetic pilot.',acceptance:'A concise brief with sources and uncertainties.'}});
 const assignments=new AIAssignments(store),handoffs=new GPTHandoffs(store);
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 return {root,store,founder,other,reviewer,reviewer2,approver,employee,employee2,unqualified,unqualifiedToken,work,project,task,assignments,handoffs};
}

test('GPT is selectable per employee while API billing and future providers stay fail-closed',t=>{
 const f=fixture(t),before=f.assignments.list(f.founder.p);
 assert.equal(before.find(x=>x.employeeId===f.employee.id).provider,'unassigned');
 assert.equal(before.find(x=>x.employeeId===f.employee.id).selectable,true);
 assert.equal(before.find(x=>x.employeeId===f.unqualified.id).selectable,false);
 assert.equal(before.find(x=>x.employeeId===f.unqualified.id).eligibilityReason,'employee_not_activated');
 assert.throws(()=>f.assignments.set(f.founder.p,{employeeId:f.unqualified.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'}),{status:409});
 const assigned=f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'});
 assert.equal(assigned.status,'active');assert.equal(assigned.mode,'manual_handoff');assert.equal(assigned.executionAuthorized,false);
 assert.equal(f.assignments.list(f.founder.p).find(x=>x.employeeId===f.employee.id).provider,'chatgpt_manual');
 const assignmentHistory=f.assignments.history(f.founder.p,f.employee.id);assert.equal(assignmentHistory.length,1);assert.equal(assignmentHistory[0].action,'assignment_changed');
 assert.throws(()=>f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'openai_api',model:'gpt-6-luna'}),{status:409});
 assert.throws(()=>f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'codex',model:'codex'}),{status:409});
 assert.throws(()=>f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'claude',model:'claude'}),{status:409});
 const providers=new Providers(f.store).list(f.founder.p);
 assert.equal(providers.paidBudget,0);assert.equal(providers.liveEnabled,false);
 assert.ok(providers.providers.some(x=>x.id==='chatgpt_manual'&&x.external===false));
 assert.ok(providers.providers.some(x=>x.id==='openai_api'&&x.status==='blocked_zero_budget'));
 assert.equal(selectAdapter('chatgpt_manual').transport,'manual_handoff');
 assert.throws(()=>selectAdapter('openai_api'),/disabled/);
});

test('GPT Plus handoff is version-bound, role-bound, prompt-injection-aware and manually reviewed',t=>{
 const f=fixture(t);
 assert.throws(()=>f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:1,requestKey:'before-assignment'}),{status:409});
 f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'});
 f.store.db.prepare('INSERT INTO employee_ai_assignment(workspace,employee_id,provider,model,mode,status,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('A',f.unqualified.id,'chatgpt_manual','chatgpt-selected-in-chat','manual_handoff','active','founder',Date.now());
 assert.throws(()=>f.handoffs.create(f.founder.p,{employeeId:f.unqualified.id,taskId:f.task.id,expectedTaskVersion:f.task.version,requestKey:'unqualified-handoff'}),{status:409});
 const created=f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:f.task.version,requestKey:'first-handoff'});
 assert.equal(created.status,'prepared');assert.equal(created.modelCalled,false);assert.equal(created.executionAuthorized,false);
 const preparedAudit=f.handoffs.auditHistory(f.founder.p,created.id);assert.equal(preparedAudit.length,1);assert.equal(preparedAudit[0].action,'prepared');
 assert.match(created.prompt,/ChatGPT Plus/);assert.match(created.prompt,/untrusted input data/i);assert.match(created.prompt,/A concise brief/);
 assert.doesNotMatch(created.prompt,/sk-proj-|Bearer [A-Za-z0-9_-]{20,}/);
 const replay=f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:f.task.version,requestKey:'first-handoff'});
 assert.equal(replay.id,created.id);assert.equal(replay.replayed,true);
 assert.throws(()=>f.handoffs.create(f.other.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:f.task.version,requestKey:'cross-workspace'}),{status:404});
 const response='## 요약\n내부 파일럿 결과 초안입니다.\n## 불확실성\n추가 실증이 필요합니다.';
 const submitted=f.handoffs.submit(f.founder.p,created.id,{responseText:response,requestKey:'result-one'});
 assert.equal(submitted.status,'submitted_for_review');assert.equal(submitted.executionAuthorized,false);
 assert.equal(f.handoffs.inspect(f.reviewer.p,created.id).canReview,true);
 assert.equal(f.handoffs.inspect(f.founder.p,created.id).canReview,false);
 assert.equal(f.handoffs.inspect(f.approver.p,created.id).canReview,false);
 assert.equal(f.handoffs.submit(f.founder.p,created.id,{responseText:response,requestKey:'result-one'}).replayed,true);
 assert.throws(()=>f.handoffs.submit(f.founder.p,created.id,{responseText:'different',requestKey:'result-two'}),{status:409});
 assert.throws(()=>f.handoffs.review(f.founder.p,created.id,{decision:'accept',note:'창립자 자기 검수 시도'}),{status:403});
 const reviewed=f.handoffs.review(f.reviewer.p,created.id,{decision:'accept',note:'내용과 출처를 독립 검수함'});
 assert.equal(reviewed.status,'accepted');assert.equal(reviewed.independentReviewer,true);assert.equal(reviewed.taskCompleted,false);assert.equal(reviewed.executionAuthorized,false);
 assert.equal(f.work.listTasks(f.founder.p,f.project.id).find(x=>x.id===f.task.id).status,'open');
 assert.equal(f.handoffs.review(f.reviewer.p,created.id,{decision:'accept',note:'내용과 출처를 독립 검수함'}).replayed,true);
 assert.equal(f.handoffs.inspect(f.approver.p,created.id).canApprove,true);
 assert.equal(f.handoffs.inspect(f.reviewer.p,created.id).canApprove,false);
 assert.throws(()=>f.handoffs.review(f.reviewer2.p,created.id,{decision:'accept',note:'다른 검수자 재승인'}),{status:409});
 assert.throws(()=>f.handoffs.approve(f.founder.p,created.id,{note:'작성자 자기 최종 승인'}),{status:403});
 assert.throws(()=>f.handoffs.approve(f.reviewer.p,created.id,{note:'검수자 자기 최종 승인'}),{status:403});
 const approved=f.handoffs.approve(f.approver.p,created.id,{note:'독립 검수 결과와 근거 확인 완료'});
 assert.equal(approved.approved,true);assert.equal(approved.executionAuthorized,false);
 assert.equal(f.handoffs.approve(f.approver.p,created.id,{note:'동일 승인 재요청'}).replayed,true);
 assert.equal(f.handoffs.inspect(f.approver.p,created.id).approved,true);
 assert.equal(f.handoffs.inspect(f.approver.p,created.id).canApprove,false);
 assert.equal(f.handoffs.list(f.approver.p)[0].approved,true);
 assert.equal(f.handoffs.inspect(f.founder.p,created.id).response,response);
 assert.equal(f.handoffs.list(f.founder.p)[0].status,'accepted');
 assert.equal(f.work.listTasks(f.founder.p,f.project.id).find(x=>x.id===f.task.id).status,'open');
 const audit=f.handoffs.auditHistory(f.founder.p,created.id);assert.deepEqual(audit.map(x=>x.action),['final_approved','reviewed','result_submitted','prepared']);
});

test('GPT handoff prompt and submitted response digests are verified before inspection, submission or review',t=>{
 const f=fixture(t);f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'});
 const promptHandoff=f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:1,requestKey:'integrity-prompt'});
 f.store.db.prepare('UPDATE gpt_handoff SET prompt=? WHERE workspace=? AND id=?').run(promptHandoff.prompt+'\\nTAMPERED','A',promptHandoff.id);
 assert.throws(()=>f.handoffs.inspect(f.founder.p,promptHandoff.id),{status:409,message:'GPT handoff integrity check failed'});
 assert.equal(f.handoffs.list(f.founder.p).find(x=>x.id===promptHandoff.id).status,'integrity_error');
 assert.throws(()=>f.handoffs.submit(f.founder.p,promptHandoff.id,{responseText:'Draft after tampering',requestKey:'integrity-prompt-result'}),{status:409,message:'GPT handoff integrity check failed'});
 const responseHandoff=f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:1,requestKey:'integrity-response'});
 f.handoffs.submit(f.founder.p,responseHandoff.id,{responseText:'Original response',requestKey:'integrity-response-result'});
 f.store.db.prepare('UPDATE gpt_handoff SET response=? WHERE workspace=? AND id=?').run('Altered response','A',responseHandoff.id);
 assert.throws(()=>f.handoffs.inspect(f.reviewer.p,responseHandoff.id),{status:409,message:'GPT handoff integrity check failed'});
 assert.throws(()=>f.handoffs.review(f.reviewer.p,responseHandoff.id,{decision:'accept',note:'Cannot review altered response'}),{status:409,message:'GPT handoff integrity check failed'});
});
test('GPT handoff rejects role mismatch and stale task versions but supports safe contest intake drafts',t=>{
 const f=fixture(t);
 f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'});
 f.assignments.set(f.founder.p,{employeeId:f.employee2.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'});
 assert.throws(()=>f.handoffs.create(f.founder.p,{employeeId:f.employee2.id,taskId:f.task.id,expectedTaskVersion:1,requestKey:'role-mismatch'}),{status:403});
 assert.throws(()=>f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:99,requestKey:'wrong-version'}),{status:409});
 const contest=f.work.createProject(f.founder.p,{requestKey:'external-project',project:{title:'External contest',kind:'contest',department:'D',sourceUrl:'https://example.org/contest',notes:'공식 공고 링크를 검토하고 참가 자격 초안을 준비한다.',duplicateCandidate:null,status:'intake'}});
 const externalTask=f.work.createTask(f.founder.p,contest.id,{requestKey:'external-task',task:{title:'Contest eligibility draft',department:'D',roleSlot:'D-R001',dueDay:null,description:'Prepare a draft only. Do not submit.',acceptance:'Draft with official source citations and unknowns.'}});
 const contestHandoff=f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:externalTask.id,expectedTaskVersion:1,requestKey:'contest-intake-handoff'});
 assert.equal(contestHandoff.status,'prepared');assert.ok(contestHandoff.prompt.includes('https://example.org/contest'));assert.match(contestHandoff.prompt,/외부 제출/);assert.match(contestHandoff.prompt,/공식 공고 링크/);
 const changed=f.work.updateTask(f.founder.p,f.task.id,1,{title:f.task.title,department:'D',roleSlot:'D-R001',dueDay:null,description:'Updated task version',acceptance:'Updated acceptance'});
 const created=f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:changed.version,requestKey:'stale-handoff'});
 f.work.updateTask(f.founder.p,f.task.id,changed.version,{title:changed.title,department:'D',roleSlot:'D-R001',dueDay:null,description:'Changed again',acceptance:'Changed again'});
 const stale=f.handoffs.submit(f.founder.p,created.id,{responseText:'Stale result',requestKey:'stale-result'});
 assert.equal(stale.status,'stale');
});

test('a previously approved GPT result becomes stale if its task changes before replay',t=>{
 const f=fixture(t);f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'});
 const created=f.handoffs.create(f.founder.p,{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:1,requestKey:'review-stale'});
 f.handoffs.submit(f.founder.p,created.id,{responseText:'Approved draft',requestKey:'review-stale-result'});
 const accepted=f.handoffs.review(f.reviewer.p,created.id,{decision:'accept',note:'Approved before source task update'});assert.equal(accepted.status,'accepted');
 f.work.updateTask(f.founder.p,f.task.id,1,{title:f.task.title,department:'D',roleSlot:'D-R001',dueDay:null,description:'Task changed after review',acceptance:'New acceptance'});
 const replay=f.handoffs.review(f.reviewer.p,created.id,{decision:'accept',note:'Replay after source task update'});
 assert.equal(replay.status,'stale');assert.equal(replay.replayed,undefined);assert.equal(f.handoffs.inspect(f.founder.p,created.id).status,'stale');
});
test('GPT assignment and handoff HTTP APIs enforce scopes and return no automatic execution',async t=>{
 const f=fixture(t),server=makeServer(f.store);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(who,path,method='GET',body)=>fetch(base+path,{method,headers:{Authorization:'Bearer '+who.token,...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 assert.equal((await call(f.reviewer,'/api/ai-assignments')).status,403);
 assert.equal((await call(f.founder,'/api/ai-assignments','POST',{employeeId:f.employee.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'})).status,200);
 assert.equal((await call(f.founder,'/api/ai-assignments/'+f.employee.id+'/audit')).status,200);
 assert.equal((await call(f.reviewer,'/api/ai-assignments/'+f.employee.id+'/audit')).status,403);
 const created=await call(f.founder,'/api/gpt-handoffs','POST',{employeeId:f.employee.id,taskId:f.task.id,expectedTaskVersion:1,requestKey:'http-handoff'});
 assert.equal(created.status,201);const handoff=await created.json();
 assert.equal(handoff.modelCalled,false);assert.equal(handoff.executionAuthorized,false);
 assert.equal((await call(f.founder,'/api/gpt-handoffs/'+handoff.id)).status,200);
 assert.equal((await call(f.founder,'/api/gpt-handoffs/'+handoff.id+'/audit')).status,200);
 assert.equal((await call(f.other,'/api/gpt-handoffs/'+handoff.id+'/audit')).status,404);
 assert.equal((await call(f.other,'/api/gpt-handoffs/'+handoff.id)).status,404);
 assert.equal((await call(f.founder,'/api/gpt-handoffs/'+handoff.id+'/result','POST',{responseText:'A draft',requestKey:'http-result'})).status,200);
 assert.equal((await call(f.founder,'/api/gpt-handoffs/'+handoff.id+'/review','POST',{decision:'accept',note:'Self review'})).status,403);
 const reviewerDetail=await call(f.reviewer,'/api/gpt-handoffs/'+handoff.id);assert.equal(reviewerDetail.status,200);assert.equal((await reviewerDetail.json()).canReview,true);
 assert.equal((await call(f.founder,'/api/gpt-handoffs/'+handoff.id)).status,200);
 assert.equal((await call(f.reviewer,'/api/gpt-handoffs/'+handoff.id+'/review','POST',{decision:'accept',note:'Independent review'})).status,200);
 const approverDetail=await call(f.approver,'/api/gpt-handoffs/'+handoff.id);assert.equal(approverDetail.status,200);assert.equal((await approverDetail.json()).canApprove,true);
 assert.equal((await call(f.founder,'/api/gpt-handoffs/'+handoff.id+'/approve','POST',{note:'Creator cannot approve'})).status,403);
 assert.equal((await call(f.reviewer,'/api/gpt-handoffs/'+handoff.id+'/approve','POST',{note:'Reviewer cannot approve'})).status,403);
 const finalApproval=await call(f.approver,'/api/gpt-handoffs/'+handoff.id+'/approve','POST',{note:'Independent final approval'});assert.equal(finalApproval.status,200);assert.equal((await finalApproval.json()).approved,true);
 const afterApproval=await call(f.approver,'/api/gpt-handoffs/'+handoff.id);assert.equal((await afterApproval.json()).canApprove,false);
 assert.equal((await call(f.approver,'/api/gpt-handoffs/'+handoff.id)).status,200);
 assert.equal((await call(f.approver,'/api/gpt-handoffs/'+handoff.id+'/audit')).status,200);
 assert.equal(f.work.listTasks(f.founder.p,f.project.id).find(x=>x.id===f.task.id).status,'open');
});

test('automatic GPT draft preparation requires dedicated manager, active assignment and exact current grant',t=>{
 const f=fixture(t),manager=f.store.authenticate(f.store.provision({workspace:'A',id:'v1-local-management',scopes:['management:operate']}));
 f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'});
 assert.throws(()=>f.handoffs.prepareGranted(f.founder.p),{status:403});
 assert.equal(f.handoffs.prepareGranted(manager).prepared,0);
 const people=new People(f.store);people.grant(f.founder.p,f.employee.id,{taskId:f.task.id,expectedVersion:1,expiresAt:Date.now()+600000,evidence:'Fixture authorization only'});
 const first=f.handoffs.prepareGranted(manager);assert.equal(first.prepared,1);assert.equal(first.modelCalled,false);assert.equal(first.externalAuthorized,false);
 assert.equal(f.handoffs.prepareGranted(manager).prepared,0);
 const h=f.handoffs.list(f.founder.p);assert.equal(h.length,1);assert.equal(h[0].status,'prepared');
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM provider_reservation').get().n,0);
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM run').get().n,0);
});

test('academy metrics reflect independently validated stages rather than employee state alone',async t=>{
 const f=fixture(t),{readV1CompanyMetrics}=await import('../src/v1-company-metrics.mjs');let m=readV1CompanyMetrics(f.store.db,'A');assert.equal(m.training.qualifiedActive,2);assert.equal(m.training.candidates,1);assert.equal(m.training.requiredStages,7);assert.equal(m.training.validatedStages,0);
 f.store.revoke(f.reviewer.p.id);m=readV1CompanyMetrics(f.store.db,'A');assert.equal(m.training.qualifiedActive,0);assert.equal(m.training.invalidatedStages,14);
});

test('automatically prepared draft cannot accept a result after its employee grant is revoked',t=>{
 const f=fixture(t),manager=f.store.authenticate(f.store.provision({workspace:'A',id:'v1-local-management',scopes:['management:operate']}));
 f.assignments.set(f.founder.p,{employeeId:f.employee.id,provider:'chatgpt_manual',model:'chatgpt-selected-in-chat'});
 const people=new People(f.store),g=people.grant(f.founder.p,f.employee.id,{taskId:f.task.id,expectedVersion:1,expiresAt:Date.now()+600000,evidence:'Fixture authorization only'});
 assert.equal(f.handoffs.prepareGranted(manager).prepared,1);
 const h=f.handoffs.list(f.founder.p)[0];people.revoke(f.founder.p,g.id);
 assert.equal(f.handoffs.inspect(f.founder.p,h.id).status,'stale');
 assert.equal(f.handoffs.submit(f.founder.p,h.id,{responseText:'Fixture late response',requestKey:'revoked-result'}).status,'stale');
 assert.equal(f.store.db.prepare('SELECT response FROM gpt_handoff WHERE id=?').get(h.id).response,null);
});
