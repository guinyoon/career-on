// X-7 against the real /v1 router and candidate ledger (in-memory SQLite, synthetic per-run token).
// Proves the extension's batch is accepted by the existing ingest route and stays an unverified
// candidate: no opportunity revision is created.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createV1Api} from '../../../src/api-v1/router.mjs';
import {hashToken} from '../../../src/api-v1/principals.mjs';
import {candidateLedgerSource} from '../../../src/api-v1/candidates.mjs';
import {CANDIDATE_LEDGER_SCHEMA} from '../../../src/candidate-ledger-schema.mjs';
import {buildCandidateBatch, PRODUCER} from '../extension/lib/candidate.js';
import {submitCandidateBatch} from '../extension/lib/client.js';

async function backend(t, {extensionOrigins} = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(CANDIDATE_LEDGER_SCHEMA);
  const token = randomBytes(32).toString('base64url');
  const reader = randomBytes(32).toString('base64url');
  const ledger = candidateLedgerSource(db, 'ws-x7-test', {clock: () => Date.parse('2026-12-05T00:00:00Z')});
  // Write scopes are not allowed for `ext:` principals; the extension is a `plugin:` client with one scope.
  const principalsConfig = JSON.stringify([
    {id: 'plugin:browser-extension', scopes: ['candidate:ingest'], tokenSha256: hashToken(token)},
    {id: 'discord', scopes: ['opportunity:read'], tokenSha256: hashToken(reader)},
  ]);
  const api = createV1Api({env: {}, principalsConfig, extensionOrigins, candidates: ledger});
  const server = createServer((req, res) => api.handle(req, res));
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => server.close(ok)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {origin, base: {origin, pathPrefix: ''}, token, reader, ledger};
}

test('the real ingest route accepts the extension batch once and replays a resend', async t => {
  const server = await backend(t);
  const batch = await buildCandidateBatch({sourceUrl: 'https://example.org/contest/77', title: '합성 SW 공모전', now: new Date('2026-12-05T00:00:00Z')});
  const first = await submitCandidateBatch({base: server.base, token: server.token, batch});
  assert.equal(first.state, 'pending_official_verification');
  assert.equal(first.accepted, 1);
  assert.equal(first.replayed, false);
  const again = await submitCandidateBatch({base: server.base, token: server.token, batch});
  assert.equal(again.replayed, true);
  assert.equal(again.payloadDigest, first.payloadDigest);
  // A different body under the same key is a conflict, never a second record.
  const conflict = await submitCandidateBatch({base: server.base, token: server.token, batch: {...batch, candidates: [{...batch.candidates[0], title: '바뀐 제목'}]}}).catch(e => e);
  assert.equal(conflict.code, 'idempotency_conflict');

  const response = await fetch(server.origin + '/v1/candidates/ledger', {headers: {Authorization: 'Bearer ' + server.reader}});
  const view = await response.json();
  assert.equal(response.status, 200);
  assert.equal(view.candidates.length, 1);
  const [row] = view.candidates;
  assert.equal(row.producer, PRODUCER);
  assert.equal(row.listingId, batch.candidates[0].listingId);
  assert.equal(row.sourceUrl, 'https://example.org/contest/77');
  assert.equal(row.lastBatchId, batch.batchId);
  // The extension's producer is always partial, so it never supports a "no new postings" claim.
  assert.equal(view.sources.find(s => s.producer === PRODUCER).sourceHealth, 'partial');
  assert.equal(view.allSourcesComplete, false);
  // Still only a candidate: the ledger row carries no verification state or opportunity id.
  assert.deepEqual(Object.keys(row).filter(key => /verif|opportunity|revision/iu.test(key)), []);
});

test('personal data in the title is refused by the backend guard with a fixed message', async t => {
  const server = await backend(t);
  const batch = await buildCandidateBatch({sourceUrl: 'https://example.org/c', title: '문의 someone@example.org', now: new Date()});
  const error = await submitCandidateBatch({base: server.base, token: server.token, batch}).catch(e => e);
  assert.equal(error.code, 'personal_data_forbidden');
  assert.ok(!error.message.includes('someone@example.org'));
});

test('a token without candidate:ingest is refused', async t => {
  const server = await backend(t);
  const batch = await buildCandidateBatch({sourceUrl: 'https://example.org/c', title: 't', now: new Date()});
  assert.equal((await submitCandidateBatch({base: server.base, token: server.reader, batch}).catch(e => e)).code, 'scope_required');
});

// A browser adds `Origin: chrome-extension://<id>` to the extension's POST. The router refuses every Origin
// unless the extension id is in CAREERON_V1_EXTENSION_ORIGINS (proposal pending founder decision; default empty).
const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const browserFetch = (url, options) => fetch(url, {...options, headers: {...options.headers, Origin: 'chrome-extension://' + EXTENSION_ID}});

test('with the default empty allowlist a browser-origin submission is refused (403 forbidden)', async t => {
  const server = await backend(t);
  const batch = await buildCandidateBatch({sourceUrl: 'https://example.org/c', title: 't', now: new Date()});
  const error = await submitCandidateBatch({base: server.base, token: server.token, batch, fetchImpl: browserFetch}).catch(e => e);
  assert.equal(error.code, 'forbidden');
  assert.equal(error.status, 403);
});

test('with this extension id allowlisted the browser-origin submission is accepted as pending', async t => {
  const server = await backend(t, {extensionOrigins: EXTENSION_ID});
  const batch = await buildCandidateBatch({sourceUrl: 'https://example.org/c', title: 't', now: new Date()});
  const result = await submitCandidateBatch({base: server.base, token: server.token, batch, fetchImpl: browserFetch});
  assert.equal(result.state, 'pending_official_verification');
  // The allowlist admits only plugin:browser-extension: another token with the same origin stays 403.
  const other = await submitCandidateBatch({base: server.base, token: server.reader, batch, fetchImpl: browserFetch}).catch(e => e);
  assert.equal(other.code, 'forbidden');
});
