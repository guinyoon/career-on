// X-7: popup flow without DOM. Browser APIs are injected so node:test can drive the whole flow.
import {buildCandidateBatch, readPage, samePendingSubmission} from './candidate.js';
import {submitCandidateBatch, SubmitError} from './client.js';
import {originPattern} from './config.js';

/**
 * Injected into the active tab (activeTab + scripting, only after the user clicked the action).
 * It reads nothing but the current selection and returns at most 4000 UTF-16 units.
 * Must stay self-contained: executeScript serialises the function source.
 */
export function readSelection() {
  const selection = typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null;
  return selection ? String(selection).slice(0, 4000) : '';
}

/**
 * Injected only after the user clicks the explicit form-inspection button. Reads bounded form
 * structure metadata; never reads or returns input values, names, IDs, cookies, or page text.
 * Keep this function self-contained because scripting.executeScript serializes it.
 */
export function readFormStructure() {
  const doc = globalThis.document;
  const maxForms = 20;
  const maxFields = 40;
  const maxOptions = 12;
  const maxOptionLabels = 60;
  const maxLabelLength = 100;
  const maxScanPerForm = 200;
  const cleanText = value => String(value ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, maxLabelLength);
  const actionHost = form => {
    try {
      const raw = form?.getAttribute?.('action') || doc.location?.href || '';
      return new URL(raw, doc.location?.href).hostname.slice(0, 253);
    } catch {
      return null;
    }
  };
  const fieldLabel = field => {
    try {
      const associated = [];
      const labels = field.labels || [];
      for (let i = 0; i < Math.min(labels.length, 4); i++) {
        const text = cleanText(labels[i]?.textContent);
        if (text) associated.push(text);
      }
      if (associated.length) return associated.join(' · ').slice(0, maxLabelLength);
      const aria = cleanText(field.getAttribute?.('aria-label'));
      if (aria) return aria;
      return cleanText(field.closest?.('label')?.textContent);
    } catch {
      return '';
    }
  };
  const nodeName = field => String(field?.tagName || '').toLowerCase();
  const fieldsFor = form => {
    try {
      if (form.querySelector?.('input[type="password"]')) {
        return {fields: [], fieldCount: 0, truncated: false, sensitive: true};
      }
    } catch {
      return {fields: [], fieldCount: 0, truncated: true, sensitive: true};
    }
    const nodes = form.querySelectorAll('input,textarea,select');
    const scanCount = Math.min(nodes.length, maxScanPerForm);
    const fields = [];
    let fieldCount = 0;
    for (let i = 0; i < scanCount; i++) {
      const field = nodes[i];
      const tag = nodeName(field);
      const type = tag === 'input' ? String(field.type || 'text').toLowerCase() : tag;
      const include = (tag === 'input' || tag === 'textarea' || tag === 'select')
        && !['hidden', 'password', 'submit', 'reset', 'button', 'image'].includes(type)
        && field.getAttribute?.('type')?.toLowerCase() !== 'hidden';
      if (!include) continue;
      fieldCount++;
      if (fields.length < maxFields + 1) fields.push(field);
    }
    return {fields, fieldCount, truncated: nodes.length > scanCount};
  };
  if (!doc || typeof doc.querySelectorAll !== 'function') {
    return { pageHost: null, forms: [], formCount: 0, fieldsTruncated: false };
  }
  let pageHost = null;
  try { pageHost = new URL(doc.location?.href || '').hostname.slice(0, 253) || null; } catch {}

  const forms = doc.querySelectorAll('form');
  const groups = [];
  if (forms.length) {
    for (let i = 0; i < Math.min(forms.length, maxForms); i++) groups.push({form: forms[i], actionHost: actionHost(forms[i])});
  } else {
    groups.push({form: doc, actionHost: pageHost});
  }
  const result = [];
  let remaining = maxFields;
  let remainingOptions = maxOptionLabels;
  let fieldsTruncated = forms.length > maxForms;
  let sensitiveFormsSkipped = 0;
  for (const [groupIndex, {form, actionHost: host}] of groups.entries()) {
    let fields;
    try { fields = fieldsFor(form); } catch { fields = {fields: [], fieldCount: 0, truncated: true, sensitive: false}; }
    if (fields.sensitive) {
      sensitiveFormsSkipped++;
      continue;
    }
    if (fields.fieldCount > remaining || fields.truncated) fieldsTruncated = true;
    const bounded = fields.fields.slice(0, remaining);
    remaining -= bounded.length;
    result.push({
      actionHost: host,
      fieldCount: fields.fieldCount,
      fields: bounded.map(field => {
        const tag = nodeName(field);
        const type = tag === 'input' ? String(field.type || 'text').toLowerCase().slice(0, 30) : tag;
        const maxLengthValue = Number(field.maxLength);
        const fieldResult = {
          label: fieldLabel(field),
          type,
          required: Boolean(field.required),
          maxLength: Number.isInteger(maxLengthValue) && maxLengthValue >= 0 ? Math.min(maxLengthValue, 100000) : null,
        };
        if (tag === 'select') {
          const options = field.options || [];
          const optionCount = Number(options.length) || 0;
          const optionLimit = Math.min(maxOptions, remainingOptions, optionCount);
          const labels = [];
          for (let i = 0; i < optionLimit; i++) labels.push(cleanText(options[i]?.textContent));
          fieldResult.options = labels;
          remainingOptions -= fieldResult.options.length;
          fieldResult.optionCount = optionCount;
          fieldResult.optionsTruncated = optionCount > optionLimit;
        }
        if (tag === 'input' && type === 'file') {
          const rawAccept = cleanText(field.getAttribute?.('accept'));
          const acceptedTypes = rawAccept.split(',').map(item => item.trim()).filter(item =>
            item.length <= 80 && /^(?:\.[a-z0-9][a-z0-9+_-]*|[a-z0-9][a-z0-9!#$&^_.+-]*\/(?:\*|[a-z0-9][a-z0-9!#$&^_.+-]*))$/iu.test(item),
          );
          fieldResult.accept = [...new Set(acceptedTypes)].slice(0, 12);
          fieldResult.multiple = Boolean(field.multiple);
        }
        return fieldResult;
      }),
    });
    if (remaining <= 0) {
      if (groupIndex < groups.length - 1) fieldsTruncated = true;
      break;
    }
  }
  return {
    pageHost,
    forms: result,
    formCount: forms.length,
    fieldsTruncated,
    sensitiveFormsSkipped,
  };
}

/** URL, title and optional selection of the active tab, sanitised. */
export async function readActivePage(chrome) {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab) return readPage({url: '', title: '', selection: ''});
  let selection = '';
  const page = readPage({url: tab.url, title: tab.title, selection: ''});
  if (page.sourceUrl && Number.isInteger(tab.id)) {
    try {
      const [first] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: readSelection});
      selection = typeof first?.result === 'string' ? first.result : '';
    } catch {
      selection = ''; // e.g. a page the browser does not allow scripts on; selection is optional
    }
  }
  return readPage({url: tab.url, title: tab.title, selection});
}

/** Inspect the current active tab after a user gesture; results remain in extension UI only. */
export async function inspectActiveForm(chrome) {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab || !Number.isInteger(tab.id)) return null;
  const page = readPage({url: tab.url, title: '', selection: ''});
  if (!page.sourceUrl) return null;
  const [first] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: readFormStructure});
  return first?.result ?? null;
}

export class FlowError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FlowError';
    this.code = code;
  }
}

/**
 * Submit what the user confirmed. Reuses the pending batch for an identical resubmission, so a
 * retry after a timeout replays instead of creating a second observation.
 */
export async function submitConfirmed({form, storage, permissions, fetchImpl, now = new Date(), timeoutMs}) {
  const config = await storage.loadConfig();
  if (!config) throw new FlowError('not_configured', '옵션에서 백엔드 주소와 토큰을 먼저 설정하세요.');
  if (!await permissions.contains({origins: [originPattern(config.base)]})) {
    throw new FlowError('permission_missing', '백엔드 주소 접근 권한이 없습니다. 옵션에서 다시 저장해 권한을 허용하세요.');
  }
  const pending = await storage.loadPending();
  const batch = pending && samePendingSubmission(pending, form) ? pending : await buildCandidateBatch({...form, now});
  await storage.savePending(batch);
  try {
    const result = await submitCandidateBatch({base: config.base, token: config.token, batch, fetchImpl, timeoutMs});
    await storage.clearPending();
    return result;
  } catch (error) {
    if (!(error instanceof SubmitError) || !error.retryable) await storage.clearPending();
    throw error;
  }
}
