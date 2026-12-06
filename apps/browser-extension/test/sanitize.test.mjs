import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeText, sanitizePageUrl, truncateCodePoints, MAX_TITLE_CHARS, MAX_URL_CHARS} from '../extension/lib/sanitize.js';

const ch = code => String.fromCodePoint(code);

test('titles lose control, bidi and zero-width characters and become one line', () => {
  const raw = '  2026 ' + ch(0x202e) + 'AI' + ch(0x202c) + ' 공모전' + ch(0x0007) + '\n\t모집' + ch(0x200b) + ch(0xfeff) + ch(0x2066) + '  ';
  assert.equal(sanitizeText(raw), '2026 AI 공모전 모집');
  for (const code of [0x00, 0x1b, 0x7f, 0x85, 0x200e, 0x200f, 0x202a, 0x202e, 0x2028, 0x2029, 0x2066, 0x2069]) {
    assert.equal(sanitizeText('a' + ch(code) + 'b'), 'a b', 'U+' + code.toString(16));
  }
});

test('titles are capped by code point without splitting surrogate pairs; non-strings are empty', () => {
  const long = '가'.repeat(MAX_TITLE_CHARS + 50);
  assert.equal(Array.from(sanitizeText(long)).length, MAX_TITLE_CHARS);
  assert.equal(truncateCodePoints(ch(0x1f600).repeat(3), 2), ch(0x1f600).repeat(2));
  assert.equal(sanitizeText(null), '');
  assert.equal(sanitizeText({toString: () => 'x'}), '');
  assert.equal(sanitizeText('e' + ch(0x0301)), ch(0xe9)); // NFC
});

test('only plain http(s) page URLs without credentials are accepted', () => {
  assert.equal(sanitizePageUrl('https://example.org/contest/1?idx=7'), 'https://example.org/contest/1?idx=7');
  assert.equal(sanitizePageUrl('http://example.org/a b'), 'http://example.org/a%20b');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///C:/x', 'chrome://settings', 'chrome-extension://abc/popup.html',
    'ftp://example.org/', 'https://user:pw@example.org/', 'https://user@example.org/', 'not a url', '', null,
    'https://example.org/' + ch(0x202e) + 'x', 'https://example.org/\n', 'https://example.org/' + 'a'.repeat(MAX_URL_CHARS)]) {
    assert.equal(sanitizePageUrl(bad), null, String(bad).slice(0, 40));
  }
});

test('fragments and credential-like query parameters are removed, other parameters stay byte-identical', () => {
  assert.equal(sanitizePageUrl('https://example.org/p?id=3#access_token=abc'), 'https://example.org/p?id=3');
  assert.equal(sanitizePageUrl('https://example.org/p?id=3&access_token=abc&SessionID=x&code=1'), 'https://example.org/p?id=3');
  assert.equal(sanitizePageUrl('https://example.org/p?q=a%20b&page=2'), 'https://example.org/p?q=a%20b&page=2');
});
