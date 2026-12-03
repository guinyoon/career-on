import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createPreparationLedger} from '../src/api-v1/preparation.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {createV1Api} from '../src/api-v1/router.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';
import {bindPreparationWork} from '../src/preparation-work.mjs';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';

const fixture = name => JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/' + name + '.json', import.meta.url)));
const request = fixture('prep-request/draft-proposal');
const clock = () => Date.parse('2026-12-03T00:00:00Z');
const decisionFor = (proposal, decision, key) => ({
  schemaVersion: 1, proposalId: proposal.proposalId, version: proposal.version, scope: 'development',
  digest: proposal.digest, decision, userRef: request.userRef, idempotencyKey: key,
});

function setup(t, {category = 'sw_contest', file = ':memory:'} = {}) {
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  const opportunities = new OpportunityRevisionStore(db, 'synthetic', {clock});
  opportunities.ingest({...fixture('opportunity/revision-1'), category});
  const ledger = createPreparationLedger(db, {workspace: 'synthetic', clock});
  const proposals = ledger.accept(request).body.proposalIds.map(id => ledger.proposal(id, request.userRef, null));
  return {ledger, proposals, db, opportunities};
}

async function api(t, preparation, {scope = 'decision:write'} = {}) {
  const tokens = {jebris: randomBytes(32).toString('base64url'), discord: randomBytes(32).toString('base64url')};
  const principalsConfig = JSON.stringify(Object.entries(tokens).map(([id, token]) => ({
    id, tokenSha256: hashToken(token), scopes: [scope],
  })));
  const {handle} = createV1Api({principalsConfig, preparation, clock});
  const server = createServer(handle);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return async (body, {id = 'jebris', key = body.idempotencyKey} = {}) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/v1/decisions', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'Idempotency-Key': key,
        ...(id ? {Authorization: 'Bearer ' + tokens[id]} : {})},
      body: JSON.stringify(body),
    });
    return {status: response.status, replay: response.headers.get('idempotent-replayed'), body: await response.json()};
  };
}

test('approval binds the current proposal to one durable pending work intent across concurrent retries and reopen', async t => {
  const root = mkdtempSync(join(tmpdir(), 'decisions-'));
  const file = join(root, 'preparation.sqlite');
  const {ledger, proposals} = setup(t, {file});
  t.after(() => rmSync(root, {recursive: true, force: true, maxRetries: 5}));
  const call = await api(t, ledger);
  const approval = decisionFor(proposals[0], 'approve', 'DEC-approve-01');
  const calls = await Promise.all(Array.from({length: 5}, () => call(approval)));
  assert.deepEqual(calls.map(result => result.status).sort(), [200, 200, 200, 200, 201]);
  const first = calls.find(result => result.status === 201);
  assert.deepEqual(first.body.createdTaskIds, []);
  assert.match(first.body.pendingWorkIntentId, /^WINT-/u);
  for (const result of calls.filter(result => result.status === 200)) {
    assert.equal(result.replay, 'true');
    assert.deepEqual(result.body, first.body);
  }
  const reopened = new DatabaseSync(file);
  try {
    const restored = createPreparationLedger(reopened, {workspace: 'synthetic', clock});
    const restoredCall = await api(t, restored);
    assert.deepEqual(await restoredCall(approval), {status: 200, replay: 'true', body: first.body});
    assert.equal((await restoredCall({...approval, decision: 'reject'})).body.error.code, 'idempotency_conflict');
    assert.equal((await restoredCall({...approval, idempotencyKey: 'DEC-approve-02'})).body.error.code, 'already_decided');
    const saved = reopened.prepare('SELECT proposal_id, version, proposal_digest, scope, decision FROM prep_decision').all();
    assert.deepEqual(saved.map(row => ({...row})), [{proposal_id: approval.proposalId, version: 1,
      proposal_digest: approval.digest, scope: 'development', decision: 'approve'}]);
    assert.equal(reopened.prepare('SELECT count(*) AS n FROM prep_pending_work').get().n, 1);
    const otherWorkspace = await api(t, createPreparationLedger(reopened, {workspace: 'another', clock}));
    assert.equal((await otherWorkspace(approval)).status, 404);
    assert.equal((await restoredCall({...approval, userRef: 'usr_other01'})).status, 403);
  } finally {
    reopened.close();
  }
});

test('rework, reject and defer create no intent; server publication makes only the revised version approvable', async t => {
  const {ledger, proposals: [a, b], db} = setup(t);
  const call = await api(t, ledger);
  const next = {...a, goal: '수정된 합성 기획안의 검토 기준을 확인한다.'};
  delete next.digest;
  delete next.version;
  delete next.createdAt;
  assert.throws(() => ledger.publishRevision(a.proposalId, request.userRef, 1, next), {code: 'version_conflict'});
  for (const [proposal, decision, key] of [[a, 'defer', 'DEC-defer-0001'], [a, 'rework', 'DEC-rework-01'], [b, 'reject', 'DEC-reject-01']]) {
    const result = await call(decisionFor(proposal, decision, key));
    assert.equal(result.status, 201);
    assert.deepEqual(result.body.createdTaskIds, []);
    assert.equal(result.body.pendingWorkIntentId, undefined);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM prep_pending_work').get().n, 0);
  assert.throws(() => ledger.publishRevision(a.proposalId, request.userRef, 1, {...next, goal: a.goal}), {code: 'invalid_field'});
  const revised = ledger.publishRevision(a.proposalId, request.userRef, 1, next);
  assert.equal(revised.version, 2);
  assert.notEqual(revised.digest, a.digest);
  assert.deepEqual(ledger.proposal(a.proposalId, request.userRef, '1'), a);
  assert.deepEqual(ledger.proposal(a.proposalId, request.userRef, null), revised);
  assert.equal((await call(decisionFor(a, 'approve', 'DEC-old-version'))).body.error.code, 'version_conflict');
  assert.equal((await call(decisionFor(b, 'approve', 'DEC-rejected'))).body.error.code, 'already_decided');
  const approved = await call(decisionFor(revised, 'approve', 'DEC-revised-1'));
  assert.equal(approved.status, 201);
  assert.match(approved.body.pendingWorkIntentId, /^WINT-/u);
  assert.equal(db.prepare('SELECT count(*) AS n FROM prep_pending_work').get().n, 1);
});

test('wrong authority, owner, workspace, digest, opportunity revision and scope cannot authorize work', async t => {
  const {ledger, proposals: [proposal], db, opportunities} = setup(t);
  const call = await api(t, ledger);
  const approval = decisionFor(proposal, 'approve', 'DEC-auth-0001');
  assert.equal((await call(approval, {id: null})).status, 401);
  assert.equal((await call(approval, {id: 'discord'})).status, 403);
  const readOnly = await api(t, ledger, {scope: 'proposal:read'});
  assert.equal((await readOnly(approval)).body.error.code, 'scope_required');
  const unconfigured = await api(t, undefined);
  assert.equal((await unconfigured(approval)).status, 503);
  assert.equal((await call({...approval, userRef: 'usr_other01'})).status, 403);
  const other = await api(t, createPreparationLedger(db, {workspace: 'another', clock}));
  assert.equal((await other(approval)).status, 404);
  assert.equal((await call(approval, {key: 'DEC-header-01'})).status, 400);
  assert.equal((await call({...approval, scope: 'external_submission'})).status, 400);
  assert.equal((await call({...approval, email: 'synthetic@example.invalid'})).status, 422);
  const stale = await call({...approval, digest: 'sha256:' + 'a'.repeat(64)});
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, 'stale_proposal');
  opportunities.ingest({...fixture('opportunity/revision-2-deadline-changed'), category: 'sw_contest'});
  assert.equal((await call(approval)).body.error.code, 'revision_conflict');
  assert.equal(db.prepare('SELECT count(*) AS n FROM prep_pending_work').get().n, 0);
});

test('a proposal with an expired opportunity cannot be newly approved', async t => {
  const {proposals: [proposal], db} = setup(t);
  const expiredClock = () => Date.parse('2026-12-21T00:00:00Z');
  const ledger = createPreparationLedger(db, {workspace: 'synthetic', clock: expiredClock});
  const call = await api(t, ledger);
  const reply = await call(decisionFor(proposal, 'approve', 'DEC-expired-01'));
  assert.equal(reply.status, 409);
  assert.equal(reply.body.error.code, 'revision_conflict');
  assert.equal(db.prepare('SELECT count(*) AS n FROM prep_pending_work').get().n, 0);
});

test('approval rolls back the durable decision when its pending intent insert fails', async t => {
  const {ledger, proposals: [proposal], db} = setup(t);
  const call = await api(t, ledger);
  const approval = decisionFor(proposal, 'approve', 'DEC-rollback-01');
  db.exec("CREATE TRIGGER fail_intent BEFORE INSERT ON prep_pending_work BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
  assert.equal((await call(approval)).status, 500);
  assert.equal(db.prepare('SELECT count(*) AS n FROM prep_decision').get().n, 0);
  db.exec('DROP TRIGGER fail_intent');
  assert.equal((await call(approval)).status, 201);
});

test('scholarship approval records the decision without creating development work', async t => {
  const {ledger, proposals: [proposal], db} = setup(t, {category: 'scholarship'});
  const call = await api(t, ledger);
  const result = await call(decisionFor(proposal, 'approve', 'DEC-scholar-01'));
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.createdTaskIds, []);
  assert.equal(result.body.pendingWorkIntentId, undefined);
  assert.equal(db.prepare('SELECT count(*) AS n FROM prep_decision').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM prep_pending_work').get().n, 0);
});

function workSetup(t) {
  const root = mkdtempSync(join(tmpdir(), 'decision-work-'));
  const store = new Store(join(root, 'enterprise'), {initialize: true});
  t.after(() => {
    store.close();
    rmSync(root, {recursive: true, force: true, maxRetries: 5});
  });
  const token = store.provision({id: 'prep-writer', workspace: 'synthetic', scopes: ['work:read', 'work:write']});
  const work = new WorkStore(store);
  const principal = store.authenticate(token);
  const createProject = requestKey => work.createProject(principal, {
    requestKey, project: {title: '합성 개발 프로젝트', kind: 'development', department: 'A'},
  }).id;
  const projectId = createProject('synthetic-project-1');
  return {
    work, principal, projectId, createProject,
    bind: (project = projectId, workspace = 'synthetic') =>
      bindPreparationWork(store, work, workspace, {principal, projectId: project}),
  };
}

test('SW approval creates one real WorkStore task across replay; other decisions create none', async t => {
  const {db, proposals: [a, b]} = setup(t);
  const {bind, work, principal, projectId} = workSetup(t);
  assert.throws(() => bind(projectId, 'another'), /same workspace/u);
  const ledger = createPreparationLedger(db, {workspace: 'synthetic', clock, preparationWork: bind()});
  const call = await api(t, ledger);
  assert.equal((await call(decisionFor(a, 'rework', 'DEC-actual-rework'))).status, 201);
  assert.equal((await call(decisionFor(b, 'reject', 'DEC-actual-reject'))).status, 201);
  assert.deepEqual(work.listTasks(principal, projectId), []);

  const revised = ledger.publishRevision(a.proposalId, request.userRef, 1, {...a, goal: '합성 검토 단계 개선'});
  const approval = decisionFor(revised, 'approve', 'DEC-actual-approval');
  assert.equal((await call({...approval, userRef: 'usr_other01'})).status, 403);
  assert.equal((await call(decisionFor(a, 'approve', 'DEC-old-actual'))).status, 409);
  assert.deepEqual(work.listTasks(principal, projectId), []);
  const replies = await Promise.all([call(approval), call(approval), call(approval)]);
  assert.deepEqual(replies.map(result => result.status).sort(), [200, 200, 201]);
  const [task] = work.listTasks(principal, projectId);
  assert.match(task.id, /^TASK-/u);
  assert.equal(work.listTasks(principal, projectId).length, 1);
  for (const result of replies) {
    assert.deepEqual(result.body.createdTaskIds, [task.id]);
    assert.equal(result.body.pendingWorkIntentId, undefined);
  }
  const again = await api(t, createPreparationLedger(db, {workspace: 'synthetic', clock}));
  assert.deepEqual((await again(approval)).body.createdTaskIds, [task.id]);
});

test('replay recovers a committed WorkStore task after a lost receipt and blocks a different project', async t => {
  const {db, proposals: [proposal], opportunities} = setup(t);
  const {bind, work, principal, projectId, createProject} = workSetup(t);
  const ledger = createPreparationLedger(db, {workspace: 'synthetic', clock, preparationWork: bind()});
  const call = await api(t, ledger);
  const approval = decisionFor(proposal, 'approve', 'DEC-lost-receipt');
  db.exec("CREATE TRIGGER fail_receipt BEFORE UPDATE ON prep_work_delivery BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
  assert.equal((await call(approval)).status, 500);
  const [task] = work.listTasks(principal, projectId);
  assert.ok(task);
  db.exec('DROP TRIGGER fail_receipt');
  opportunities.ingest({...fixture('opportunity/revision-2-deadline-changed'), category: 'sw_contest'});

  const otherProject = createProject('synthetic-project-2');
  const moved = await api(t, createPreparationLedger(db, {workspace: 'synthetic', clock, preparationWork: bind(otherProject)}));
  assert.equal((await moved(approval)).status, 503);
  assert.deepEqual(work.listTasks(principal, otherProject), []);

  const restored = await api(t, createPreparationLedger(db, {workspace: 'synthetic', clock, preparationWork: bind()}));
  assert.deepEqual((await restored(approval)).body.createdTaskIds, [task.id]);
  assert.equal(work.listTasks(principal, projectId).length, 1);
});

test('an undelivered approval does not create work after its opportunity changes', async t => {
  const {db, proposals: [proposal], opportunities, ledger} = setup(t);
  const {bind, work, principal, projectId} = workSetup(t);
  const pending = await api(t, ledger);
  const approval = decisionFor(proposal, 'approve', 'DEC-pending-stale');
  assert.equal((await pending(approval)).status, 201);
  opportunities.ingest({...fixture('opportunity/revision-2-deadline-changed'), category: 'sw_contest'});

  const connected = await api(t, createPreparationLedger(db, {workspace: 'synthetic', clock, preparationWork: bind()}));
  assert.equal((await connected(approval)).body.error.code, 'revision_conflict');
  assert.deepEqual(work.listTasks(principal, projectId), []);
});
