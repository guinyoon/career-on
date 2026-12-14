import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectActiveForm, readActivePage, readFormStructure, readSelection, submitConfirmed, FlowError} from '../extension/lib/flow.js';
import {saveOptions} from '../extension/lib/options-flow.js';
import {SYNTHETIC_TOKEN, envelope, startFake} from './fake-server.mjs';
import {fakeChrome, flowStorage} from './fake-chrome.mjs';

const tab = {id: 7, url: 'https://example.org/contest/9?ref=feed#top', title: '합성 ' + String.fromCodePoint(0x202e) + '공모전'};

test('the popup reads only URL, title and the selection of the active tab, sanitised', async () => {
  const chrome = fakeChrome({tab, selection: '  선택한\n제목 '});
  const page = await readActivePage(chrome);
  assert.deepEqual({...page}, {sourceUrl: 'https://example.org/contest/9?ref=feed', title: '합성 공모전', selection: '선택한 제목'});
  assert.equal(chrome.calls.scripts.length, 1);
  assert.deepEqual(chrome.calls.scripts[0].target, {tabId: 7});
  assert.equal(chrome.calls.scripts[0].func, readSelection);
  // A page where scripts are not allowed still works without selection.
  const blocked = await readActivePage(fakeChrome({tab, selectionThrows: true}));
  assert.equal(blocked.selection, '');
  // Unsupported pages never get a script injected.
  const internal = fakeChrome({tab: {id: 8, url: 'chrome://settings', title: 'x'}});
  assert.equal((await readActivePage(internal)).sourceUrl, null);
  assert.equal(internal.calls.scripts.length, 0);
  assert.equal((await readActivePage(fakeChrome())).sourceUrl, null);
});

test('readSelection is self-contained and capped', () => {
  const previous = globalThis.getSelection;
  try {
    globalThis.getSelection = () => ({toString: () => 'a'.repeat(5000)});
    assert.equal(readSelection().length, 4000);
    delete globalThis.getSelection;
    assert.equal(readSelection(), '');
  } finally {
    if (previous) globalThis.getSelection = previous;
  }
  assert.doesNotMatch(String(readSelection), /import|fetch|chrome\.|document\./u);
});

test('form inspection injects only into the explicitly selected active tab and sends no request', async () => {
  const formStructure = {
    pageHost: 'apply.example.org',
    forms: [{actionHost: 'apply.example.org', fieldCount: 1, fields: [{label: '이메일', type: 'email', required: true, maxLength: 120}]}],
    formCount: 1,
    fieldsTruncated: false,
  };
  const chrome = fakeChrome({tab, formStructure});
  const result = await inspectActiveForm(chrome);
  assert.deepEqual(result, formStructure);
  assert.equal(chrome.calls.scripts.length, 1);
  assert.deepEqual(chrome.calls.scripts[0].target, {tabId: 7});
  assert.equal(chrome.calls.scripts[0].func, readFormStructure);
  assert.deepEqual(chrome.calls.requests, []);
  const unsupported = fakeChrome({tab: {id: 8, url: 'chrome://settings', title: 'Settings'}});
  assert.equal(await inspectActiveForm(unsupported), null);
  assert.equal(unsupported.calls.scripts.length, 0);
});

test('form structure extraction excludes entered values, secrets, hidden/password fields, and URL paths', () => {
  const valueForbidden = () => { throw new Error('value must never be read'); };
  const makeField = ({tagName = 'INPUT', type, label, required = false, maxLength = -1, attrs = {}, options = [], multiple = false}) => ({
    tagName, type, required, maxLength, labels: [{textContent: label}], options, multiple,
    getAttribute: key => attrs[key] ?? null,
    get value() { return valueForbidden(); },
  });
  const fileField = makeField({type: 'file', label: '첨부 파일', attrs: {type: 'file', accept: 'image/*,.jpg,application/zip,../bad'}, multiple: true});
  Object.defineProperty(fileField, 'files', {get() { return valueForbidden(); }});
  const fields = [
    makeField({type: 'email', label: '이메일', required: true, maxLength: 120, attrs: {type: 'email'}}),
    makeField({tagName: 'SELECT', type: 'select-one', label: '분야', options: [
      {textContent: '소프트웨어', get value() { return valueForbidden(); }},
      {textContent: '기획', get value() { return valueForbidden(); }},
    ]}),
    makeField({tagName: 'TEXTAREA', type: 'textarea', label: '', attrs: {'aria-label': '요약'}}),
    fileField,
    makeField({type: 'password', label: '비밀번호', attrs: {type: 'password'}}),
    makeField({type: 'text', label: '숨김', attrs: {type: 'hidden'}}),
  ];
  const form = {
    getAttribute: () => '/apply?access_token=DO_NOT_COPY',
    querySelectorAll: () => [fields[0], fields[1], fields[2], fields[3], fields[5]],
    querySelector: () => null,
  };
  const passwordForm = {
    getAttribute: () => '/login',
    querySelector: () => fields[4],
    querySelectorAll: () => [fields[4]],
  };
  const previousDocument = globalThis.document;
  globalThis.document = {
    location: {href: 'https://apply.example.org/form?session=DO_NOT_COPY'},
    querySelectorAll: selector => selector === 'form' ? [form, passwordForm] : [],
    getElementById: () => { throw new Error('field IDs must never be read'); },
  };
  try {
    const result = readFormStructure();
    assert.equal(result.pageHost, 'apply.example.org');
    assert.equal(result.forms[0].actionHost, 'apply.example.org');
    assert.deepEqual(result.forms[0].fields.map(({label, type, required, maxLength}) => ({label, type, required, maxLength})), [
      {label: '이메일', type: 'email', required: true, maxLength: 120},
      {label: '분야', type: 'select', required: false, maxLength: null},
      {label: '요약', type: 'textarea', required: false, maxLength: null},
      {label: '첨부 파일', type: 'file', required: false, maxLength: null},
    ]);
    assert.equal(result.sensitiveFormsSkipped, 1);
    assert.equal(result.forms.length, 1);
    assert.deepEqual(result.forms[0].fields[1].options, ['소프트웨어', '기획']);
    assert.deepEqual(result.forms[0].fields[3].accept, ['image/*', '.jpg', 'application/zip']);
    assert.equal(result.forms[0].fields[3].multiple, true);
    assert.equal('files' in result.forms[0].fields[3], false);
    assert.doesNotMatch(JSON.stringify(result), /DO_NOT_COPY|access_token|session|비밀번호|숨김/u);
    assert.doesNotMatch(String(readFormStructure), /fetch\s*\(|chrome\./u);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('form structure extraction is bounded by form, field, label and option limits', () => {
  const field = {
    tagName: 'SELECT', type: 'select-one', required: false, maxLength: -1,
    labels: [{textContent: 'x'.repeat(200)}], options: Array.from({length: 30}, (_, i) => ({textContent: `option-${i}`})),
    getAttribute: () => null,
    get value() { throw new Error('value must never be read'); },
  };
  const forms = Array.from({length: 25}, () => ({getAttribute: () => '/', querySelectorAll: () => [field, field, field]}));
  const previousDocument = globalThis.document;
  globalThis.document = {location: {href: 'https://apply.example.org'}, querySelectorAll: () => forms, getElementById: () => null};
  try {
    const result = readFormStructure();
    assert.equal(result.formCount, 25);
    assert.ok(result.forms.length <= 20);
    assert.equal(result.fieldsTruncated, true);
    const allFields = result.forms.flatMap(form => form.fields);
    assert.equal(allFields.length, 40);
    assert.ok(allFields.every(item => item.label.length <= 100 && item.options.length <= 12));
    assert.ok(allFields.reduce((sum, item) => sum + item.options.length, 0) <= 60);
    assert.ok(JSON.stringify(result).length < 12000);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

async function configured(t, override) {
  const fake = await startFake(t, override ? (...args) => override(fake, ...args) : null);
  const chrome = fakeChrome();
  await saveOptions({baseUrl: fake.origin, token: SYNTHETIC_TOKEN}, chrome);
  const storage = await flowStorage(chrome);
  return {fake, chrome, storage};
}

test('confirmed submission goes to the configured backend and ends in pending verification', async t => {
  const {fake, chrome, storage} = await configured(t);
  const form = {sourceUrl: 'https://example.org/contest/9', title: '합성 공모전', organizerUrlHint: ''};
  const result = await submitConfirmed({form, storage, permissions: chrome.permissions, fetchImpl: fetch});
  assert.equal(result.state, 'pending_official_verification');
  assert.equal(result.replayed, false);
  assert.equal(await storage.loadPending(), null);
  assert.equal(fake.requests.length, 1);
});

test('a retry after a retryable failure resends the identical batch and key', async t => {
  let calls = 0;
  const {fake, chrome, storage} = await configured(t, (self, req, res, text) => {
    calls++;
    if (calls === 1) return self.json(res, 503, envelope('unavailable', 'down', true));
    return self.json(res, 201, {schemaVersion: 1, batchId: JSON.parse(text).batchId, payloadDigest: 'sha256:' + 'b'.repeat(64), accepted: 1, duplicates: 0, rejected: []});
  });
  const form = {sourceUrl: 'https://example.org/contest/9', title: '합성 공모전'};
  const first = await submitConfirmed({form, storage, permissions: chrome.permissions, fetchImpl: fetch, now: new Date('2026-12-05T00:00:00Z')}).catch(e => e);
  assert.equal(first.code, 'unavailable');
  assert.ok(await storage.loadPending());
  await submitConfirmed({form, storage, permissions: chrome.permissions, fetchImpl: fetch, now: new Date('2026-12-05T00:09:00Z')});
  assert.equal(fake.requests.length, 2);
  assert.equal(fake.requests[0].body, fake.requests[1].body);
  assert.equal(fake.requests[0].headers['idempotency-key'], fake.requests[1].headers['idempotency-key']);
  assert.equal(await storage.loadPending(), null);
});

test('a non-retryable failure drops the pending batch so the next attempt is a new one', async t => {
  const {chrome, storage} = await configured(t, (self, req, res) => self.json(res, 422, envelope('personal_data_forbidden')));
  const form = {sourceUrl: 'https://example.org/contest/9', title: '합성 공모전'};
  const error = await submitConfirmed({form, storage, permissions: chrome.permissions, fetchImpl: fetch}).catch(e => e);
  assert.equal(error.code, 'personal_data_forbidden');
  assert.equal(await storage.loadPending(), null);
});

test('nothing is sent without configuration or host permission', async t => {
  const empty = fakeChrome();
  const emptyStorage = await flowStorage(empty);
  let fetched = 0;
  const fetchImpl = () => { fetched++; throw new Error('no'); };
  const form = {sourceUrl: 'https://example.org/1', title: 't'};
  assert.equal((await submitConfirmed({form, storage: emptyStorage, permissions: empty.permissions, fetchImpl}).catch(e => e)).code, 'not_configured');
  const {fake, chrome, storage} = await configured(t);
  chrome.origins.clear();
  const error = await submitConfirmed({form, storage, permissions: chrome.permissions, fetchImpl}).catch(e => e);
  assert.ok(error instanceof FlowError);
  assert.equal(error.code, 'permission_missing');
  assert.equal(fetched, 0);
  assert.equal(fake.requests.length, 0);
});
