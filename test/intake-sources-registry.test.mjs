// P1-I: scholarship sources stay outside the Discord-pinned registry, are never expected, and stay offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { EXPECTED_SOURCES, SOURCE_REGISTRY } from '../src/intake/source-registry.mjs';
import { SCHOLARSHIP_SOURCES, scholarshipSource, scholarshipSourceLabel } from '../src/intake/sources/index.mjs';
import { cleanText, safeHttpUrl } from '../src/intake/sources/untrusted.mjs';

const sourcesDir = new URL('../src/intake/sources/', import.meta.url);

test('scholarship sources are optional and do not overlap the collector registry', () => {
  assert.deepEqual(SCHOLARSHIP_SOURCES.map(s => s.producer),
    ['careeron.intake.kosaf-aid', 'careeron.intake.youthcenter-policy', 'careeron.intake.bokjiro-central']);
  assert.ok(SCHOLARSHIP_SOURCES.every(s => s.expected === false && typeof s.parse === 'function' && Object.isFrozen(s)));
  const known = new Set(SOURCE_REGISTRY.map(s => s.producer));
  assert.ok(SCHOLARSHIP_SOURCES.every(s => !known.has(s.producer) && !EXPECTED_SOURCES.includes(s.producer)));
  assert.equal(scholarshipSourceLabel('careeron.intake.kosaf-aid'), '한국장학재단 학자금지원정보');
  assert.equal(scholarshipSourceLabel('x.unknown'), 'x.unknown');
  assert.equal(scholarshipSource('__proto__'), null);
});

test('every source has a fixture-driven test and a usage-terms entry', () => {
  const readme = readFileSync(new URL('README.md', sourcesDir), 'utf8');
  const fixtures = readdirSync(new URL('./fixtures/intake-sources/', import.meta.url));
  const tests = readdirSync(new URL('./', import.meta.url));
  for (const { slug, producer } of SCHOLARSHIP_SOURCES) {
    assert.ok(fixtures.some(name => name.startsWith(slug + '-')), 'fixture for ' + slug);
    assert.ok(tests.includes(`intake-sources-${slug}.test.mjs`), 'test for ' + slug);
    assert.ok(readme.includes('`' + producer + '`'), 'usage terms for ' + producer);
  }
});

test('parsers make no network or model calls', () => {
  for (const name of readdirSync(sourcesDir).filter(n => n.endsWith('.mjs'))) {
    const text = readFileSync(new URL(name, sourcesDir), 'utf8');
    assert.ok(!/node:(?:https?|net|dns|tls|http2|child_process)|\bfetch\s*\(|XMLHttpRequest|WebSocket/u.test(text), name);
  }
});

test('untrusted text and links are neutralized', () => {
  assert.equal(cleanText('<script>x()</script>안녕\u0007 &lt;b&gt;하세요\u200b'), '안녕 하세요');
  assert.equal(cleanText('&#x202e;역방향'), '역방향');
  assert.equal([...cleanText('가'.repeat(500))].length, 200);
  assert.equal(cleanText({}), '');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///c:/x', '//example.org/x', '/relative', 'https://a b.example',
    'https://user:pw@example.org/', 'https://example.org/\u0000', 'https://' + 'a'.repeat(2100) + '.example', 42]) {
    assert.equal(safeHttpUrl(bad), null, String(bad).slice(0, 40));
  }
  assert.equal(safeHttpUrl(' https://Example.org/a?b=1&amp;c=2 '), 'https://example.org/a?b=1&c=2');
});
