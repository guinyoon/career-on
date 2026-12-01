import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEPARTMENT_TOOLS, normalizeDepartmentToolInput, executeDepartmentTool
} from '../src/department-tools.mjs';
import {
  LOCAL_TOOLS, V1_CODE_TOOLS, roleMayConfigureTool, toolCandidatesForRole,
  normalizeToolInput, executeLocalTool
} from '../src/tool-catalog.mjs';

const toolIds = [
  'portfolio-priority', 'evidence-register', 'contest-requirement-audit',
  'asset-rights-check', 'migration-readiness', 'access-review', 'incident-triage',
  'trend-signal-analysis', 'problem-validation-scorecard'
];

test('department tools are registered, versioned, bounded and role-scoped', () => {
  assert.deepEqual(Object.keys(DEPARTMENT_TOOLS).sort(), [...toolIds].sort());
  for (const id of toolIds) {
    assert.equal(LOCAL_TOOLS[id].version, '1');
    assert.ok(V1_CODE_TOOLS.includes(id));
  }
  assert.equal(V1_CODE_TOOLS.includes('paper-investment'), false);
  assert.equal(roleMayConfigureTool('portfolio-priority', {department:'A',roleSlot:'A-R001'}), true);
  assert.equal(roleMayConfigureTool('portfolio-priority', {department:'F',roleSlot:'F-R001'}), false);
  assert.equal(roleMayConfigureTool('contest-requirement-audit', {department:'D',roleSlot:'D-R004'}), true);
  assert.equal(roleMayConfigureTool('contest-requirement-audit', {department:'D',roleSlot:'D-R008'}), true);
  assert.equal(roleMayConfigureTool('incident-triage', {department:'N',roleSlot:'N-R001'}), true);
  assert.equal(roleMayConfigureTool('incident-triage', {department:'M',roleSlot:'M-R001'}), false);
  assert.equal(roleMayConfigureTool('trend-signal-analysis', {department:'E',roleSlot:'E-R001'}), true);
  assert.equal(roleMayConfigureTool('trend-signal-analysis', {department:'D',roleSlot:'D-R004'}), false);
  assert.equal(roleMayConfigureTool('problem-validation-scorecard', {department:'F',roleSlot:'F-R001'}), true);
  assert.equal(roleMayConfigureTool('problem-validation-scorecard', {department:'E',roleSlot:'E-R001'}), false);
  assert.ok(toolCandidatesForRole('E-R001').some(x=>x.tool==='trend-signal-analysis'));
  assert.ok(toolCandidatesForRole('F-R001').some(x=>x.tool==='problem-validation-scorecard'));
  assert.ok(toolCandidatesForRole('D-R004').some(x=>x.tool==='contest-requirement-audit'));
  assert.deepEqual(toolCandidatesForRole('Z-R001'), []);
});

test('portfolio priority is bounded advisory arithmetic, not an automatic business decision', () => {
  const input = {
    weights:{impact:40,urgency:20,strategicFit:20,feasibility:20},
    capacityDays:10,
    items:[
      {id:'P1',impact:80,urgency:70,strategicFit:90,feasibility:70,riskPenalty:10,estimatedDays:5},
      {id:'P2',impact:50,urgency:90,strategicFit:40,feasibility:80,riskPenalty:20,estimatedDays:12}
    ]
  };
  const out = executeDepartmentTool('portfolio-priority', input);
  assert.deepEqual(out.result.items, [
    {id:'P1',priorityScore:68,estimatedDays:5,capacityFit:true},
    {id:'P2',priorityScore:42,estimatedDays:12,capacityFit:false}
  ]);
  assert.equal(out.result.decision,'ADVISORY_ONLY');
  assert.equal(out.result.founderApprovalRequired,true);
  assert.equal(out.result.marketValidated,false);
  assert.equal(out.externalAuthorized,false);
  assert.throws(()=>normalizeDepartmentToolInput('portfolio-priority',{...input,weights:{...input.weights,impact:41}}));
  assert.throws(()=>normalizeDepartmentToolInput('portfolio-priority',{...input,items:[input.items[0],input.items[0]]}));
});

test('evidence register detects stale, future and unverified metadata without asserting source truth', () => {
  const input = {
    asOf:'2026-11-28T12:00:00Z',
    items:[
      {id:'E1',reference:'SRC-1',owner:'C-R004',observedAt:'2026-11-27T12:00:00Z',version:'v1',digest:'a'.repeat(64),status:'OBSERVED',ttlDays:2},
      {id:'E2',reference:'SRC-2',owner:'C-R004',observedAt:'2026-11-20T12:00:00Z',version:'v1',digest:'b'.repeat(64),status:'TESTED',ttlDays:2},
      {id:'E3',reference:'SRC-3',owner:'C-R004',observedAt:'2026-11-29T12:00:00Z',version:'v2',digest:'c'.repeat(64),status:'PROPOSED',ttlDays:3},
      {id:'E4',reference:'SRC-4',owner:'C-R004',observedAt:'2026-11-28T11:00:00Z',version:'v1',digest:'d'.repeat(64),status:'UNVERIFIED',ttlDays:3}
    ]
  };
  const out = executeDepartmentTool('evidence-register', input);
  assert.equal(out.result.completeCount,1);
  assert.equal(out.result.counts.STALE,2);
  assert.equal(out.result.counts.UNVERIFIED,1);
  assert.equal(out.result.records.find(x=>x.id==='E1').status,'OBSERVED');
  assert.equal(out.result.records.find(x=>x.id==='E2').status,'STALE');
  assert.equal(out.result.records.find(x=>x.id==='E3').status,'STALE');
  assert.equal(out.result.sourceTruthVerified,false);
  assert.throws(()=>normalizeDepartmentToolInput('evidence-register',{...input,items:[input.items[0],input.items[0]]}));
});

test('contest audit requires complete official evidence and never determines eligibility or submission', () => {
  const input = {requirements:[
    {id:'R1',outcome:'PASS',officialSource:true,evidenceRef:'OFFICIAL-1'},
    {id:'R2',outcome:'UNVERIFIED',officialSource:false,evidenceRef:null}
  ]};
  const held = executeDepartmentTool('contest-requirement-audit', input);
  assert.equal(held.result.status,'HOLD');
  assert.deepEqual(held.result.unresolvedIds,['R2']);
  assert.equal(held.result.eligibilityDetermined,false);
  assert.equal(held.result.submissionAuthorized,false);
  const ready = executeDepartmentTool('contest-requirement-audit',{requirements:[
    {id:'R1',outcome:'PASS',officialSource:true,evidenceRef:'OFFICIAL-1'}
  ]});
  assert.equal(ready.result.status,'READY_FOR_HUMAN_REVIEW');
  assert.equal(ready.result.officialEvidenceTruthVerified,false);
  const failed = executeDepartmentTool('contest-requirement-audit',{requirements:[
    {id:'R1',outcome:'FAIL',officialSource:true,evidenceRef:'OFFICIAL-1'}
  ]});
  assert.equal(failed.result.status,'FAIL');
  assert.throws(()=>normalizeDepartmentToolInput('contest-requirement-audit',{requirements:[{id:'R1',outcome:'PASS',officialSource:true,evidenceRef:'OFFICIAL-1',approved:true}]}));
});

test('asset rights checklist blocks known prohibitions and holds unknown or incomplete rights', () => {
  const base = {
    id:'A1',sourceRef:'ASSET-1',license:'CC_BY',permissionRef:'PERM-1',
    commercialUse:'YES',modification:'YES',attribution:'REQUIRED',
    attributionText:'Credit the original creator',thirdPartyCleared:true,
    proposedCommercialUse:true,proposedModification:true
  };
  const ready = executeDepartmentTool('asset-rights-check',{assets:[base]});
  assert.equal(ready.result.assets[0].status,'READY_FOR_HUMAN_REVIEW');
  assert.equal(ready.result.legalRightsVerified,false);
  assert.equal(ready.result.publicationAuthorized,false);
  const blocked = executeDepartmentTool('asset-rights-check',{assets:[{...base,commercialUse:'NO'}]});
  assert.equal(blocked.result.assets[0].status,'BLOCKED');
  const held = executeDepartmentTool('asset-rights-check',{assets:[{...base,license:'UNKNOWN',permissionRef:null,thirdPartyCleared:false}]});
  assert.equal(held.result.assets[0].status,'HOLD');
  assert.throws(()=>normalizeDepartmentToolInput('asset-rights-check',{assets:[{...base,extra:'not allowed'}]}));
});

test('migration checklist remains HOLD until every independent safety prerequisite is present', () => {
  const keys = [
    'ownerAssigned','backupCreated','restoreTested','backwardCompatible','expandContract',
    'dataMigrationReversible','rollbackPlan','rollbackTested','observability','alerting',
    'securityReview','loadTest','canaryPlan'
  ];
  const incomplete = Object.fromEntries(keys.map(k=>[k,false]));
  const hold = executeDepartmentTool('migration-readiness', incomplete);
  assert.equal(hold.result.status,'HOLD');
  assert.deepEqual(hold.result.missing,keys);
  assert.equal(hold.result.productionAuthorized,false);
  const complete = executeDepartmentTool('migration-readiness',Object.fromEntries(keys.map(k=>[k,true])));
  assert.equal(complete.result.status,'READY_FOR_INDEPENDENT_REVIEW');
  assert.equal(complete.result.rollbackExecuted,false);
  assert.equal(complete.result.productionAuthorized,false);
});

test('access review exposes missing controls but never grants scopes or verifies identity', () => {
  const input = {
    asOf:'2026-11-28T12:00:00Z',
    requests:[
      {id:'Q1',subjectRef:'EMP-1',employmentState:'ACTIVE',identityVerified:true,purposeCode:'PROJECT_READ',scopes:['work:read'],leastPrivilege:true,expiresAt:'2026-11-29T12:00:00Z',independentApprover:true,revocationTested:true},
      {id:'Q2',subjectRef:'EMP-2',employmentState:'CANDIDATE',identityVerified:false,purposeCode:'PLATFORM_OPERATIONS',scopes:['work:read','people:manage'],leastPrivilege:false,expiresAt:'2026-11-28T11:00:00Z',independentApprover:false,revocationTested:false}
    ]
  };
  const out = executeDepartmentTool('access-review', input);
  assert.equal(out.result.requests[0].status,'CHECKLIST_COMPLETE');
  assert.deepEqual(out.result.requests[1].issues,[
    'employment_not_active','identity_not_verified','least_privilege_not_confirmed',
    'independent_approver_missing','revocation_not_tested','expiry_not_future'
  ]);
  assert.equal(out.result.grantAuthorized,false);
  assert.equal(out.result.identityTruthVerified,false);
  assert.throws(()=>normalizeDepartmentToolInput('access-review',{...input,requests:[{...input.requests[0],scopes:['work:read','work:read']}]}));
});

test('incident triage is non-destructive and cannot contain incidents or notify third parties', () => {
  const out = executeDepartmentTool('incident-triage',{incidents:[
    {id:'INC-1',dataSensitivity:'RESTRICTED',exposure:'CONFIRMED',persistence:'SUSPECTED',serviceImpact:'DEGRADED',credentialExposure:false,thirdPartyImpact:true,evidencePreserved:false},
    {id:'INC-2',dataSensitivity:'PUBLIC',exposure:'NONE',persistence:'NONE',serviceImpact:'NONE',credentialExposure:false,thirdPartyImpact:false,evidencePreserved:true}
  ]});
  assert.equal(out.result.incidents[0].severity,'CRITICAL');
  assert.ok(out.result.incidents[0].actions.includes('preserve_hashes_and_logs_before_changes'));
  assert.ok(out.result.incidents[0].actions.includes('propose_reversible_containment_for_human_approval'));
  assert.equal(out.result.incidents[1].severity,'LOW');
  assert.equal(out.result.containmentExecuted,false);
  assert.equal(out.result.externalNotificationSent,false);
  assert.equal(out.result.destructiveActionAuthorized,false);
  assert.throws(()=>normalizeDepartmentToolInput('incident-triage',{incidents:[{id:'INC-1',dataSensitivity:'RESTRICTED',exposure:'CONFIRMED',persistence:'SUSPECTED',serviceImpact:'DEGRADED',credentialExposure:false,thirdPartyImpact:true,evidencePreserved:false,autoContain:true}]}));
});

test('trend signal analysis normalizes unequal windows and refuses demand or causal claims',()=>{
 const input={
  asOf:'2026-11-28',
  baseline:{startDay:'2026-11-01',endDay:'2026-11-10',observations:100,uniqueSources:12,sampleSize:100,definitionId:'TREND-MENTION-V1'},
  current:{startDay:'2026-11-11',endDay:'2026-11-20',observations:160,uniqueSources:18,sampleSize:160,definitionId:'TREND-MENTION-V1'},
  minimumSampleSize:50,sourceIndependenceConfirmed:true,seasonalityAssessed:true
 };
 const out=executeDepartmentTool('trend-signal-analysis',input);
 assert.equal(out.result.baselineRatePerDay,10);
 assert.equal(out.result.currentRatePerDay,16);
 assert.equal(out.result.relativeChangePercent,60);
 assert.equal(out.result.direction,'INCREASE');
 assert.equal(out.result.status,'READY_FOR_INDEPENDENT_REVIEW');
 assert.equal(out.result.purchaseDemandValidated,false);
 assert.equal(out.result.causalEffectVerified,false);
 assert.equal(out.externalAuthorized,false);
 const held=executeDepartmentTool('trend-signal-analysis',{...input,minimumSampleSize:500,sourceIndependenceConfirmed:false,seasonalityAssessed:false,current:{...input.current,definitionId:'TREND-MENTION-V2'}});
 assert.equal(held.result.status,'HOLD');
 assert.deepEqual(held.result.reasons,['sample_below_minimum','definition_mismatch','source_independence_unverified','seasonality_unassessed']);
 const zero=executeDepartmentTool('trend-signal-analysis',{...input,baseline:{...input.baseline,observations:0}});
 assert.equal(zero.result.relativeChangePercent,null);
 assert.equal(zero.result.direction,'BASELINE_ZERO');
 assert.throws(()=>normalizeDepartmentToolInput('trend-signal-analysis',{...input,current:{...input.current,startDay:'2026-11-10'}}));
 assert.throws(()=>normalizeDepartmentToolInput('trend-signal-analysis',{...input,baseline:{...input.baseline,observations:101}}));
});

test('problem validation scorecard aggregates anonymized observations without asserting market validation',()=>{
 const input={minimumRecords:5,minimumDistinctSegments:2,records:[
  {id:'P1',segmentCode:'STUDENT',problemObserved:true,frequency:'WEEKLY',workaroundObserved:true,impactScore:4,alternativeObserved:true,sourceRef:'INT-1'},
  {id:'P2',segmentCode:'STUDENT',problemObserved:true,frequency:'WEEKLY',workaroundObserved:true,impactScore:3,alternativeObserved:true,sourceRef:'INT-2'},
  {id:'P3',segmentCode:'STUDENT',problemObserved:true,frequency:'RARE',workaroundObserved:false,impactScore:2,alternativeObserved:true,sourceRef:'INT-3'},
  {id:'P4',segmentCode:'TEACHER',problemObserved:true,frequency:'MONTHLY',workaroundObserved:true,impactScore:5,alternativeObserved:true,sourceRef:'INT-4'},
  {id:'P5',segmentCode:'TEACHER',problemObserved:true,frequency:'UNKNOWN',workaroundObserved:false,impactScore:1,alternativeObserved:false,sourceRef:'INT-5'},
  {id:'P6',segmentCode:'TEACHER',problemObserved:false,frequency:'NONE',workaroundObserved:false,impactScore:0,alternativeObserved:false,sourceRef:'INT-6'}
 ]};
 const out=executeDepartmentTool('problem-validation-scorecard',input);
 assert.equal(out.result.status,'READY_FOR_INDEPENDENT_REVIEW');
 assert.equal(out.result.recordCount,6);
 assert.equal(out.result.observedProblemCount,5);
 assert.equal(out.result.repeatedProblemCount,3);
 assert.equal(out.result.workaroundObservedCount,3);
 assert.equal(out.result.distinctSegments,2);
 assert.equal(out.result.segments.find(x=>x.segmentCode==='STUDENT').averageImpact,3);
 assert.equal(out.result.problemValidated,false);
 assert.equal(out.result.willingnessToPayVerified,false);
 assert.equal(out.result.marketValidated,false);
 assert.equal(out.result.customerContactAuthorized,false);
 const held=executeDepartmentTool('problem-validation-scorecard',{...input,minimumRecords:10});
 assert.equal(held.result.status,'HOLD');
 assert.ok(held.result.missing.includes('record_count_below_minimum'));
 assert.throws(()=>normalizeDepartmentToolInput('problem-validation-scorecard',{...input,records:[{...input.records[0],email:'person@example.com'}]}));
 assert.throws(()=>normalizeDepartmentToolInput('problem-validation-scorecard',{...input,records:[{...input.records[0],problemObserved:false,frequency:'WEEKLY'}]}));
});

test('department tools use the common local execution contract and remain non-authorizing', () => {
  const contest = {requirements:[{id:'R1',outcome:'UNVERIFIED',officialSource:false,evidenceRef:null}]};
  assert.deepEqual(normalizeToolInput('contest-requirement-audit',contest),contest);
  const out = executeLocalTool('contest-requirement-audit','1',contest);
  assert.equal(out.kind,'deterministic_tool_result');
  assert.equal(out.tool,'contest-requirement-audit');
  assert.equal(out.inputVerified,false);
  assert.equal(out.marketValidated,false);
  assert.equal(out.externalAuthorized,false);
  assert.equal(out.additionalSpendAuthorizedKrw,0);
  assert.equal(out.result.submissionAuthorized,false);
  assert.throws(()=>executeLocalTool('unknown-department-tool','1',{}));
});
