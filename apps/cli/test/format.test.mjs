import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanText, csv, csvCell, safeJson, table} from '../src/format.mjs';

const hostile = 'A\u001b[2J\u001b]0;pwned\u0007B\r\nC\u009bD\u202eE\u2066F\u200bG';

test('cleanText removes terminal control, C1, bidi and zero-width characters', () => {
  const clean = cleanText(hostile);
  assert.doesNotMatch(clean, /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u);
  assert.match(clean, /^A.*B.*C.*D.*E.*F.*G$/u);
  assert.equal(cleanText(null), '');
  assert.equal(cleanText('x'.repeat(10), 5), 'xxxx…');
});

test('table output contains no control characters and one line per row', () => {
  const text = table([{key: 'a', label: 'a'}, {key: 'b', label: 'b'}], [{a: hostile, b: 1}, {a: 'ok', b: 'line1\nline2'}]);
  assert.equal(text.split('\n').length, 5); // header, rule, 2 rows, trailing newline
  assert.doesNotMatch(text.replace(/\n/gu, ''), /[\u0000-\u001f\u007f-\u009f\u202a-\u202e]/u);
});

test('safeJson keeps the same value but escapes every terminal-active character', () => {
  const value = {title: hostile, n: 1};
  const text = safeJson(value);
  assert.deepEqual(JSON.parse(text), value);
  assert.doesNotMatch(text.replace(/\n/gu, ''), /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u);
});

test('CSV cells are quoted, cleaned and guarded against spreadsheet formulas', () => {
  assert.equal(csvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('-2'), "'-2");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell(-3), '-3');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('multi\r\nline'), 'multi  line');
  assert.equal(csvCell(null), '');
  const text = csv([{key: 'x', label: 'x'}], [{x: hostile}]);
  assert.equal(text.split('\r\n').length, 3);
  assert.doesNotMatch(text.replace(/\r\n/gu, ''), /[\u0000-\u001f\u007f-\u009f\u202a-\u202e]/u);
});
