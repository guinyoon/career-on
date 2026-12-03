import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {hashToken} from '../src/api-v1/principals.mjs';
import {createV1Api} from '../src/api-v1/router.mjs';
import {createPreparationLedger} from '../src/api-v1/preparation.mjs';
import {V1_API_SCHEMA} from '../src/v1-api-schema.mjs';
import {makeServer} from '../src/server.mjs';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';

const fixture = name => JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/' + name + '.json', import.meta.url)));
const request = fixture('prep-request/draft-proposal');
const clock = () => Date.parse('2026-12-03T00:00:00Z');

async function api(t, preparation, db) {
  const jebris = randomBytes(32).toString('base64url');
  const discord = randomBytes(32).toString('base64url');
  const principalsConfig = JSON.stringify([
    {id: 'jebris', tokenSha256: hashToken(jebris), scopes: ['prep:write', 'proposal:read']},
    {id: 'discord', tokenSha256: hashToken(discord), scopes: ['prep:write', 'proposal:read']},
  ]);
  const {handle} = createV1Api({principalsConfig, preparation, clock, db});
  const server = createServer(handle);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  return (path, {body, token = jebris, key = body?.requestId} = {}) => fetch(root + path, {
    method: body ? 'POST' : 'GET',
    headers: {...(body ? {'Content-Type': 'application/json', 'Idempotency-Key': key} : {}),
      Authorization: 'Bearer ' + (token === 'discord' ? discord : token)},
    body: body && JSON.stringify(body),
  });
}

function sources(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(V1_API_SCHEMA);
  const opportunities = new OpportunityRevisionStore(db, 'synthetic', {clock});
  opportunities.ingest(fixture('opportunity/revision-1'));
  const ledger = workspace => createPreparationLedger(db, {workspace, clock});
  return {db, ledger, opportunities};
}

const path = '/v1/prep-requests';
const ref = '?userRef=' + request.userRef;
const first = request.requestId;

test('HTTP creates one preparation record, returns both drafts and replays across API recreation', async t => {
  const {ledger} = sources(t);
  const call = await api(t, ledger('synthetic'));
  const created = await call(path, {body: request});
  assert.equal(created.status, 201);
  const record = await created.json();
  assert.match(record.taskId, /^TSK-/);
  assert.equal(record.proposalIds.length, 2);
  assert.equal(record.state, 'proposal_ready');
  assert.equal(JSON.stringify(record).includes(request.userRef), false);
  for (const client of [call, await api(t, ledger('synthetic'))]) {
    const replay = await client(path, {body: request});
    assert.equal(replay.status, 200);
    assert.equal(replay.headers.get('idempotent-replayed'), 'true');
    assert.deepEqual(await replay.json(), record);
  }
  assert.deepEqual(await (await call(path + '/' + first + ref)).json(), record);
  const proposal = await call('/v1/proposals/' + record.proposalIds[0] + ref);
  assert.equal(proposal.status, 200);
  assert.equal((await proposal.json()).proposalId, record.proposalIds[0]);
});

test('HTTP keeps ownership and workspace scope, rejects mismatches and stale revision', async t => {
  const {ledger, opportunities} = sources(t);
  const call = await api(t, ledger('synthetic'));
  const created = await (await call(path, {body: request})).json();
  assert.equal((await call(path, {body: request, token: 'discord'})).status, 403);
  assert.equal((await call(path + '/' + first + '?userRef=usr_different')).status, 404);
  assert.equal((await call('/v1/proposals/' + created.proposalIds[0] + '?userRef=usr_different')).status, 404);
  const other = await api(t, ledger('another-workspace'));
  assert.equal((await other(path + '/' + first + ref)).status, 404);
  assert.equal((await call(path, {body: request, key: 'another-key'})).status, 400);
  assert.equal((await call(path, {body: {...request, minimalConditions: {teamSize: 4}}})).status, 409);
  opportunities.ingest(fixture('opportunity/revision-2-deadline-changed'));
  assert.equal((await call(path, {body: {...request, requestId: 'PRQ-stale-01'}})).status, 409);
  assert.equal((await call(path + '/PRQ-stale-01' + ref)).status, 404);
  assert.equal((await call(path, {body: {...request, requestId: 'PRQ-private-01', email: 'fixture@example.invalid'}})).status, 422);
});

test('HTTP fails closed when the preparation ledger is unavailable', async t => {
  const call = await api(t, undefined);
  assert.equal((await call(path, {body: request})).status, 503);
});

test('request replay stays scoped if the shared HTTP database is reused', async t => {
  const {db, ledger} = sources(t);
  const firstClient = await api(t, ledger('synthetic'), db);
  assert.equal((await firstClient(path, {body: request})).status, 201);
  const secondClient = await api(t, ledger('another-workspace'), db);
  assert.equal((await secondClient(path, {body: request})).status, 404);
  const separate = new OpportunityRevisionStore(db, 'another-workspace', {clock});
  separate.ingest(fixture('opportunity/revision-1'));
  assert.equal((await secondClient(path, {body: request})).status, 201);
});

test('SQLite rolls back both drafts after an insert failure and reopens the committed result', t => {
  const root = mkdtempSync(join(tmpdir(), 'prep-ledger-'));
  const file = join(root, 'prep.sqlite');
  const db = new DatabaseSync(file);
  let reopened;
  try {
    const opportunities = new OpportunityRevisionStore(db, 'synthetic', {clock});
    opportunities.ingest(fixture('opportunity/revision-1'));
    const ledger = createPreparationLedger(db, {workspace: 'synthetic', clock});
    db.exec("CREATE TRIGGER fail_second BEFORE INSERT ON prep_proposal WHEN NEW.ordinal=1 BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
    assert.throws(() => ledger.accept(request), /synthetic failure/);
    assert.throws(() => ledger.get(request.requestId, request.userRef), {status: 404});
    assert.equal(db.prepare('SELECT count(*) AS count FROM prep_proposal').get().count, 0);
    db.exec('DROP TRIGGER fail_second');
    const firstResult = ledger.accept(request).body;
    const saved = db.prepare('SELECT opportunity_id, opportunity_revision, stages FROM prep_request').get();
    assert.equal(saved.opportunity_id, request.opportunityId);
    assert.equal(saved.opportunity_revision, request.revision);
    assert.deepEqual(JSON.parse(saved.stages).map(stage => stage.id), ['research', 'application_support', 'review']);
    reopened = new DatabaseSync(file);
    const restored = createPreparationLedger(reopened, {workspace: 'synthetic', clock});
    assert.deepEqual(restored.get(request.requestId, request.userRef), firstResult);
    assert.equal(restored.accept(request).status, 200);
    assert.equal(restored.proposal(firstResult.proposalIds[0], request.userRef, '1').proposalId, firstResult.proposalIds[0]);
  } finally {
    reopened?.close();
    db.close();
    rmSync(root, {recursive: true, force: true, maxRetries: 5});
  }
});

test('default server activates preparation only with its dedicated workspace and directory', async () => {
  const root = mkdtempSync(join(tmpdir(), 'prep-server-'));
  const enterprise = join(root, 'enterprise');
  const preparation = join(root, 'preparation');
  mkdirSync(preparation);
  const file = join(preparation, 'preparation.sqlite');
  const token = randomBytes(32).toString('base64url');
  const principalsConfig = JSON.stringify([{id: 'jebris', tokenSha256: hashToken(token),
    scopes: ['prep:write', 'proposal:read', 'opportunity:read', 'decision:write']}]);
  let store = new Store(enterprise, {initialize: true});
  let server;
  async function start(env, preparationWork) {
    server = makeServer(store, {clock, v1: {env, principalsConfig}, preparationWork});
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port;
    return (path, data) => fetch(url + path, {
      method: data ? 'POST' : 'GET',
      headers: {Authorization: 'Bearer ' + token,
        ...(data ? {'Content-Type': 'application/json', 'Idempotency-Key': data.requestId ?? data.idempotencyKey} : {})},
      body: data && JSON.stringify(data),
    });
  }
  async function stop() {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      server = undefined;
    }
  }
  try {
    let call = await start({});
    assert.equal((await call(path, request)).status, 503);
    assert.equal(existsSync(file), false);
    await stop();

    const env = {CAREERON_V1_PREPARATION_DIR: preparation, CAREERON_V1_PREPARATION_WORKSPACE: 'synthetic'};
    assert.throws(() => makeServer(store, {clock, v1: {env, opportunities: {get: () => null}}}),
      /same opportunity source/);
    assert.equal(existsSync(file), false);
    assert.throws(() => makeServer(store, {clock, v1: {env: {CAREERON_V1_PREPARATION_DIR: preparation}}}),
      /directory and workspace/);
    linkSync(join(enterprise, 'enterprise.sqlite'), file);
    assert.throws(() => makeServer(store, {clock, v1: {env}}), /linked preparation database/);
    rmSync(file);
    const foreign = new DatabaseSync(file);
    foreign.exec('CREATE TABLE unrelated (id INTEGER PRIMARY KEY)');
    foreign.close();
    assert.throws(() => makeServer(store, {clock, v1: {env}}), /not a preparation database/);
    rmSync(file);
    call = await start(env);
    assert.equal((await call(path, request)).status, 404);
    const db = new DatabaseSync(file);
    try {
      new OpportunityRevisionStore(db, 'other', {clock}).ingest(fixture('opportunity/revision-1'));
      assert.equal((await call(path, request)).status, 404);
      new OpportunityRevisionStore(db, 'synthetic', {clock}).ingest({...fixture('opportunity/revision-1'), category: 'sw_contest'});
    } finally {
      db.close();
    }
    assert.equal((await call('/v1/opportunities/' + request.opportunityId)).status, 200);
    const initial = await call(path, request);
    assert.equal(initial.status, 201);
    const result = await initial.json();
    await stop();
    store.close();
    store = new Store(enterprise);
    call = await start(env);
    assert.deepEqual(await (await call(path + '/' + first + ref)).json(), result);
    assert.equal((await call(path, request)).status, 200);
    assert.equal(store.db.prepare("SELECT name FROM sqlite_schema WHERE name='prep_request'").get(), undefined);
    await stop();

    const work = new WorkStore(store);
    const writer = store.authenticate(store.provision({
      id: 'synthetic-preparation-writer', workspace: 'synthetic', scopes: ['work:read', 'work:write'],
    }));
    const projectId = work.createProject(writer, {
      requestKey: 'project-preparation', project: {title: '합성 SW', kind: 'development', department: 'A'},
    }).id;
    assert.throws(() => makeServer(store, {
      clock, v1: {env: {}, principalsConfig}, preparationWork: {principal: writer, projectId},
    }), /dedicated preparation source/u);
    call = await start(env, {principal: writer, projectId});
    const proposal = await (await call('/v1/proposals/' + result.proposalIds[0] + ref)).json();
    const approval = {
      schemaVersion: 1, proposalId: proposal.proposalId, version: proposal.version, digest: proposal.digest,
      userRef: request.userRef, scope: 'development', decision: 'approve', idempotencyKey: 'DEC-server-path',
    };
    const approved = await call('/v1/decisions', approval);
    assert.equal(approved.status, 201);
    const resultBody = await approved.json();
    assert.equal(resultBody.createdTaskIds.length, 1);
    assert.deepEqual(work.listTasks(writer, projectId).map(task => task.id), resultBody.createdTaskIds);

    await stop();
    store.close();
    store = new Store(enterprise);
    call = await start(env, {principal: writer, projectId});
    const replay = await call('/v1/decisions', approval);
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), resultBody);
    assert.equal(new WorkStore(store).listTasks(writer, projectId).length, 1);
  } finally {
    await stop();
    store.close();
    rmSync(root, {recursive: true, force: true, maxRetries: 5});
  }
});
