import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {validateContract} from '../src/contract-validate.mjs';
import {bodyDigest} from '../src/api-v1/idempotency.mjs';
import {buildProjectProvisionRequest,validateProjectProvisionRequest} from '../src/planning-provision.mjs';
import {EventLog} from '../src/events/log.mjs';
import {eventRoutes,eventLogSource} from '../src/api-v1/events.mjs';
import {Store} from '../src/store.mjs';

const at='2026-12-04T00:00:00Z';
const curriculum=[{id:'CUR-plan',title:'구현 준비',checklist:[{id:'CHK-scope',text:'승인 범위와 제출 규정을 확인한다.'}]}];
const kit=()=>({schemaVersion:1,policy:'D26',projectName:'합성 개발 프로젝트',features:[{id:'ui',title:'화면',capability:'ui'}],components:[],
  curriculum:structuredClone(curriculum),ruleReview:{status:'needs_review',notices:['제출 규정 확인 필요'],evidenceRefs:[]},warnings:[],searchStatus:'disabled'});
const task=()=>({id:'TASK-11111111-1111-4111-8111-111111111111',developmentCurriculum:structuredClone(curriculum),
  planningApproval:{policy:'D26',decisionId:'DEC-fixture',proposalId:'PRP-fixture',proposalVersion:1,proposalDigest:bodyDigest({fixture:1}),
    projectName:'합성 개발 프로젝트',components:[],approvedAt:at}});

test('D26 contracts keep legacy proposals valid and add strictly validated optional planning kit',()=>{
  const proposal=JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/proposal/version-1.json',import.meta.url),'utf8'));
  assert.equal(validateContract('proposal',proposal),true);
  assert.equal(validateContract('planning-kit',kit()),true);
  const newer={...proposal,planningKit:kit()};assert.equal(validateContract('proposal',newer),true);
  newer.planningKit.curriculum=[];assert.equal(validateContract('proposal',newer),false);
  const selected=kit();selected.components=[{featureId:'ui',repository:'fixture/ui',license:'MIT',reason:'합성 조건 충족',attribution:'fixture/ui 출처 표시',
    sourceUrl:'https://github.com/fixture/ui',checkedAt:at,stars:20,lastPushedAt:at,ruleReview:selected.ruleReview}];
  assert.equal(validateContract('planning-kit',selected),true);
  selected.components[0].license='GPL-3.0-only';assert.equal(validateContract('planning-kit',selected),false);
});

test('provision event carries the exact approved task snapshot with stable workspace-scoped identity',()=>{
  const original=task();
  const first=buildProjectProvisionRequest({workspace:'A',task:original});
  const replay=buildProjectProvisionRequest({workspace:'A',task:original,sequence:2});
  assert.equal(validateContract('project-provision-request',first),true);
  assert.equal(validateContract('event',first),true);
  assert.equal(first.eventId,replay.eventId);assert.notEqual(first.eventId,buildProjectProvisionRequest({workspace:'B',task:original}).eventId);
  assert.equal(first.payload.taskId,first.subjectRef.id);assert.equal(first.payload.consent.approvedAt,first.occurredAt);
  assert.deepEqual(first.payload.curriculum,original.developmentCurriculum);assert.equal(first.payload.activationPolicy,'go-live-required');
  original.developmentCurriculum[0].checklist[0].text='changed';assert.deepEqual(first.payload.curriculum,curriculum);
});

test('legacy or malformed tasks, extra secrets and personal content cannot become provision requests',()=>{
  assert.throws(()=>buildProjectProvisionRequest({workspace:'A',task:{id:'TASK-old'}}),/approved/);
  const invalid=task();invalid.planningApproval.proposalDigest='wrong';assert.throws(()=>buildProjectProvisionRequest({workspace:'A',task:invalid}),/invalid/);
  const personal=task();personal.planningApproval.projectName='student@example.invalid';assert.throws(()=>buildProjectProvisionRequest({workspace:'A',task:personal}));
  const event=buildProjectProvisionRequest({workspace:'A',task:task()});event.payload.token='secret';
  assert.equal(validateContract('event',event),false);assert.equal(validateContract('project-provision-request',event),false);
  const duplicate=task();duplicate.developmentCurriculum.push(structuredClone(duplicate.developmentCurriculum[0]));
  assert.throws(()=>buildProjectProvisionRequest({workspace:'A',task:duplicate}),/invalid/);
});

test('consumers enforce task/time equality and canonical matching GitHub repository URLs',()=>{
  const event=buildProjectProvisionRequest({workspace:'A',task:task()});
  assert.equal(validateProjectProvisionRequest(event),true);
  const wrongId=structuredClone(event);wrongId.subjectRef.id='TASK-other';assert.equal(validateProjectProvisionRequest(wrongId),false);
  const wrongTime=structuredClone(event);wrongTime.payload.consent.approvedAt='2026-12-03T00:00:00Z';assert.equal(validateProjectProvisionRequest(wrongTime),false);
  const component={featureId:'ui',repository:'fixture/ui',license:'MIT',reason:'합성',attribution:'fixture/ui 출처 표시',sourceUrl:'https://github.com/fixture/ui',
    checkedAt:at,stars:20,lastPushedAt:at,ruleReview:kit().ruleReview};
  event.payload.components=[component];assert.equal(validateProjectProvisionRequest(event),true);
  for(const sourceUrl of ['http://localhost/secret','https://token:credential@github.com/fixture/ui','https://github.com/fixture/ui?token=credential',
    'https://github.com/other/ui','https://github.com/fixture/ui#readme']){
    event.payload.components[0]={...component,sourceUrl};assert.equal(validateProjectProvisionRequest(event),false);
  }
});

test('global event log refuses detailed project provision payloads before any persistence',()=>{
  const dir=mkdtempSync(join(tmpdir(),'d26-contract-'));const store=new Store(join(dir,'enterprise.sqlite'),{initialize:true});
  try {const log=new EventLog(store.db);const event=buildProjectProvisionRequest({workspace:'A',task:task()});
    assert.throws(()=>log.append(event),/workspace queue/);assert.equal(store.db.prepare('SELECT count(*) AS n FROM v1_event').get().n,0);
    const route=eventRoutes({events:eventLogSource(store.db)})[0];
    assert.throws(()=>route.handler({query:new URLSearchParams({types:'project.provision_requested'})}),/invalid|types/);
  } finally {store.close();rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
