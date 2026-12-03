import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {openPreparationSource} from '../../src/api-v1/preparation-source.mjs';
import {hashToken} from '../../src/api-v1/principals.mjs';
import {OpportunityRevisionStore} from '../../src/opportunity-revision.mjs';
import {makeServer} from '../../src/server.mjs';
import {Store} from '../../src/store.mjs';
import {WorkStore} from '../../src/work.mjs';
import {publicNotices, publicReplayAt} from './p5-public-notices.mjs';

const fixture = name => JSON.parse(readFileSync(
  new URL('../../contracts/v1/fixtures/valid/' + name + '.json', import.meta.url), 'utf8'));
const member = 'usr_example01';
const otherMember = 'usr_other01';

const scholarshipFixture = fixture('opportunity/revision-1');
test('P5-A: synthetic scholarship and SW contest', t => rehearse(t, '2026-12-03T00:00:00Z', [
  scholarshipFixture,
  {...scholarshipFixture, opportunityId: 'OPP-2', category: 'sw_contest', title: '합성 SW 대회'},
]));
test('P5-A: replay two public notices during their original application windows',
  t => rehearse(t, publicReplayAt, publicNotices, {historical: true}));

async function rehearse(t, replayAt, [scholarship, contest], {historical = false} = {}) {
  let now = Date.parse(replayAt);
  const clock = () => now;
  const root = mkdtempSync(join(tmpdir(), 'p5-services-'));
  const enterpriseDir = join(root, 'enterprise');
  const prepDir = join(root, 'prep');
  mkdirSync(prepDir);
  const prepFile = join(prepDir, 'preparation.sqlite');
  const env = {CAREERON_V1_PREPARATION_DIR: prepDir, CAREERON_V1_PREPARATION_WORKSPACE: 'synthetic'};
  const token = randomBytes(32).toString('base64url');
  const principalsConfig = JSON.stringify([{
    id: 'jebris', tokenSha256: hashToken(token),
    scopes: ['opportunity:read', 'prep:write', 'proposal:read', 'decision:write', 'event:read'],
  }]);
  let store = new Store(enterpriseDir, {initialize: true});
  const outboxDb = new DatabaseSync(join(root, 'discord-outbox.sqlite'));
  const deliveries = [];
  const receiver = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    deliveries.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    response.writeHead(204).end();
  });
  await new Promise(resolve => receiver.listen(0, '127.0.0.1', resolve));
  const destination = 'http://127.0.0.1:' + receiver.address().port;
  let server;
  t.after(async () => {
    await stop();
    await new Promise(resolve => receiver.close(resolve));
    outboxDb.close();
    store.close();
    rmSync(root, {recursive: true, force: true, maxRetries: 5});
  });

  const writer = store.authenticate(store.provision({
    id: 'p5-writer', workspace: 'synthetic', scopes: ['work:read', 'work:write'],
  }));
  const project = new WorkStore(store).createProject(writer, {
    requestKey: 'p5-development', project: {title: '합성 SW 대회 검수', kind: 'development', department: 'A'},
  });

  async function start() {
    server = makeServer(store, {
      clock, v1: {env, principalsConfig}, preparationWork: {principal: writer, projectId: project.id},
      discordWebhook: {
        db: outboxDb, includeDecisions: true, intervalMs: 60_000,
        send: body => fetch(destination, {
          method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
        }),
      },
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  }
  async function stop() {
    if (!server) return;
    const running = server;
    server = undefined;
    await running.discordWebhook.stop();
    await new Promise((resolve, reject) => running.close(error => error ? reject(error) : resolve()));
  }
  async function call(path, status, {data, access = token} = {}) {
    const url = 'http://127.0.0.1:' + server.address().port + path;
    const response = await fetch(url, {
      method: data ? 'POST' : 'GET',
      headers: {
        ...(access ? {Authorization: 'Bearer ' + access} : {}),
        ...(data ? {'Content-Type': 'application/json', 'Idempotency-Key': data.requestId ?? data.idempotencyKey} : {}),
      },
      body: data && JSON.stringify(data),
    });
    const body = await response.json();
    assert.ok([status].flat().includes(response.status), path + ' status: ' + JSON.stringify(body));
    return {body, status: response.status, replay: response.headers.get('Idempotent-Replayed')};
  }
  const proposalPath = (id, userRef = member) => '/v1/proposals/' + id + '?userRef=' + userRef;
  const decision = (proposal, action, key, userRef = member) => ({
    schemaVersion: 1, proposalId: proposal.proposalId, version: proposal.version, digest: proposal.digest,
    scope: 'development', userRef, decision: action, idempotencyKey: key,
  });
  const submit = (data, status = 201) => call('/v1/decisions', status, {data});
  const tasks = () => new WorkStore(store).listTasks(writer, project.id);

  await start();
  const db = new DatabaseSync(prepFile);
  try {
    const revisions = new OpportunityRevisionStore(db, 'synthetic', {clock});
    revisions.ingest(scholarship);
    revisions.ingest(contest);
  } finally {
    db.close();
  }

  async function prepare(opportunity, requestId) {
    const path = '/v1/opportunities/' + opportunity.opportunityId;
    assert.equal((await call(path, 401, {access: null})).body.error.code, 'unauthorized');
    const {body: retrieved} = await call(path, 200);
    assert.deepEqual(retrieved, {...opportunity, updatedAt: new Date(clock()).toISOString()});
    const data = {...fixture('prep-request/draft-proposal'), opportunityId: retrieved.opportunityId,
      revision: retrieved.revision, requestId, minimalConditions: {}};
    const {body: receipt} = await call('/v1/prep-requests', 201, {data});
    const replay = await call('/v1/prep-requests', 200, {data});
    assert.equal(replay.replay, 'true');
    assert.deepEqual(replay.body, receipt);
    const receiptPath = '/v1/prep-requests/' + requestId;
    assert.deepEqual((await call(receiptPath + '?userRef=' + member, 200)).body, receipt);
    await call(receiptPath + '?userRef=' + otherMember, 404);

    assert.equal(receipt.proposalIds.length, 2);
    const [a, b] = await Promise.all(receipt.proposalIds.map(async id => (await call(proposalPath(id), 200)).body));
    assert.equal(a.role, b.role);
    assert.equal(a.currentApproach, b.currentApproach);
    assert.notDeepEqual(a.alternatives, b.alternatives);
    assert.ok(a.evidence.some(fact => fact.evidenceRefs.includes(opportunity.deadlines[0].evidenceRefs[0])));
    await call(proposalPath(a.proposalId, otherMember), 404);
    return [a, b];
  }

  const [scholarshipDraft] = await prepare(scholarship, 'PRQ-p5-scholarship');
  assert.deepEqual((await submit(decision(scholarshipDraft, 'approve', 'DEC-p5-scholarship'))).body.createdTaskIds, []);
  assert.deepEqual(tasks(), []);

  const [a, b] = await prepare(contest, 'PRQ-p5-contest');
  assert.deepEqual((await submit(decision(a, 'rework', 'DEC-p5-rework'))).body.createdTaskIds, []);
  assert.deepEqual((await submit(decision(b, 'reject', 'DEC-p5-reject'))).body.createdTaskIds, []);
  assert.deepEqual(tasks(), []);
  const source = openPreparationSource(env, {clock});
  try {
    source.ledger.publishRevision(a.proposalId, member, a.version, {...a, goal: '보완된 합성 SW 검증 목표'});
  } finally {
    source.close();
  }
  const {body: revised} = await call(proposalPath(a.proposalId), 200);
  assert.equal(revised.version, 2);
  assert.equal((await submit(decision(a, 'approve', 'DEC-p5-stale'), 409)).body.error.code, 'version_conflict');
  await submit(decision(revised, 'approve', 'DEC-p5-other', otherMember), 403);
  assert.deepEqual(tasks(), []);

  // Simulate loss of the preparation receipt after the separate WorkStore commit.
  function updatePrep(sql) {
    const connection = new DatabaseSync(prepFile);
    try { connection.exec(sql); } finally { connection.close(); }
  }
  const approve = decision(revised, 'approve', 'DEC-p5-approve');
  updatePrep("CREATE TRIGGER p5_fail_receipt BEFORE UPDATE ON prep_work_delivery BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
  await submit(approve, 500);
  assert.equal(tasks().length, 1);
  const [created] = tasks();
  await stop();

  updatePrep('DROP TRIGGER p5_fail_receipt');
  store.close();
  store = new Store(enterpriseDir);
  await start();
  // The shared feed can commit before the producer's receipt is stored.
  updatePrep("CREATE TRIGGER p5_fail_event_receipt BEFORE INSERT ON prep_decision_event_receipt BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
  await submit(approve, 500);
  const tick = () => server.discordWebhook.runOnce();
  for (let i = 0; i < 4; i++) await tick();
  assert.equal(deliveries.length, 4);
  updatePrep('DROP TRIGGER p5_fail_event_receipt');

  let approvalId;
  for (const replay of await Promise.all([submit(approve, 200), submit(approve, 200)])) {
    approvalId ??= replay.body.decisionId;
    assert.equal(replay.body.decisionId, approvalId);
    assert.equal(replay.replay, 'true');
    assert.deepEqual(replay.body.createdTaskIds, [created.id]);
  }
  assert.deepEqual(tasks().map(task => task.id), [created.id]);
  assert.equal(await tick(), null);

  const {body: feed} = await call('/v1/events?types=decision.recorded', 200);
  assert.equal(feed.items.length, 4);
  assert.ok(feed.items.every(event => event.type === 'decision.recorded' && event.subjectRef.kind === 'decision'));
  assert.deepEqual(feed.items.map(event => event.payload), Array.from({length: 4}, () => ({schemaVersion: 1})));
  const eventIds = feed.items.map(event => event.eventId);
  assert.deepEqual(deliveries.map(message => message.embeds[0].footer.text), eventIds);
  assert.equal(eventIds.filter(id => id === 'EVT-' + approvalId).length, 1);
  assert.ok(deliveries.every(message => message.allowed_mentions.parse.length === 0));

  if (historical) {
    now = Date.parse('2026-12-03T00:00:00Z');
    for (const opportunity of [scholarship, contest]) {
      const data = {...fixture('prep-request/draft-proposal'), opportunityId: opportunity.opportunityId,
        requestId: 'PRQ-expired-' + opportunity.opportunityId, minimalConditions: {}};
      assert.equal((await call('/v1/prep-requests', 422, {data})).body.error.code, 'rule_violation');
    }
    assert.equal(tasks().length, 1);
  }
}
