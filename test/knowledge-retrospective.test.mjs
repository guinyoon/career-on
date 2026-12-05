// F-5: result retrospectives -> knowledge_record and academy material candidates. Synthetic workspaces, actors,
// opportunities and feedback text only. No network beyond a loopback test server, no model calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ResultTrackingStore} from '../src/result-tracking.mjs';
import {
  LESSON_RULES, MAX_FEEDBACK_ITEMS, RETROSPECTIVES_FILE, RetrospectiveKnowledgeStore,
  academyMaterialCandidate, buildRetrospective, retrospectiveView, captureResultKnowledge, extractLessonTags, normalizeFeedbackInput,
} from '../src/knowledge.mjs';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';

const WS = 'ws-synthetic';
const at = iso => Date.parse(iso);
const NOW = '2026-12-22T01:00:00.000Z';
const application = {opportunityId: 'OPP-1', appliedBy: 'actor:synthetic-1', appliedAt: '2026-12-04T10:00:00+09:00',
  revision: 2, basisRef: 'prep:req-synthetic'};
const notSelected = {opportunityId: 'OPP-1', outcome: 'not_selected', recordedBy: 'actor:synthetic-1', source: 'manual',
  evidenceRef: 'notice:synthetic-1'};
// Verbatim text keeps surrounding spaces and line breaks on purpose.
const feedbackA = {text: '  아이디어는 참신하지만\n실현 가능성에 대한 근거 데이터가 부족합니다. ', sourceKind: 'judge_sheet',
  sourceRef: 'sheet:synthetic-1', issuedOn: '2026-12-21'};
const feedbackB = {text: 'Presentation was clear; market size is vague.', sourceKind: 'email'};

function seeded({outcome = notSelected} = {}) {
  const clock = () => clock.now; clock.now = at('2026-12-21T03:00:00Z');
  const results = new ResultTrackingStore({clock});
  results.recordApplication(WS, application);
  if (outcome) results.recordOutcome(WS, outcome);
  return {results, clock, knowledge: new RetrospectiveKnowledgeStore()};
}
const capture = (ctx, extra = {}) => captureResultKnowledge({workspace: WS, results: ctx.results, knowledge: ctx.knowledge,
  opportunityId: 'OPP-1', actor: 'actor:synthetic-2', now: NOW, ...extra});

test('judge feedback is kept verbatim with its source, and the result source is preserved', () => {
  const ctx = seeded();
  const {record, replayed} = capture(ctx, {feedback: [feedbackA, feedbackB], submission: {description: '합성 기획서 v3', ref: 'doc:synthetic-3'}});
  assert.equal(replayed, false);
  assert.equal(record.kind, 'knowledge_record');
  assert.equal(record.resultId, 'result:OPP-1');
  assert.equal(record.revision, 1);
  assert.equal(record.previousSha256, null);
  assert.deepEqual(record.source, {resultId: 'result:OPP-1', opportunityId: 'OPP-1', appliedRevision: 2, latestRevision: null,
    outcomeRecordedBy: 'actor:synthetic-1', outcomeRecordedAt: '2026-12-21T03:00:00.000Z', outcomeEvidenceRef: 'notice:synthetic-1',
    origin: 'result-tracking (F-11, manual entry)'});
  assert.deepEqual(record.submitted, {appliedAt: application.appliedAt, appliedBy: 'actor:synthetic-1', basisRef: 'prep:req-synthetic',
    description: '합성 기획서 v3', ref: 'doc:synthetic-3'});
  assert.equal(record.outcome.outcome, 'not_selected');
  assert.equal(record.feedback.length, 2);
  assert.equal(record.feedback[0].text, feedbackA.text, 'text is byte-for-byte as entered');
  assert.equal(record.feedback[0].sourceKind, 'judge_sheet');
  assert.equal(record.feedback[0].sourceRef, 'sheet:synthetic-1');
  assert.equal(record.feedback[0].issuedOn, '2026-12-21');
  assert.equal(record.feedback[0].enteredBy, 'actor:synthetic-2');
  assert.equal(record.feedback[0].enteredAt, NOW);
  assert.equal(record.feedback[1].sourceRef, null);
  assert.equal(record.feedbackStatus, 'entered');
  assert.equal(record.summary, null);
  assert.equal(record.summaryStatus, 'left_for_person');
  assert.equal(record.aiUsed, false);
  assert.equal(record.reuseAuthorized, false);
  assert.match(record.contentSha256, /^[0-9a-f]{64}$/u);
});

test('lesson tags come from the fixed keyword table and point at the matching feedback', () => {
  const items = [feedbackA, feedbackB].map((f, i) => ({...normalizeFeedbackInput(f), feedbackId: 'fb-' + i}));
  const tags = extractLessonTags(items);
  assert.deepEqual(tags.map(t => t.tag), ['feasibility', 'originality', 'specificity', 'evidence', 'market', 'presentation']);
  const evidence = tags.find(t => t.tag === 'evidence');
  assert.deepEqual(evidence.matches, [{feedbackId: 'fb-0', keywords: ['근거', '데이터']}]);
  assert.ok(tags.every(t => t.method === 'keyword_rule' && t.meaning === 'topic_mentioned' && t.verified === false));
  assert.deepEqual(extractLessonTags([{feedbackId: 'fb-x', text: '감사합니다.'}]), [], 'no keyword, no tag');
  assert.ok(Object.isFrozen(LESSON_RULES) && LESSON_RULES.every(r => Object.isFrozen(r.keywords)));
});

test('feedback is never invented: none entered stays empty and is not an academy candidate', () => {
  const ctx = seeded();
  const {record} = capture(ctx);
  assert.deepEqual(record.feedback, []);
  assert.equal(record.feedbackStatus, 'none_entered');
  assert.deepEqual(record.lessonTags, []);
  assert.equal(academyMaterialCandidate(record), null);
  assert.deepEqual(ctx.knowledge.academyCandidates(WS), []);
});

test('capture needs an applied record and a decided, manual outcome', () => {
  assert.throws(() => capture(seeded({outcome: null})), e => e.code === 'outcome_required');
  assert.throws(() => capture(seeded({outcome: {...notSelected, outcome: 'unknown'}})), e => e.code === 'outcome_required');
  const ctx = seeded();
  assert.throws(() => capture(ctx, {opportunityId: 'OPP-none'}), e => e.code === 'not_found');
  assert.throws(() => buildRetrospective({application, outcome: {...notSelected, recordedAt: NOW, source: 'rule'}, actor: 'a', now: NOW}),
    e => e.code === 'invalid_field');
});

test('feedback validation refuses bad input without rewriting text', () => {
  const ctx = seeded();
  const bad = [
    [{text: '   ', sourceKind: 'email'}], [{text: 'x', sourceKind: 'model'}], [{text: 'x', sourceKind: 'email', extra: 1}],
    [{text: 'bell\u0007', sourceKind: 'email'}], [{text: 'x'.repeat(4001), sourceKind: 'email'}],
    [{text: 'x', sourceKind: 'email', issuedOn: '2026-02-30'}], [feedbackB, {...feedbackB}],
    Array.from({length: MAX_FEEDBACK_ITEMS + 1}, (_, i) => ({text: 'item ' + i, sourceKind: 'other'})),
  ];
  for (const feedback of bad) assert.throws(() => capture(ctx, {feedback}), e => e.code === 'invalid_field');
  assert.throws(() => capture(ctx, {submission: {description: 'x', author: 'y'}}), e => e.code === 'invalid_field');
  assert.deepEqual(ctx.knowledge.list(WS), [], 'nothing stored after rejected input');
  assert.equal(normalizeFeedbackInput({text: '탭\t과 줄바꿈\r\n유지', sourceKind: 'oral'}).text, '탭\t과 줄바꿈\r\n유지');
});

test('idempotent by result id; changes add revisions and keep who entered each feedback item', () => {
  const ctx = seeded();
  const first = capture(ctx, {feedback: [feedbackA]}).record;
  const again = capture(ctx, {feedback: [feedbackA], actor: 'actor:synthetic-3', now: '2026-12-23T00:00:00.000Z'});
  assert.equal(again.replayed, true);
  assert.equal(again.record.revision, 1);

  const second = capture(ctx, {feedback: [feedbackA, feedbackB], actor: 'actor:synthetic-3', now: '2026-12-23T00:00:00.000Z'}).record;
  assert.equal(second.revision, 2);
  assert.equal(second.previousSha256, first.contentSha256);
  assert.equal(second.feedback[0].enteredBy, 'actor:synthetic-2', 'existing item keeps its original entry');
  assert.equal(second.feedback[0].enteredAt, NOW);
  assert.equal(second.feedback[1].enteredBy, 'actor:synthetic-3');

  // An outcome correction in F-11 is visible as stale until captured again, then becomes revision 3.
  ctx.clock.now += 60_000;
  ctx.results.recordOutcome(WS, {...notSelected, outcome: 'selected', awardLabel: '합성 장려상'});
  assert.equal(retrospectiveView(ctx.knowledge.list(WS)[0], ctx.results).outcomeChangedSinceCapture, true);
  assert.equal(retrospectiveView(ctx.knowledge.list(WS)[0]).outcomeChangedSinceCapture, null, 'unknown without the F-11 store');
  const third = capture(ctx, {feedback: [feedbackA, feedbackB]}).record;
  assert.equal(third.revision, 3);
  assert.equal(third.outcome.outcome, 'selected');
  assert.equal(third.outcome.awardLabel, '합성 장려상');
  assert.equal(third.source.outcomeRecordedAt, '2026-12-21T03:01:00.000Z');
  assert.deepEqual(ctx.knowledge.history(WS, 'result:OPP-1').map(r => r.revision), [1, 2, 3]);
  assert.deepEqual(ctx.knowledge.list('ws-other'), [], 'workspaces are separate');
});

test('latest opportunity revision is recorded when a revision ledger is given', () => {
  const ctx = seeded();
  const ledger = {get: id => (id === 'OPP-1' ? {revision: 4} : null)};
  const {record} = capture(ctx, {ledger, feedback: [feedbackB]});
  assert.equal(record.source.appliedRevision, 2);
  assert.equal(record.source.latestRevision, 4);
  const moved = capture(ctx, {ledger: {get: () => ({revision: 5})}, feedback: [feedbackB]});
  assert.equal(moved.replayed, false);
  assert.equal(moved.record.revision, 2, 'a newer opportunity revision is a new knowledge revision');
});

test('academy material candidates list tags and ids, never publish or assign roles', () => {
  const ctx = seeded();
  capture(ctx, {feedback: [feedbackA, feedbackB]});
  const [candidate] = ctx.knowledge.academyCandidates(WS);
  assert.equal(candidate.candidateId, 'academy-material:result:OPP-1');
  assert.equal(candidate.label, '교재 후보');
  assert.equal(candidate.status, 'needs_person_review');
  assert.equal(candidate.published, false);
  assert.deepEqual(candidate.assignedRoles, []);
  assert.equal(candidate.feedbackCount, 2);
  assert.equal(candidate.knowledgeRevision, 1);
  assert.ok(candidate.lessonTags.includes('evidence'));
  assert.equal(JSON.stringify(candidate).includes('근거 데이터'), false, 'verbatim text stays in the knowledge record');
});

test('persistence under the data root; tampered or unreadable files fail closed and are not overwritten', () => {
  const root = mkdtempSync(join(tmpdir(), 'careeron-f5-'));
  try {
    const ctx = seeded();
    const store = RetrospectiveKnowledgeStore.atDataRoot(root);
    captureResultKnowledge({workspace: WS, results: ctx.results, knowledge: store, opportunityId: 'OPP-1', feedback: [feedbackA],
      actor: 'actor:synthetic-2', now: NOW});
    const file = join(root, RETROSPECTIVES_FILE);
    assert.ok(existsSync(file));
    const reopened = RetrospectiveKnowledgeStore.atDataRoot(root);
    assert.equal(reopened.state, 'ok');
    assert.deepEqual(reopened.list(WS), store.list(WS));
    assert.equal(reopened.list(WS)[0].feedback[0].text, feedbackA.text);

    const original = readFileSync(file, 'utf8');
    writeFileSync(file, original.replace('부족합니다', '훌륭합니다'));
    const tampered = RetrospectiveKnowledgeStore.atDataRoot(root);
    assert.equal(tampered.state, 'unreadable', 'edited feedback text breaks its digest');
    assert.throws(() => tampered.list(WS), e => e.code === 'unavailable');
    assert.throws(() => tampered.put(WS, store.list(WS)[0], {actor: 'a', now: NOW}), e => e.code === 'unavailable');
    assert.ok(readFileSync(file, 'utf8').includes('훌륭합니다'), 'unreadable file is left for a person');

    const parsed = JSON.parse(original);
    parsed.revisions[0].revision = 2;
    writeFileSync(file, JSON.stringify(parsed));
    assert.equal(RetrospectiveKnowledgeStore.atDataRoot(root).state, 'unreadable', 'broken revision chain');
    writeFileSync(file, 'not json');
    assert.equal(RetrospectiveKnowledgeStore.atDataRoot(root).state, 'unreadable');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('/api routes: scoped reads and captures, principal-derived workspace and actor, 503 when not configured', async t => {
  const root = mkdtempSync(join(tmpdir(), 'careeron-f5-api-'));
  const store = new Store(join(root, 'db'), {initialize: true});
  const token = (id, workspace, scopes) => store.provision({id, workspace, scopes});
  const curator = token('curator', 'A', ['knowledge:read', 'knowledge:curate']);
  const reader = token('reader', 'A', ['knowledge:read']);
  const outsider = token('outsider', 'B', ['knowledge:read', 'knowledge:curate']);
  const none = token('none', 'A', ['work:read']);
  const clock = () => clock.now; clock.now = at('2026-12-21T03:00:00Z');
  const results = new ResultTrackingStore({clock});
  results.recordApplication('A', application);
  results.recordOutcome('A', notSelected);
  const configured = makeServer(store, {clock, retrospective: {results, knowledge: new RetrospectiveKnowledgeStore()}});
  const bare = makeServer(store, {clock});
  for (const s of [configured, bare]) await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    for (const s of [configured, bare]) await new Promise(ok => s.close(ok));
    store.close();
    rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  });
  const call = (server, tok, path, body) => fetch('http://127.0.0.1:' + server.address().port + path, {
    method: body ? 'POST' : 'GET', redirect: 'error',
    headers: {Authorization: 'Bearer ' + tok, ...(body ? {'Content-Type': 'application/json'} : {})},
    body: body ? JSON.stringify(body) : undefined});

  const body = {opportunityId: 'OPP-1', feedback: [feedbackA]};
  assert.equal((await call(configured, reader, '/api/knowledge/retrospectives', body)).status, 403, 'read scope cannot capture');
  assert.equal((await call(configured, none, '/api/knowledge/retrospectives')).status, 403);
  assert.equal((await call(configured, none, '/api/academy/material-candidates')).status, 403);
  assert.equal((await call(configured, curator, '/api/knowledge/retrospectives', {...body, enteredBy: 'someone'})).status, 400);

  const created = await call(configured, curator, '/api/knowledge/retrospectives', body);
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal(createdBody.replayed, false);
  assert.equal(createdBody.record.feedback[0].enteredBy, 'curator', 'entered-by comes from the principal');
  assert.equal(createdBody.record.feedback[0].enteredAt, '2026-12-21T03:00:00.000Z');
  assert.equal(createdBody.record.outcomeChangedSinceCapture, false);
  assert.equal(Object.hasOwn(createdBody.record, 'workspace'), false);
  assert.equal((await (await call(configured, curator, '/api/knowledge/retrospectives', body)).json()).replayed, true);

  const list = await (await call(configured, reader, '/api/knowledge/retrospectives')).json();
  assert.equal(list.records.length, 1);
  assert.equal(list.records[0].feedback[0].text, feedbackA.text);
  const one = await (await call(configured, reader, '/api/knowledge/retrospective?opportunityId=OPP-1')).json();
  assert.equal(one.record.revision, 1);
  assert.equal(one.revisions.length, 1);
  assert.equal((await call(configured, reader, '/api/knowledge/retrospective?opportunityId=OPP-2')).status, 404);
  assert.equal((await call(configured, reader, '/api/knowledge/retrospective')).status, 400);
  const academy = await (await call(configured, reader, '/api/academy/material-candidates')).json();
  assert.equal(academy.candidates.length, 1);
  assert.equal(academy.candidates[0].label, '교재 후보');

  // Workspace B sees nothing and cannot capture A's result.
  assert.deepEqual((await (await call(configured, outsider, '/api/knowledge/retrospectives')).json()).records, []);
  assert.equal((await call(configured, outsider, '/api/knowledge/retrospectives', body)).status, 404);

  // F-11 outcome correction marks the stored record stale.
  clock.now += 60_000;
  results.recordOutcome('A', {...notSelected, note: '합성 정정'});
  assert.equal((await (await call(configured, reader, '/api/knowledge/retrospective?opportunityId=OPP-1')).json()).record.outcomeChangedSinceCapture, true);
  const revised = await (await call(configured, curator, '/api/knowledge/retrospectives', body)).json();
  assert.equal(revised.record.revision, 2);
  assert.equal(revised.record.outcome.note, '합성 정정');
  assert.equal(revised.record.outcomeChangedSinceCapture, false);

  for (const path of ['/api/knowledge/retrospectives', '/api/academy/material-candidates']) {
    assert.equal((await call(bare, reader, path)).status, 503, path);
  }
  assert.equal((await call(bare, none, '/api/knowledge/retrospectives')).status, 403, 'scope is checked before 503');
});
