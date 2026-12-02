import test from 'node:test';
import assert from 'node:assert/strict';
import {ConfigError, loadConfig, parseBaseUrl, parseToken, DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_TIMEOUT_MS} from '../src/config.mjs';
import {SYNTHETIC_TOKEN} from './stub-server.mjs';

test('https base URLs are accepted for any host; a trailing /v1 is folded into the prefix', () => {
  assert.deepEqual({...parseBaseUrl('https://api.example.org')}, {origin: 'https://api.example.org', pathPrefix: ''});
  assert.deepEqual({...parseBaseUrl('https://api.example.org/careeron/v1/')}, {origin: 'https://api.example.org', pathPrefix: '/careeron'});
});

test('plain http is accepted only for loopback hosts', () => {
  for (const url of ['http://127.0.0.1:8787', 'http://localhost:8787', 'http://[::1]:8787']) {
    assert.equal(parseBaseUrl(url).origin, url);
  }
  for (const url of ['http://example.org', 'http://10.0.0.5:8787', 'http://127.0.0.1.example.org', 'http://localhost.example.org']) {
    assert.throws(() => parseBaseUrl(url), ConfigError, url);
  }
});

test('other schemes, credentials, queries and fragments are refused without echoing the value', () => {
  const bad = ['ftp://example.org', 'file:///etc/passwd', 'https://user:secret-pass@example.org', 'https://example.org/?x=secret-q', 'https://example.org/#secret-f', 'not a url', ''];
  for (const url of bad) {
    assert.throws(() => parseBaseUrl(url), error => {
      assert.ok(error instanceof ConfigError);
      assert.ok(!/secret/u.test(error.message), 'message must not echo the value');
      return true;
    }, url);
  }
});

test('token: required, /v1 bearer shape, never echoed', () => {
  assert.equal(parseToken(SYNTHETIC_TOKEN), SYNTHETIC_TOKEN);
  for (const token of [undefined, '', 'short', 'has spaces in it but is long enough 0123456789', 'x'.repeat(257)]) {
    assert.throws(() => parseToken(token), error => {
      assert.ok(error instanceof ConfigError);
      if (token) assert.ok(!error.message.includes(token));
      return true;
    });
  }
});

test('loadConfig reads CAREERON_API / CAREERON_API_TOKEN with bounded timeout and size cap', () => {
  const env = {CAREERON_API: 'http://127.0.0.1:1', CAREERON_API_TOKEN: SYNTHETIC_TOKEN};
  const config = loadConfig(env);
  assert.equal(config.token, SYNTHETIC_TOKEN);
  assert.equal(config.timeoutMs, DEFAULT_TIMEOUT_MS);
  assert.equal(config.maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES);
  assert.equal(loadConfig({...env, CAREERON_API_TIMEOUT_MS: '2500'}).timeoutMs, 2500);
  assert.throws(() => loadConfig({...env, CAREERON_API_TIMEOUT_MS: '0'}), ConfigError);
  assert.throws(() => loadConfig({...env, CAREERON_API_MAX_RESPONSE_BYTES: '99999999999'}), ConfigError);
  assert.throws(() => loadConfig({CAREERON_API_TOKEN: SYNTHETIC_TOKEN}), ConfigError);
  assert.throws(() => loadConfig({CAREERON_API: 'http://127.0.0.1:1'}), ConfigError);
  assert.equal(loadConfig({CAREERON_API: 'http://127.0.0.1:1'}, {requireToken: false}).token, null);
});
