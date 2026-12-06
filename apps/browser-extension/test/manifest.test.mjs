// Static checks of the shipped extension folder: minimal permissions, no content scripts or
// background code, strict CSP, local scripts only, no HTML injection, no logging, no remote code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../extension/', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const files = (dir => {
  const out = [];
  const walk = d => { for (const name of readdirSync(d)) { const p = join(d, name); if (statSync(p).isDirectory()) walk(p); else out.push(p); } };
  walk(dir);
  return out;
})(root);
const read = p => readFileSync(p, 'utf8');

test('manifest V3 with only activeTab, scripting and storage; backend host access is optional', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*', 'http://127.0.0.1/*', 'http://localhost/*']);
  for (const key of ['content_scripts', 'background', 'web_accessible_resources', 'externally_connectable', 'optional_permissions', 'sandbox', 'declarative_net_request']) {
    assert.equal(manifest[key], undefined, key);
  }
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.equal(manifest.options_ui.page, 'options.html');
});

test('extension pages run under a strict CSP without remote or inline code', () => {
  const csp = manifest.content_security_policy.extension_pages;
  assert.match(csp, /(?:^|; )default-src 'none'(?:;|$)/u);
  assert.match(csp, /(?:^|; )script-src 'self'(?:;|$)/u);
  assert.match(csp, /(?:^|; )object-src 'none'(?:;|$)/u);
  assert.doesNotMatch(csp, /unsafe-|wasm|data:|blob:/u);
  for (const html of files.filter(p => p.endsWith('.html'))) {
    const text = read(html);
    const scripts = [...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/giu)];
    assert.ok(scripts.length >= 1, html);
    for (const [, attrs, body] of scripts) {
      assert.equal(body.trim(), '', html + ': inline script');
      assert.match(attrs, /src="[a-z-]+\.js"/u, html + ': local script only');
    }
    assert.doesNotMatch(text, /\son[a-z]+\s*=/iu, html + ': inline handler');
    for (const [, value] of text.matchAll(/\s(?:src|href|action)="([^"]*)"/giu)) {
      assert.match(value, /^[a-z-]+\.(?:js|css)$/u, html + ': only local resources');
    }
  }
});

test('scripts never inject HTML, evaluate code, log, or reach any fixed remote address', () => {
  const scripts = files.filter(p => p.endsWith('.js'));
  assert.ok(scripts.length >= 8);
  for (const file of scripts) {
    const text = read(file);
    for (const [label, pattern] of [
      ['innerHTML', /\.(?:inner|outer)HTML\b|insertAdjacentHTML|document\.write/u],
      ['eval', /\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*['"`]/u],
      ['console', /\bconsole\./u],
      ['remote import', /import\s*\(|from\s+['"]https?:/u],
      ['fixed remote url', /['"`]https?:\/\/(?!127\.0\.0\.1|localhost)[^'"`]*['"`]/u],
      ['sync storage', /storage\.sync/u],
    ]) assert.doesNotMatch(text, pattern, file + ': ' + label);
  }
});

test('every file referenced by the manifest exists and the folder has no stray content', () => {
  for (const page of ['popup.html', 'options.html', 'popup.js', 'options.js', 'popup.css']) assert.ok(files.includes(join(root, page)), page);
  for (const file of files) assert.match(file, /\.(?:js|html|css|json)$/u, file);
});
