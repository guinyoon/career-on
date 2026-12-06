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
