import {bodyDigest} from './api-v1/idempotency.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {validateContract} from './contract-validate.mjs';
import {day, DomainError} from './store.mjs';
import {buildPlanningKit} from './planning-components.mjs';

const seoulDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

const labels = {
  application: '접수 마감', school_nomination: '학교 추천 마감',
  school_level: '학교급', team_size_max: '팀 인원 상한', team_size_min: '팀 인원 하한',
};

const tracks = new Map([
  ['scholarship', {
    stage: {id: 'application_support', department: 'planning'},
    goal: '공고 자격과 제출 서류를 확인해 신청 준비 계획을 비교한다.',
    currentApproach: '공고를 읽으면서 자격과 마감을 한 목록에 기록한다.',
    approaches: [
      {
        id: 'eligibility-first', title: '자격과 증빙 우선',
        tradeoffs: '지원 가능 여부를 먼저 판단할 수 있지만 별도 일정 확인이 늦어질 수 있다.',
        steps: ['공고 자격과 확인할 증빙을 대조한다.', '남은 증빙과 서류 확보 순서를 기록한다.'],
        done: '자격 조건과 각 조건의 증빙 또는 확인 필요 상태를 기록했다.',
      },
      {
        id: 'deadline-first', title: '접수 마감 역산',
        tradeoffs: '접수 일정을 관리하고 필요한 경우 학교 추천도 반영할 수 있지만 자격 증빙은 별도로 대조해야 한다.',
        steps: ['학생 접수 마감과 학교 추천 여부를 확인한다.', '확인된 마감에서 서류 확보 일정을 역산한다.'],
        done: '접수와 필요한 경우 학교 추천의 준비 항목 또는 확인 필요 사항을 기록했다.',
      },
    ],
  }],
  ['sw_contest', {
    stage: {id: 'concept_design', department: 'planning'},
    goal: '공고 심사 기준에 맞춰 제품 아이디어와 검증 방법을 비교한다.',
    currentApproach: '가장 익숙한 아이디어 하나를 공고 요구사항과 비교한다.',
    approaches: [
      {
        id: 'storyboard', title: '사용자 시나리오 검토',
        tradeoffs: '사용자 요구를 빠르게 확인할 수 있지만 기술 구현 가능성은 별도로 검토해야 한다.',
        steps: ['사용자 과제와 기존 대안을 한 장으로 정리한다.', '시나리오를 따라 불편과 검증할 가설을 기록한다.'],
        done: '사용자 시나리오와 이를 검증할 가설을 기록했다.',
      },
      {
        id: 'feasibility', title: '기술 의존성과 심사 기준 대조',
        tradeoffs: '구현 범위와 제약이 분명해지지만 실제 사용자 반응은 추가 검토가 필요하다.',
        steps: ['심사 기준별로 필요한 기능과 기술 의존성을 적는다.', '비용과 데이터 접근 제한을 대조해 최소 검증 범위를 정한다.'],
        done: '심사 기준별 구현 가능성, 의존성, 검증 방법을 기록했다.',
      },
    ],
  }],
]);

const schoolLevels = new Set(['elementary_school', 'middle_school', 'high_school', 'university', 'other']);

function publicEligibilityValue({condition, value}) {
  if (condition === 'school_level') return schoolLevels.has(value);
  return (condition === 'team_size_min' || condition === 'team_size_max') &&
    Number.isSafeInteger(value) && value > 0;
}

function sourceFacts(opportunity) {
  const evidence = [];
  const assumptions = ['비용의 시간 0과 금액 0은 계약에서 요구하는 미산정 표기다.'];
  const checks = new Set();
  for (const fact of opportunity.eligibility) {
    const label = Object.hasOwn(labels, fact.condition) ? labels[fact.condition] : '추가 자격';
    if (fact.verification === 'verified' && publicEligibilityValue(fact)) {
      evidence.push({claim: label + ' 조건: ' + fact.value, evidenceRefs: [...fact.evidenceRefs]});
    } else {
      checks.add(label + ' 조건은 원문에서 다시 확인해야 한다.');
    }
  }
  for (const fact of opportunity.deadlines) {
    const label = Object.hasOwn(labels, fact.type) ? labels[fact.type] : '추가 마감';
    if (fact.state === 'confirmed') {
      evidence.push({claim: label + ': ' + (fact.datetime ?? fact.date), evidenceRefs: [...fact.evidenceRefs]});
    } else {
      checks.add(label + ' 정보를 원문에서 다시 확인해야 한다.');
    }
  }
  if (!opportunity.deadlines.some(fact => fact.type === 'application')) {
    checks.add('접수 마감 정보를 원문에서 다시 확인해야 한다.');
  }
  return {evidence, assumptions: [...assumptions, ...checks]};
}

function applicationExpired(opportunity, now) {
  const deadlines = opportunity.deadlines.filter(fact => fact.type === 'application');
  if (!deadlines.length || deadlines.some(fact => fact.state !== 'confirmed')) return false;
  const today = seoulDay.format(now);
  return deadlines.every(fact => fact.precision === 'minute'
    ? Date.parse(fact.datetime) <= now
    : fact.date < today);
}

export function isProposalOpportunityAvailable(opportunity, opportunityId, revision, now) {
  return validateContract('opportunity', opportunity) && opportunity.opportunityId === opportunityId &&
    opportunity.revision === revision && opportunity.state === 'open' &&
    Boolean(opportunity.verifiedAt) && Date.parse(opportunity.verifiedAt) <= now &&
    opportunity.sourceRefs.some(ref => ref.kind === 'official') && !applicationExpired(opportunity, now);
}

// The caller authorizes the request and supplies the workspace store and the request's
// recorded draft timestamp, so regenerating the same draft does not change its digest.
export function draftOpportunityProposals(request, opportunities, {createdAt, componentSearch} = {}) {
  if (!validateContract('prep-request', request)) throw new DomainError(400, 'invalid preparation request');
  if (typeof createdAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(createdAt)) {
    throw new DomainError(400, 'invalid creation time');
  }
  day(createdAt.slice(0, 10));
  const now = Date.parse(createdAt);
  const opportunity = opportunities.get(request.opportunityId);
  if (!isProposalOpportunityAvailable(opportunity, request.opportunityId, request.revision, now)) {
    throw new DomainError(409, 'current verified opportunity required');
  }
  const track = tracks.get(opportunity.category);
  if (!track) throw new DomainError(409, 'unsupported proposal category');

  const {evidence, assumptions} = sourceFacts(opportunity);
  assertNoPersonalData({evidence});
  const proposals = track.approaches.map((approach, index) => {
    const alternatives = [approach, ...track.approaches.filter((_, i) => i !== index)];
    const unsigned = {
      schemaVersion: 1,
      proposalId: 'PRP-' + bodyDigest([request.requestId, request.userRef, opportunity.opportunityId,
        opportunity.revision, approach.id]).slice(7, 47),
      version: 1,
      opportunityRevision: opportunity.revision,
      role: '지원 준비 담당자',
      goal: track.goal,
      constraints: ['확인되지 않은 자격·규정은 원문 검토가 필요하다.'],
      currentApproach: track.currentApproach,
      alternatives: alternatives.map(({title, tradeoffs}) => ({title, tradeoffs})),
      trialSteps: approach.steps.map((description, step) => ({step: step + 1, description})),
      evidence: evidence.map(fact => ({...fact, evidenceRefs: [...fact.evidenceRefs]})),
      assumptions: [...assumptions],
      cost: {timeHours: 0, moneyKrw: 0, burden: 'unknown'},
      scope: {in: ['공고와 준비 단계 검토'], out: ['개발 실행', '외부 제출']},
      doneCriteria: [approach.done],
      contestAiRules: {allowed: 'unknown', evidenceRefs: []},
      createdAt,
      ...(opportunity.category==='sw_contest'?{planningKit:buildPlanningKit(opportunity,{features:request.features,search:componentSearch,createdAt})}:{}),
    };
    const proposal = {...unsigned, digest: bodyDigest(unsigned)};
    if (!validateContract('proposal', proposal)) throw new DomainError(500, 'proposal contract violation');
    return proposal;
  });

  return {
    proposals,
    preparationStages: [
      {id: 'research', department: 'research', dependsOn: []},
      {...track.stage, dependsOn: ['research']},
      {id: 'review', department: 'review', dependsOn: [track.stage.id]},
    ],
  };
}
