import test from 'node:test';
import assert from 'node:assert/strict';
import {describeOptions, resetOptions, saveOptions} from '../extension/lib/options-flow.js';
import {ConfigError, originPattern, parseBaseUrl, parseToken} from '../extension/lib/config.js';
import {fakeChrome} from './fake-chrome.mjs';

const token = 'synthetic_X7_token_0123456789abcdefABCDEF';

test('backend address rules match the CLI: https, or http for loopback only, no credentials/query/fragment', () => {
  assert.deepEqual({...parseBaseUrl('https://careeron.example.org/v1/')}, {origin: 'https://careeron.example.org', pathPrefix: ''});
  assert.deepEqual({...parseBaseUrl('https://example.org/careeron')}, {origin: 'https://example.org', pathPrefix: '/careeron'});
  assert.deepEqual({...parseBaseUrl('http://127.0.0.1:8787')}, {origin: 'http://127.0.0.1:8787', pathPrefix: ''});
  assert.deepEqual({...parseBaseUrl('http://localhost:8787')}, {origin: 'http://localhost:8787', pathPrefix: ''});
  for (const bad of ['', 'http://example.org', 'http://[::1]:8787', 'ftp://example.org', 'https://u:p@example.org', 'https://example.org/?a=1', 'https://example.org/#x', 'nope']) {
    assert.throws(() => parseBaseUrl(bad), ConfigError, bad);
  }
  assert.equal(parseToken(token), token);
  for (const bad of ['', 'short', token + ' ', 'a'.repeat(257), 'x'.repeat(31) + '!']) assert.throws(() => parseToken(bad), ConfigError);
  let error;
  try { parseToken('bad token value!'); } catch (caught) { error = caught; }
  assert.ok(!error.message.includes('bad token value'));
  assert.equal(originPattern(parseBaseUrl('https://api.example.org:8443/x')), 'https://api.example.org/*');
  assert.equal(originPattern(parseBaseUrl('http://127.0.0.1:8787')), 'http://127.0.0.1/*');
});

test('saving requests only the backend host permission and stores the token locally', async () => {
  const chrome = fakeChrome();
  const saved = await saveOptions({baseUrl: 'https://careeron.example.org/v1', token}, chrome);
  assert.deepEqual(saved, {origin: 'https://careeron.example.org', pattern: 'https://careeron.example.org/*'});
  assert.deepEqual(chrome.calls.requests, [['https://careeron.example.org/*']]);
  assert.deepEqual(chrome.store.get('careeronConfig'), {baseUrl: 'https://careeron.example.org', token});
  // The options page learns only that a token exists.
  assert.deepEqual(await describeOptions(chrome), {baseUrl: 'https://careeron.example.org', hasToken: true});
  assert.ok(!JSON.stringify(await describeOptions(chrome)).includes(token));
  // Empty token keeps the stored one; switching backend drops the pending batch and the old permission.
  chrome.store.set('careeronPendingBatch', {candidates: []});
  await saveOptions({baseUrl: 'http://127.0.0.1:8787', token: ''}, chrome);
  assert.equal(chrome.store.get('careeronConfig').token, token);
  assert.equal(chrome.store.has('careeronPendingBatch'), false);
  assert.deepEqual(chrome.calls.removes, [['https://careeron.example.org/*']]);
  await resetOptions(chrome);
  assert.equal(chrome.store.size, 0);
  assert.deepEqual(chrome.calls.removes.at(-1), ['http://127.0.0.1/*']);
});

test('the permission request starts synchronously inside the click handler (user gesture)', () => {
  const chrome = fakeChrome();
  const pending = saveOptions({baseUrl: 'https://careeron.example.org', token}, chrome);
  assert.equal(chrome.calls.requests.length, 1);
  return pending;
});

test('nothing is stored when validation fails or the permission is denied', async () => {
  const chrome = fakeChrome();
  await assert.rejects(saveOptions({baseUrl: 'http://example.org', token}, chrome), ConfigError);
  assert.equal(chrome.calls.requests.length, 0);
  await assert.rejects(saveOptions({baseUrl: 'https://example.org', token: 'bad'}, chrome), ConfigError);
  await assert.rejects(saveOptions({baseUrl: 'https://example.org', token: ''}, chrome), ConfigError); // no previous token
  assert.equal(chrome.store.size, 0);
  assert.equal(chrome.origins.size, 0); // the just-granted permission is given back
  const denied = fakeChrome({grant: false});
  await assert.rejects(saveOptions({baseUrl: 'https://example.org', token}, denied), ConfigError);
  assert.equal(denied.store.size, 0);
});
