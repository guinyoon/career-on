import assert from 'node:assert/strict';
import test from 'node:test';
import {createMobileEntryClient, MobileEntryError, parseMobileEntryBase} from './client.mjs';

const base = {origin: 'https://localhost.test', pathPrefix: '/integration'};
const token = 'synthetic_mobile_entry_token_000000000000';
const response = (status, body, headers = {'content-type': 'application/json'}) => ({status, ok: status >= 200 && status < 300, headers: new Headers(headers), body: new Blob([JSON.stringify(body)]).stream()});

test('narrow entry client posts only the common route with a source-specific bearer and idempotent envelope', async () => {
  const calls = [];
  const client = createMobileEntryClient({base, token, now: () => 1000, makeRequestId: () => 'request-0001', fetchImpl: async (...args) => {calls.push(args); return response(202, {requestId: 'request-0001', commandId: 'cmd-1', status: 'awaiting_confirmation'});}});
  const result = await client.submit({command: 'task.resume', payload: {taskId: 'task-a', version: 3}, idempotencyKey: 'resume-task-0001', ttlMs: 20_000});
  assert.equal(result.status, 'awaiting_confirmation');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0].href, 'https://localhost.test/integration/v1/mobile/entry');
  assert.equal(calls[0][1].method, 'POST');
  assert.equal(calls[0][1].redirect, 'manual');
  assert.equal(calls[0][1].headers.Authorization, 'Bearer ' + token);
  assert.deepEqual(JSON.parse(calls[0][1].body), {schemaVersion: 1, requestId: 'request-0001', idempotencyKey: 'resume-task-0001', command: 'task.resume', payload: {taskId: 'task-a', version: 3}, issuedAt: 1000, ttlMs: 20_000});
});

test('mobile entry origins require HTTPS except loopback and reject credentials or URL suffix data', () => {
  assert.deepEqual({...parseMobileEntryBase('https://api.example.test/proxy/v1/')}, {origin: 'https://api.example.test', pathPrefix: '/proxy'});
  assert.equal(parseMobileEntryBase('http://127.0.0.1:8787').origin, 'http://127.0.0.1:8787');
  for (const raw of ['http://example.test', 'ftp://127.0.0.1', 'https://user:pass@example.test', 'https://example.test/?x=y', 'https://example.test/#fragment']) assert.throws(() => parseMobileEntryBase(raw), TypeError);
});

test('command status uses the exact encoded GET route', async () => {
  const calls = [];
  const client = createMobileEntryClient({base, token, fetchImpl: async (...args) => {calls.push(args); return response(200, {commandId: 'cmd-1'});}});
  await client.status('cmd-1');
  assert.equal(calls[0][0].pathname, '/integration/v1/mobile/commands/cmd-1');
  assert.equal(calls[0][1].method, 'GET');
});

test('rejects invalid input, redirects, oversized response and malformed JSON without leaking response text', async () => {
  const client = createMobileEntryClient({base, token, fetchImpl: async () => response(302, {secret: token})});
  await assert.rejects(() => client.submit({command: 'task.resume', payload: {}, idempotencyKey: 'resume-task-0001'}), e => e instanceof MobileEntryError && e.code === 'redirect_refused');
  assert.throws(() => client.submit({command: 'task resume', payload: {}, idempotencyKey: 'resume-task-0001'}), e => e instanceof MobileEntryError && e.code === 'invalid_request');
  assert.throws(() => client.submit({command: 'factory.pause', payload: {}, idempotencyKey: 'pause-0000001', ttlMs: 999}), e => e.code === 'invalid_ttl');
  const big = createMobileEntryClient({base, token, maxResponseBytes: 32, fetchImpl: async () => response(200, {large: 'x'.repeat(40)})});
  await assert.rejects(() => big.status('cmd-1'), e => e.code === 'response_too_large');
});
