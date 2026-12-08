import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {createApiClient} from '../src/http-client.mjs';
import {parseBaseUrl} from '../src/config.mjs';
import {createSession, serveStdio, SUPPORTED_PROTOCOL_VERSIONS, MAX_LINE_BYTES} from '../src/protocol.mjs';
import {TOOLS, UNTRUSTED_NOTE} from '../src/tools.mjs';
import {OPPORTUNITY, SYNTHETIC_TOKEN, startStub} from './stub-server.mjs';

const entry = fileURLToPath(new URL('../src/index.mjs', import.meta.url));

function sessionFor(stub) {
  const client = createApiClient({base: parseBaseUrl(stub.baseUrl), token: SYNTHETIC_TOKEN, timeoutMs: 2000, maxResponseBytes: 65536});
  return createSession({client, secret: SYNTHETIC_TOKEN});
}

async function initialized(session) {
  const response = await session.handle({jsonrpc: '2.0', id: 0, method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'test', version: '0'}}});
  await session.handle({jsonrpc: '2.0', method: 'notifications/initialized'});
  return response;
}

const call = (session, id, name, args) => session.handle({jsonrpc: '2.0', id, method: 'tools/call', params: {name, arguments: args}});
const payloadOf = result => JSON.parse(result.content[0].text);

/** Line-oriented JSON-RPC client over a child process or stream pair. */
function rpcPeer(input, output) {
  let buffer = '';
  const waiting = new Map(), extra = [];
  output.setEncoding('utf8');
  output.on('data', chunk => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      const message = JSON.parse(line);
      if (waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id); } else extra.push(message);
    }
  });
  return {
    extra,
    request(id, method, params) {
      const promise = new Promise(resolve => waiting.set(id, resolve));
      input.write(JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n');
      return promise;
    },
    notify(method, params) { input.write(JSON.stringify({jsonrpc: '2.0', method, params}) + '\n'); },
    raw(text) { input.write(text); },
  };
}

test('stdio end to end: spawned server handshakes, lists tools, calls a tool, answers ping; token never printed', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const child = spawn(process.execPath, [entry], {
    env: {...process.env, CAREERON_MCP_BASE_URL: stub.baseUrl, CAREERON_MCP_TOKEN: SYNTHETIC_TOKEN},
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const peer = rpcPeer(child.stdin, child.stdout);

  const init = await peer.request(1, 'initialize', {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'test', version: '0'}});
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, {tools: {listChanged: false}});
  assert.equal(init.result.serverInfo.name, 'career-on-mcp');
  peer.notify('notifications/initialized');

  const list = await peer.request(2, 'tools/list', {});
  assert.deepEqual(list.result.tools.map(tool => tool.name), TOOLS.map(tool => tool.name));

  const got = await peer.request(3, 'tools/call', {name: 'get_opportunity', arguments: {opportunityId: 'OPP-1'}});
  assert.equal(got.result.isError, false);
  assert.deepEqual(payloadOf(got.result).data, OPPORTUNITY);

  assert.deepEqual((await peer.request(4, 'ping')).result, {});
  child.stdin.end();
  const code = await new Promise(resolve => child.on('close', resolve));
  assert.equal(code, 0);
  assert.equal(peer.extra.length, 0, 'no unsolicited stdout messages');
  assert.ok(!stdout.includes(SYNTHETIC_TOKEN) && !stderr.includes(SYNTHETIC_TOKEN));
  assert.equal(stderr, '');
});

test('enabled mobile MCP uses its distinct credential and submits only the shared pending-entry envelope', async t => {
  let submittedEntry;
  const mobileToken = 'synthetic_MCP_mobile_entry_token_0123456789';
  const stub = await startStub({
    'POST /v1/mobile/entry': async (req, res) => {
      let text = ''; for await (const chunk of req) text += chunk;
      submittedEntry = {authorization: req.headers.authorization, body: JSON.parse(text)};
      const body = JSON.stringify({requestId: 'mcp-request-0001', commandId: 'mcp-command-0001', command: 'task.resume', status: 'awaiting_confirmation', requiresConfirmation: true});
      res.writeHead(202, {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body)}); res.end(body);
    },
  });
  t.after(stub.close);
  const child = spawn(process.execPath, [entry], {
    env: {...process.env, CAREERON_MCP_BASE_URL: stub.baseUrl, CAREERON_MCP_TOKEN: SYNTHETIC_TOKEN,
      CAREERON_MCP_MOBILE_ENTRY_ENABLED: 'true', CAREERON_MCP_MOBILE_ENTRY_TOKEN: mobileToken},
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const peer = rpcPeer(child.stdin, child.stdout);
  await peer.request(1, 'initialize', {protocolVersion: '2025-06-18'});
  peer.notify('notifications/initialized');
  const listed = await peer.request(2, 'tools/list', {});
  assert.equal(listed.result.tools.find(tool => tool.name === 'careeron_mobile_submit').annotations.readOnlyHint, false);
  const result = await peer.request(3, 'tools/call', {name: 'careeron_mobile_submit', arguments: {
    command: 'task.resume', payload: {taskId: 'task-1', version: 5}, idempotencyKey: 'mcp-resume-0001', ttlMs: 30_000,
  }});
  assert.equal(payloadOf(result.result).data.status, 'awaiting_confirmation');
  assert.equal(submittedEntry.authorization, 'Bearer ' + mobileToken);
  assert.equal(submittedEntry.body.command, 'task.resume');
  assert.equal(submittedEntry.body.payload.version, 5);
  assert.equal(stub.requests.filter(request => request.method === 'POST').length, 1);
  child.stdin.end();
  assert.equal(await new Promise(resolve => child.on('close', resolve)), 0);
  assert.ok(!stdout.includes(SYNTHETIC_TOKEN) && !stdout.includes(mobileToken));
  assert.ok(!stderr.includes(SYNTHETIC_TOKEN) && !stderr.includes(mobileToken));
});

test('a bad configuration exits 1 with a value-free message', async () => {
  const child = spawn(process.execPath, [entry], {
    env: {...process.env, CAREERON_MCP_BASE_URL: 'http://example.org', CAREERON_MCP_TOKEN: SYNTHETIC_TOKEN},
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const code = await new Promise(resolve => child.on('close', resolve));
  assert.equal(code, 1);
  assert.match(output, /CAREERON_MCP_BASE_URL must use https/u);
  assert.ok(!output.includes(SYNTHETIC_TOKEN) && !output.includes('example.org'));
});

test('initialize negotiates the protocol version', async t => {
  const stub = await startStub();
  t.after(stub.close);
  for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
    const response = await sessionFor(stub).handle({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: version}});
    assert.equal(response.result.protocolVersion, version);
  }
  const fallback = await sessionFor(stub).handle({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '1999-01-01'}});
  assert.equal(fallback.result.protocolVersion, SUPPORTED_PROTOCOL_VERSIONS[0]);
});

test('JSON-RPC errors: not initialized, unknown method, invalid request, unknown tool, notifications', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const session = sessionFor(stub);
  assert.equal((await session.handle({jsonrpc: '2.0', id: 1, method: 'tools/list'})).error.code, -32600);
  assert.deepEqual((await session.handle({jsonrpc: '2.0', id: 2, method: 'ping'})).result, {});
  await initialized(session);
  assert.equal((await session.handle({jsonrpc: '2.0', id: 3, method: 'resources/list'})).error.code, -32601);
  assert.equal((await session.handle({jsonrpc: '1.0', id: 4, method: 'ping'})).error.code, -32600);
  assert.equal((await session.handle([{jsonrpc: '2.0', id: 5, method: 'ping'}])).error.code, -32600);
  assert.equal((await session.handle({jsonrpc: '2.0', id: {}, method: 'ping'})).error.code, -32600);
  const unknown = await call(session, 6, 'create_opportunity', {});
  assert.equal(unknown.error.code, -32602);
  assert.equal((await session.handle({jsonrpc: '2.0', id: 7, method: 'tools/call', params: {name: 'get_opportunity', arguments: []}})).error.code, -32602);
  assert.equal(await session.handle({jsonrpc: '2.0', method: 'notifications/cancelled', params: {requestId: 1}}), null);
  assert.equal(stub.requests.length, 0);
});

test('stdio framing: parse errors, oversized lines, and concurrent requests', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const input = new PassThrough(), output = new PassThrough();
  const {closed} = serveStdio(sessionFor(stub), {input, output});
  const peer = rpcPeer(input, output);
  await peer.request(1, 'initialize', {protocolVersion: '2025-06-18'});
  peer.raw('{not json\n');
  peer.raw('x'.repeat(MAX_LINE_BYTES + 10) + '\n');
  const [a, b] = await Promise.all([peer.request(2, 'ping'), peer.request(3, 'tools/list')]);
  assert.deepEqual(a.result, {});
  assert.ok(Array.isArray(b.result.tools));
  input.end();
  await closed;
  assert.deepEqual(peer.extra.map(message => [message.id, message.error.code, message.error.message]), [[null, -32700, 'Parse error'], [null, -32700, 'Message too large']]);
});

test('tools/list marks read tools read-only and the opt-in queue tool as a non-executing write', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const session = sessionFor(stub);
  await initialized(session);
  const {tools} = (await session.handle({jsonrpc: '2.0', id: 1, method: 'tools/list'})).result;
  assert.ok(tools.length >= 6);
  for (const tool of tools) {
    assert.equal(tool.annotations.destructiveHint, false, tool.name);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.ok(!('run' in tool) && !('available' in tool), 'internal fields are not exposed');
  }
  assert.ok(tools.filter(tool => !tool.name.startsWith('careeron_mobile_submit')).every(tool => tool.annotations.readOnlyHint));
  assert.equal(tools.find(tool => tool.name === 'careeron_mobile_submit').annotations.readOnlyHint, false);
  assert.equal(tools.find(tool => tool.name === 'careeron_mobile_submit').annotations.destructiveHint, false);
  for (const tool of TOOLS.filter(entry => !entry.available)) {
    assert.match(tool.description, /^\[NOT AVAILABLE YET\]/u);
  }
});

test('every tool issues only GET requests, even with all arguments filled', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const session = sessionFor(stub);
  await initialized(session);
  const samples = {
    get_opportunity: {opportunityId: 'OPP-1', revision: 2},
    get_opportunity_deadlines: {opportunityId: 'OPP-1'},
    list_events: {cursor: 'djEuZXBvY2guMA', limit: 10, types: ['opportunity.revised', 'opportunity.created']},
    get_candidate_ledger_page: {cursor: 'abc', limit: 5},
    list_opportunities: {state: 'open'},
    get_proposal: {proposalId: 'PRP-1'},
    list_project_tasks: {projectId: 'PRJ-1'},
  };
  let id = 10;
  for (const tool of TOOLS.filter(tool => !tool.mobileEntry)) await call(session, id++, tool.name, samples[tool.name] ?? {});
  assert.ok(stub.requests.length >= 6);
  assert.ok(stub.requests.every(request => request.method === 'GET'), JSON.stringify(stub.requests.map(r => r.method)));
  assert.deepEqual(stub.requests.find(r => r.path === '/v1/events').query, {cursor: 'djEuZXBvY2guMA', limit: '10', types: 'opportunity.revised,opportunity.created'});
  assert.deepEqual(stub.requests.find(r => r.path === '/v1/candidates/ledger').query, {cursor: 'abc', limit: '5'});
  assert.deepEqual(stub.requests.find(r => r.path === '/v1/opportunities/OPP-1').query, {revision: '2'});
});

test('mobile submit is disabled without opt-in and an enabled tool only queues a pending owner request', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const disabled = sessionFor(stub);
  await initialized(disabled);
  const refused = payloadOf((await call(disabled, 1, 'careeron_mobile_submit', {command: 'task.resume', payload: {taskId: 'task-1', version: 2}, idempotencyKey: 'mcp-resume-0001'})).result);
  assert.equal(refused.error.code, 'mobile_entry_disabled');
  assert.equal(stub.requests.length, 0);

  const client = createApiClient({base: parseBaseUrl(stub.baseUrl), token: SYNTHETIC_TOKEN, timeoutMs: 2000, maxResponseBytes: 65536});
  const submitted = [];
  const enabled = createSession({client, secret: SYNTHETIC_TOKEN, mobileEntryClient: {submit: async input => {submitted.push(input); return {commandId: 'cmd-test', status: 'awaiting_confirmation', requiresConfirmation: true};}}});
  await initialized(enabled);
  const tool = TOOLS.find(entry => entry.name === 'careeron_mobile_submit');
  assert.equal(tool.annotations.readOnlyHint, false);
  const result = payloadOf((await call(enabled, 2, 'careeron_mobile_submit', {command: 'task.resume', payload: {taskId: 'task-1', version: 2}, idempotencyKey: 'mcp-resume-0001'})).result);
  assert.equal(result.data.status, 'awaiting_confirmation');
  assert.equal(submitted[0].command, 'task.resume');
  assert.equal(submitted[0].idempotencyKey, 'mcp-resume-0001');
  assert.equal(stub.requests.length, 0, 'the injected entry client owns the only write path');
  const malformed = await call(enabled, 3, 'careeron_mobile_submit', {command: 'delete.everything', payload: {}, idempotencyKey: 'mcp-resume-0002'});
  assert.equal(malformed.result.isError, true);
  assert.equal(submitted.length, 1);
});

test('tool results label API data untrusted and return it as data', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const session = sessionFor(stub);
  await initialized(session);
  const full = payloadOf((await call(session, 1, 'get_opportunity', {opportunityId: 'OPP-1'})).result);
  assert.equal(full.note, UNTRUSTED_NOTE);
  assert.equal(full.data.title, OPPORTUNITY.title, 'injected text is returned verbatim as data, not acted on');
  const deadlines = payloadOf((await call(session, 2, 'get_opportunity_deadlines', {opportunityId: 'OPP-1'})).result).data;
  assert.deepEqual(Object.keys(deadlines).sort(), ['deadlines', 'eligibility', 'opportunityId', 'revision', 'schemaVersion', 'sourceRefs', 'state', 'title', 'updatedAt']);
  assert.deepEqual(deadlines.deadlines, OPPORTUNITY.deadlines);
  // Only the two GETs above: the injected text triggered nothing else.
  assert.equal(stub.requests.length, 2);
});

test('API errors and unavailable tools become isError results with stable codes and no token', async t => {
  const stub = await startStub({
    'GET /v1/events': (req, res) => {
      res.writeHead(503, {'Content-Type': 'application/json', 'Retry-After': '60'});
      res.end(JSON.stringify({schemaVersion: 1, error: {code: 'unavailable', message: 'event feed is not configured ' + req.headers.authorization, retryable: true}, correlationId: '0b0e5c1e-1111-4222-8333-944455556666'}));
    },
  });
  t.after(stub.close);
  const session = sessionFor(stub);
  await initialized(session);
  const results = [
    await call(session, 1, 'list_events', {}),
    await call(session, 2, 'get_candidate_ledger_page', {}),
    await call(session, 3, 'get_opportunity', {opportunityId: 'OPP-404'}),
    await call(session, 4, 'list_opportunities', {}),
    await call(session, 5, 'get_opportunity', {opportunityId: '../api'}),
    await call(session, 6, 'get_opportunity', {opportunityId: 'OPP-1', extra: true}),
    await call(session, 7, 'list_events', {types: ['opportunity.revised', 'opportunity.revised']}),
  ].map(response => response.result);
  for (const result of results) {
    assert.equal(result.isError, true);
    assert.ok(!result.content[0].text.includes(SYNTHETIC_TOKEN));
  }
  const errors = results.map(result => payloadOf(result).error);
  assert.deepEqual(errors.map(error => error.code), ['unavailable', 'forbidden', 'not_found', 'not_found', 'invalid_arguments', 'invalid_arguments', 'invalid_arguments']);
  assert.equal(errors[0].retryable, true);
  assert.equal(errors[0].status, 503);
  assert.equal(errors[0].correlationId, '0b0e5c1e-1111-4222-8333-944455556666');
  assert.equal(errors[1].status, 403);
  // Enabled list performs its read; invalid arguments never reach the network.
  assert.deepEqual(stub.requests.map(r => r.path), ['/v1/events', '/v1/candidates/ledger', '/v1/opportunities/OPP-404', '/v1/opportunities']);
});

test('the health tool sends no token', async t => {
  const stub = await startStub();
  t.after(stub.close);
  const session = sessionFor(stub);
  await initialized(session);
  const result = (await call(session, 1, 'careeron_health', {})).result;
  assert.equal(result.isError, false);
  assert.equal(payloadOf(result).data.status, 'ok');
  assert.equal(stub.requests[0].authorization, null);
});
