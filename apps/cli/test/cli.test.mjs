import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {EXIT, main} from '../src/cli.mjs';
import {UNTRUSTED_NOTE} from '../src/format.mjs';
import {OPPORTUNITY, SYNTHETIC_TOKEN, envelope, json, startStub} from './stub-server.mjs';

const entry = fileURLToPath(new URL('../src/index.mjs', import.meta.url));
const FIXED_NOW = () => new Date('2026-12-03T00:00:00Z');

/** Run the CLI in-process against a stub and capture output. Asserts the token never reaches the terminal. */
async function run(stub, argv, {env = {}, cwd = process.cwd(), token = SYNTHETIC_TOKEN} = {}) {
  let stdout = '', stderr = '';
  const fullEnv = {CAREERON_API: stub.baseUrl, ...(token ? {CAREERON_API_TOKEN: token} : {}), ...env};
  const code = await main(argv, {env: fullEnv, stdout: t => { stdout += t; }, stderr: t => { stderr += t; }, cwd, now: FIXED_NOW});
  assert.ok(!stdout.includes(SYNTHETIC_TOKEN), 'token leaked to stdout');
  assert.ok(!stderr.includes(SYNTHETIC_TOKEN), 'token leaked to stderr');
  return {code, stdout, stderr};
}

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'careeron-cli-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return dir;
}

const event = (sequence, type = 'opportunity.revised') => ({
  schemaVersion: 1, eventId: 'EVT-' + sequence, sequence, type,
  subjectRef: {kind: 'opportunity', id: 'OPP-1', revision: 2}, occurredAt: '2026-12-01T10:05:00+09:00',
  payload: {schemaVersion: 1},
});

/** Three pages of events: cursor c1 -> c2 -> c3 (last). */
function pagedEvents(pageSize = 2) {
  return (req, res, url) => {
    if (req.headers.authorization !== 'Bearer ' + SYNTHETIC_TOKEN) return json(res, 401, envelope('unauthorized', 'unauthorized'));
    const cursor = url.searchParams.get('cursor');
    const page = cursor === null ? 0 : Number(cursor.slice(1));
    const items = [1, 2].slice(0, pageSize).map(n => event(page * 2 + n));
    json(res, 200, {schemaVersion: 1, items, nextCursor: 'c' + (page + 1), hasMore: page < 2});
  };
}

test('health needs no token and sends none', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const result = await run(stub, ['health'], {token: null});
  assert.equal(result.code, EXIT.ok);
  assert.match(result.stdout, /status\s+ok/u);
  assert.equal(stub.requests[0].authorization, null);
  const asJson = await run(stub, ['health', '--json'], {token: null});
  assert.equal(JSON.parse(asJson.stdout).status, 'ok');
});

test('whoami shows principal and scopes using the token from the environment', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const result = await run(stub, ['whoami']);
  assert.equal(result.code, EXIT.ok);
  assert.match(result.stdout, /plugin:cli/u);
  assert.match(result.stdout, /opportunity:read, event:read/u);
  assert.equal(stub.requests[0].authorization, 'Bearer ' + SYNTHETIC_TOKEN);
  const missing = await run(stub, ['whoami'], {token: null});
  assert.equal(missing.code, EXIT.usage);
  assert.match(missing.stderr, /CAREERON_API_TOKEN is required/u);
});

test('the token is never accepted on the command line, and the value is not echoed', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const pasted = 'pasted_TOKEN_value_0123456789abcdefghijkl';
  for (const argv of [['whoami', '--token', pasted], ['whoami', '--token=' + pasted], ['events', '--api-token=' + pasted], ['whoami', '--Authorization', pasted]]) {
    const result = await run(stub, argv);
    assert.equal(result.code, EXIT.usage);
    assert.match(result.stderr, /CAREERON_API_TOKEN environment variable/u);
    assert.ok(!result.stderr.includes(pasted) && !result.stdout.includes(pasted));
  }
  const positional = await run(stub, ['whoami', pasted]);
  assert.equal(positional.code, EXIT.usage);
  assert.ok(!positional.stderr.includes(pasted));
  assert.equal(stub.requests.length, 0);
});

test('a server that echoes the token in an error never gets it printed', async t => {
  const stub = await startStub({
    'GET /v1/principal': (req, res) => json(res, 401, envelope('unauthorized', 'bad token ' + req.headers.authorization)),
  });
  t.after(stub.close);
  const result = await run(stub, ['whoami']);
  assert.equal(result.code, EXIT.failed);
  assert.match(result.stderr, /error unauthorized HTTP 401: bad token Bearer \[redacted\]/u);
  assert.match(result.stderr, /correlationId 0b0e5c1e-1111-4222-8333-944455556666/u);
});

test('opportunity prints the record as JSON wrapped with the untrusted-data note', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const result = await run(stub, ['opportunity', 'OPP-1']);
  assert.equal(result.code, EXIT.ok);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.note, UNTRUSTED_NOTE);
  assert.deepEqual(parsed.data, OPPORTUNITY);
  await run(stub, ['opportunity', 'OPP-1', '--revision', '2']);
  assert.deepEqual(stub.requests.at(-1).query, {revision: '2'});
  const missing = await run(stub, ['opportunity', 'OPP-404']);
  assert.equal(missing.code, EXIT.failed);
  assert.match(missing.stderr, /error not_found HTTP 404/u);
  for (const argv of [['opportunity'], ['opportunity', '../x'], ['opportunity', 'OPP-1', '--revision', '0']]) {
    assert.equal((await run(stub, argv)).code, EXIT.usage);
  }
});

test('deadlines prints a table of deadlines; hostile text cannot inject terminal controls', async t => {
  const hostile = {...OPPORTUNITY, title: 'Evil\u001b[2J\u001b]0;owned\u0007 title\r\nFAKE ROW', deadlines: [{...OPPORTUNITY.deadlines[0], type: 'application\u202e'}]};
  const stub = await startStub({'GET /v1/opportunities/OPP-1': (req, res) => json(res, 200, hostile)});
  t.after(stub.close);
  const result = await run(stub, ['deadlines', 'OPP-1']);
  assert.equal(result.code, EXIT.ok);
  assert.match(result.stdout, /DL-application\s+application\s+2026-12-20/u);
  assert.doesNotMatch(result.stdout.replace(/\n/gu, ''), /[\u0000-\u001f\u007f-\u009f\u202a-\u202e]/u);
  assert.ok(!result.stdout.split('\n').some(line => line.startsWith('FAKE ROW')));
  const asJson = await run(stub, ['deadlines', 'OPP-1', '--json']);
  const parsed = JSON.parse(asJson.stdout);
  assert.equal(parsed.data.title, hostile.title);
  assert.deepEqual(Object.keys(parsed.data).sort(), ['deadlines', 'eligibility', 'opportunityId', 'revision', 'schemaVersion', 'sourceRefs', 'state', 'title', 'updatedAt']);
  assert.doesNotMatch(asJson.stdout, /[\u001b\u0007\u202e]/u);
});

test('events: one page with options, or every page with --all', async t => {
  const stub = await startStub({'GET /v1/events': pagedEvents()});
  t.after(stub.close);
  const one = await run(stub, ['events', '--limit', '2', '--types', 'opportunity.revised,opportunity.created', '--cursor', 'c1']);
  assert.equal(one.code, EXIT.ok);
  assert.deepEqual(stub.requests.at(-1).query, {cursor: 'c1', limit: '2', types: 'opportunity.revised,opportunity.created'});
  assert.match(one.stdout, /EVT-3/u);
  assert.match(one.stdout, /nextCursor\s+c2/u);
  const all = await run(stub, ['events', '--all', '--json']);
  const parsed = JSON.parse(all.stdout);
  assert.deepEqual(parsed.data.items.map(item => item.sequence), [1, 2, 3, 4, 5, 6]);
  assert.equal(parsed.data.hasMore, false);
  const capped = await run(stub, ['events', '--all', '--max-pages', '2', '--json']);
  assert.equal(JSON.parse(capped.stdout).data.items.length, 4);
  assert.match(capped.stderr, /--max-pages 2/u);
  for (const argv of [['events', '--limit', '0'], ['events', '--limit', '101'], ['events', '--types', 'nope'], ['events', '--cursor', 'a b'], ['events', '--max-pages', '2'], ['events', '--all', '--cursor', 'c1'], ['events', '--bogus']]) {
    assert.equal((await run(stub, argv)).code, EXIT.usage, argv.join(' '));
  }
});

test('events: an unconfigured feed reports the API error code', async t => {
  const stub = await startStub({'GET /v1/events': (req, res) => json(res, 503, envelope('unavailable', 'event feed is not configured', {retryable: true}))});
  t.after(stub.close);
  const result = await run(stub, ['events']);
  assert.equal(result.code, EXIT.failed);
  assert.match(result.stderr, /error unavailable HTTP 503: event feed is not configured \(retryable\)/u);
});

test('candidates: restricted principals see the 403 from the backend', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const result = await run(stub, ['candidates']);
  assert.equal(result.code, EXIT.failed);
  assert.match(result.stderr, /error forbidden HTTP 403/u);
  assert.deepEqual(stub.requests.at(-1).query, {limit: '50'});
});

test('export writes JSON and CSV files and never overwrites without --force', async t => {
  const stub = await startStub({'GET /v1/events': pagedEvents()});
  t.after(stub.close);
  const dir = await tempDir(t);

  const jsonOut = await run(stub, ['export', 'events', '--out', 'events.json'], {cwd: dir});
  assert.equal(jsonOut.code, EXIT.ok, jsonOut.stderr);
  const exported = JSON.parse(await readFile(join(dir, 'events.json'), 'utf8'));
  assert.equal(exported.resource, 'events');
  assert.equal(exported.exportedAt, '2026-12-03T00:00:00.000Z');
  assert.equal(exported.note, UNTRUSTED_NOTE);
  assert.equal(exported.data.items.length, 6);
  assert.equal(exported.data.complete, true);
  assert.ok(stub.requests.filter(r => r.path === '/v1/events').every(r => r.query.limit === '100'));

  const csvOut = await run(stub, ['export', 'events', '-o', 'events.csv'], {cwd: dir});
  assert.equal(csvOut.code, EXIT.ok);
  const csvText = await readFile(join(dir, 'events.csv'), 'utf8');
  assert.ok(csvText.startsWith('\ufeffsequence,eventId,type,subjectKind,subjectId,subjectRevision,occurredAt\r\n'));
  assert.equal(csvText.trim().split('\r\n').length, 7);

  // Existing file: refused before any request, content untouched.
  await writeFile(join(dir, 'keep.json'), 'precious');
  const before = stub.requests.length;
  const refused = await run(stub, ['export', 'events', '--out', 'keep.json'], {cwd: dir});
  assert.equal(refused.code, EXIT.usage);
  assert.match(refused.stderr, /already exists; pass --force/u);
  assert.equal(await readFile(join(dir, 'keep.json'), 'utf8'), 'precious');
  assert.equal(stub.requests.length, before, 'no request when the target exists');

  const forced = await run(stub, ['export', 'events', '--out', 'keep.json', '--force'], {cwd: dir});
  assert.equal(forced.code, EXIT.ok);
  assert.equal(JSON.parse(await readFile(join(dir, 'keep.json'), 'utf8')).data.items.length, 6);
});

test('export deadlines as CSV is formula-guarded; opportunity and candidates are JSON only', async t => {
  const formula = {...OPPORTUNITY, deadlines: [{...OPPORTUNITY.deadlines[0], deadlineId: '=HYPERLINK("http://evil.example")'}]};
  const stub = await startStub({
    'GET /v1/opportunities/OPP-1': (req, res) => json(res, 200, formula),
    'GET /v1/candidates/ledger': (req, res, url) => {
      const cursor = url.searchParams.get('cursor');
      json(res, 200, cursor === null
        ? {schemaVersion: 1, kind: 'candidate-ledger-page', sources: [], items: [{listingId: 'L1'}], nextCursor: 'n1'}
        : {schemaVersion: 1, kind: 'candidate-ledger-page', sources: [], items: [{listingId: 'L2'}], nextCursor: null});
    },
  });
  t.after(stub.close);
  const dir = await tempDir(t);
  const result = await run(stub, ['export', 'deadlines', 'OPP-1', '--format', 'csv', '--out', 'd.csv'], {cwd: dir});
  assert.equal(result.code, EXIT.ok, result.stderr);
  const text = await readFile(join(dir, 'd.csv'), 'utf8');
  assert.match(text, /OPP-1,2,"'=HYPERLINK\(""http:\/\/evil\.example""\)",application,2026-12-20/u);

  const toStdout = await run(stub, ['export', 'opportunity', 'OPP-1']);
  assert.equal(JSON.parse(toStdout.stdout).data.opportunityId, 'OPP-1');
  assert.equal((await run(stub, ['export', 'opportunity', 'OPP-1', '--format', 'csv'])).code, EXIT.usage);
  assert.equal((await run(stub, ['export', 'opportunity', 'OPP-1', '--types', 'opportunity.revised'])).code, EXIT.usage);
  assert.equal((await run(stub, ['export', 'nothing'])).code, EXIT.usage);
  assert.equal((await run(stub, ['export', 'events', '--force'])).code, EXIT.usage);

  const candidates = await run(stub, ['export', 'candidates', '--out', '-']);
  const parsed = JSON.parse(candidates.stdout);
  assert.deepEqual(parsed.data.items.map(item => item.listingId), ['L1', 'L2']);
  assert.equal(parsed.data.complete, true);
});

test('every command issues only GET requests', async t => {
  const stub = await startStub({'GET /v1/events': pagedEvents()});
  t.after(stub.close);
  const dir = await tempDir(t);
  for (const argv of [['health'], ['whoami'], ['opportunity', 'OPP-1'], ['deadlines', 'OPP-1'], ['events', '--all'], ['candidates'],
    ['export', 'events', '--out', 'e.csv'], ['export', 'deadlines', 'OPP-1'], ['export', 'opportunity', 'OPP-1'], ['export', 'candidates']]) {
    await run(stub, argv, {cwd: dir});
  }
  assert.ok(stub.requests.length >= 10);
  assert.deepEqual([...new Set(stub.requests.map(r => r.method))], ['GET']);
});

test('mobile submit is off by default and uses only the dedicated common-entry bearer when enabled', async t => {
  let submitted;
  const mobileToken = 'synthetic_CLI_mobile_entry_token_0123456789';
  const stub = await startStub({
    'POST /v1/mobile/entry': async (req, res) => {
      let text = ''; for await (const chunk of req) text += chunk;
      submitted = {authorization: req.headers.authorization, body: JSON.parse(text)};
      json(res, 202, {requestId: 'request-test-01', commandId: 'command-test-01', command: 'task.resume', status: 'awaiting_confirmation', requiresConfirmation: true});
    },
    'GET /v1/mobile/commands/command-test-01': (req, res) => json(res, 200, {commandId: 'command-test-01', status: 'awaiting_confirmation'}),
  });
  t.after(stub.close);
  const argv = ['mobile', 'submit', 'task.resume', '--payload', '{"taskId":"task-1","version":2}', '--key', 'cli-resume-0001'];
  const disabled = await run(stub, argv);
  assert.equal(disabled.code, EXIT.usage);
  assert.match(disabled.stderr, /disabled/u);
  assert.equal(stub.requests.length, 0);

  const env = {CAREERON_CLI_MOBILE_ENTRY_ENABLED: 'true', CAREERON_CLI_MOBILE_ENTRY_TOKEN: mobileToken};
  const queued = await run(stub, argv, {env});
  assert.equal(queued.code, EXIT.ok);
  assert.equal(JSON.parse(queued.stdout).status, 'awaiting_confirmation');
  assert.equal(submitted.authorization, 'Bearer ' + mobileToken);
  assert.equal(submitted.body.command, 'task.resume');
  assert.equal(submitted.body.idempotencyKey, 'cli-resume-0001');
  assert.equal(submitted.body.payload.version, 2);
  assert.equal(stub.requests.at(-1).method, 'POST');
  const status = await run(stub, ['mobile', 'status', 'command-test-01'], {env});
  assert.equal(status.code, EXIT.ok);
  assert.equal(JSON.parse(status.stdout).commandId, 'command-test-01');
  assert.equal(stub.requests.at(-1).method, 'GET');
  assert.ok(!queued.stdout.includes(mobileToken) && !queued.stderr.includes(mobileToken));
});

test('help and unknown commands', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const help = await run(stub, ['help']);
  assert.equal(help.code, EXIT.ok);
  for (const name of ['health', 'whoami', 'opportunity', 'deadlines', 'events', 'candidates', 'export']) assert.match(help.stdout, new RegExp('  ' + name + ' ', 'u'));
  assert.equal((await run(stub, ['events', '--help'])).code, EXIT.ok);
  assert.equal((await run(stub, ['frobnicate'])).code, EXIT.usage);
  assert.equal((await run(stub, [])).code, EXIT.usage);
  assert.equal(stub.requests.length, 0);
});

test('the bin runs as a process: exit codes, no token in output, https enforced', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const spawnCli = (argv, env) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entry, ...argv], {env: {PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env}, stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => resolve({code, stdout, stderr}));
  });
  const ok = await spawnCli(['whoami', '--json'], {CAREERON_API: stub.baseUrl, CAREERON_API_TOKEN: SYNTHETIC_TOKEN});
  assert.equal(ok.code, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).principal.id, 'plugin:cli');
  assert.ok(!ok.stdout.includes(SYNTHETIC_TOKEN) && !ok.stderr.includes(SYNTHETIC_TOKEN));
  const insecure = await spawnCli(['whoami'], {CAREERON_API: 'http://example.org', CAREERON_API_TOKEN: SYNTHETIC_TOKEN});
  assert.equal(insecure.code, 2);
  assert.match(insecure.stderr, /must use https/u);
  assert.ok(!insecure.stderr.includes(SYNTHETIC_TOKEN));
});
