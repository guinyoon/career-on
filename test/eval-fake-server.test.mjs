// P4-A acceptance 4: the evaluation CLI against a local fake AI Hub server with the synthetic set.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {EXTRACTION_FIELDS} from '../src/eval/opportunity-extraction.mjs';
import {main} from '../src/eval/run-opportunity-eval.mjs';

const datasetPath = new URL('../src/eval/fixtures/synthetic-opportunities.json', import.meta.url);
const dataset = JSON.parse(readFileSync(datasetPath, 'utf8'));
const KEY = 'synthetic-fake-server-key';

const answer = (facts, mutate = f => f) => JSON.stringify({facts: EXTRACTION_FIELDS.map(field => {
  const fact = facts.find(f => f.field === field);
  return fact ? mutate({field, status: 'confirmed', value: fact.value, quote: fact.quote}) : {field, status: 'unknown', value: null, quote: null};
})});

async function fakeHub(t, mode) {
  const requests = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      requests.push({path: req.url, auth: req.headers.authorization, body});
      const user = body.messages.find(m => m.role === 'user').content;
      const c = dataset.cases.find(x => user.includes(x.text.split('\n')[0]));
      const content = mode === 'honest' ? answer(c.expected.facts)
        // Invents a prize with a quote that is not in the posting.
        : answer([...c.expected.facts.filter(f => f.field !== 'prize'), {field: 'prize', value: '500만 원', quote: '상금은 500만 원입니다.'}]);
      res.writeHead(200, {'content-type': 'application/json'});
      res.end(JSON.stringify({choices: [{message: {content}, finish_reason: 'stop'}], usage: {prompt_tokens: 100, completion_tokens: 50}}));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  // Each fake hub gets its own usage ledger root so live runs never touch the working tree.
  const dataRoot = mkdtempSync(join(tmpdir(), 'p4a-ledger-'));
  t.after(() => rmSync(dataRoot, {recursive: true, force: true}));
  return {requests, dataRoot, baseUrl: `http://127.0.0.1:${server.address().port}/v1`};
}

function run(argv, {baseUrl, key = KEY, dataRoot, budgetEnv = {}} = {}) {
  const out = [], err = [];
  const env = baseUrl ? {AIHUB_API_KEY: key, AIHUB_BASE_URL: baseUrl, ...budgetEnv} : {};
  const args = dataRoot ? [...argv, '--data-root', dataRoot] : argv;
  return main(args, {env, stdout: s => out.push(s), stderr: s => err.push(s), adapterOptions: {allowLoopbackHttp: true}})
    .then(code => ({code, out: out.join(''), err: err.join('')}));
}

test('honest fake model passes the gate; report has metrics and no key', async t => {
  const hub = await fakeHub(t, 'honest');
  const dir = mkdtempSync(join(tmpdir(), 'p4a-eval-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const out = join(dir, 'report.json');
  const r = await run(['--dataset', fileURLToPath(datasetPath), '--live', '--approval', 'synthetic-test', '--out', out], hub);
  assert.equal(r.code, 0, r.err);
  assert.equal(hub.requests.length, 5);
  assert.ok(hub.requests.every(q => q.path === '/v1/chat/completions' && q.auth === 'Bearer ' + KEY && q.body.chat_template_kwargs.enable_thinking === false));
  // The posting's contact email is redacted before sending.
  assert.ok(hub.requests.every(q => !JSON.stringify(q.body).includes('contest-office@example.invalid')));
  const report = readFileSync(out, 'utf8');
  assert.equal(report.includes(KEY), false);
  const {summary} = JSON.parse(report);
  assert.equal(summary.unsupportedConfirmed, 0);
  assert.equal(summary.quoteMatchRate, 1);
  assert.equal(summary.formatValidRate, 1);
  assert.equal(summary.gate.passed, true);
  assert.equal(summary.promptTokens, 500);
});

test('fabricating fake model is caught: "확정했지만 근거 없음" counted and gate fails', async t => {
  const hub = await fakeHub(t, 'fabricating');
  const r = await run(['--dataset', fileURLToPath(datasetPath), '--live', '--approval', 'synthetic-test'], hub);
  assert.equal(r.code, 1);
  const {summary} = JSON.parse(r.out);
  assert.equal(summary.unsupportedConfirmed, 5);
  assert.equal(summary.acceptedUnsupported, 0); // the code gate never lets them through
  assert.ok(summary.quoteMatchRate < 1);
  assert.equal(summary.gate.passed, false);
});

test('dry run makes zero calls; live mode requires approval and a configured key', async t => {
  const hub = await fakeHub(t, 'honest');
  const path = fileURLToPath(datasetPath);
  const dry = await run(['--dataset', path], hub);
  assert.equal(dry.code, 0);
  assert.equal(JSON.parse(dry.out).modelCalls, 0);
  assert.equal((await run(['--dataset', path, '--live'], hub)).code, 2);
  const missing = await run(['--dataset', path, '--live', '--approval', 'synthetic-test']);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /unconfigured/u);
  assert.equal(hub.requests.length, 0);
});

test('live runs spend through the P4-C ledger: usage recorded without text, budget stops further cases', async t => {
  const hub = await fakeHub(t, 'honest');
  const path = fileURLToPath(datasetPath);
  // Per-call estimate = input cap 2000 + 500 output = 2,500 credits; each fake call bills 150 (100 + 50 tokens).
  // Limit 2,700: case 1 (0 + 2,500) and case 2 (150 + 2,500) fit; case 3 (300 + 2,500) is refused unsent.
  const r = await run(['--dataset', path, '--live', '--approval', 'synthetic-test'], {...hub, budgetEnv: {CAREERON_AI_CREDIT_DAILY_LIMIT: '2700'}});
  assert.equal(r.code, 1);
  assert.equal(hub.requests.length, 2);
  const {summary} = JSON.parse(r.out);
  assert.deepEqual(summary.failures.map(f => f.reason), ['budget_exhausted', 'budget_exhausted', 'budget_exhausted']);
  const stored = readFileSync(join(hub.dataRoot, 'ai-usage', 'ledger.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const usage = stored.filter(x => x.type === 'usage');
  assert.equal(usage.length, 2);
  assert.ok(usage.every(x => x.caller === 'backend' && x.kind === 'chat' && x.model === 'flash-next' && x.credits === 150 && x.cached === false));
  const raw = readFileSync(join(hub.dataRoot, 'ai-usage', 'ledger.jsonl'), 'utf8');
  assert.equal(raw.includes(KEY), false);
  assert.equal(dataset.cases.some(c => raw.includes(c.text.split('\n')[0])), false, 'no posting text in the ledger');
});
