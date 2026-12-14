// X-7 popup: show the confirm form for the active tab and submit one candidate on click.
// All page-derived values are written with textContent / value only, never as HTML.
import {inspectActiveForm, readActivePage, submitConfirmed} from './lib/flow.js';
import {PENDING_STATE} from './lib/candidate.js';
import {loadConfig, loadPending, savePending, clearPending} from './lib/storage.js';

const $ = id => document.getElementById(id);
const storage = {loadConfig, loadPending, savePending, clearPending};

function show(kind, text) {
  const box = $('result');
  box.hidden = false;
  box.className = 'state' + (kind ? ' ' + kind : '');
  box.textContent = text;
}

async function init() {
  $('open-options').addEventListener('click', () => chrome.runtime.openOptionsPage());
  const page = await readActivePage(chrome);
  if (!page.sourceUrl) { $('unsupported').hidden = false; return; }

  $('form-inspector').hidden = false;
  $('inspect-form').addEventListener('click', async () => {
    const button = $('inspect-form');
    const output = $('form-structure');
    button.disabled = true;
    output.hidden = false;
    output.textContent = '현재 탭에서 입력 항목 구조를 읽는 중…';
    try {
      const structure = await inspectActiveForm(chrome);
      if (!structure) throw new Error('unsupported_page');
      output.textContent = JSON.stringify(structure, null, 2);
      show('ok', '양식 항목 구조를 확인했습니다. 입력값은 읽거나 전송하지 않았습니다.');
    } catch {
      output.textContent = '';
      show('err', '현재 탭의 양식 구조를 읽지 못했습니다. 브라우저가 제한한 페이지이거나 접근할 수 없는 탭일 수 있습니다.');
    } finally {
      button.disabled = false;
    }
  });

  if (!await loadConfig()) { $('setup').hidden = false; return; }
  $('source-url').textContent = page.sourceUrl;
  $('title').value = page.title;
  if (page.selection) {
    $('selection').textContent = page.selection;
    $('selection-box').hidden = false;
    $('use-selection').addEventListener('click', () => { $('title').value = page.selection.slice(0, 300); });
  }
  $('form').hidden = false;
  $('form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('submit');
    button.disabled = true;
    show('', '접수 중…');
    try {
      const result = await submitConfirmed({
        form: {sourceUrl: page.sourceUrl, title: $('title').value, organizerUrlHint: $('hint').value},
        storage, permissions: chrome.permissions, fetchImpl: globalThis.fetch.bind(globalThis),
      });
      if (result.state !== PENDING_STATE) throw new Error('unexpected state');
      show('ok', (result.replayed ? '이미 접수된 후보입니다. ' : '접수했습니다. ')
        + '상태: 검증 대기 (공식 원문 확인 전). 접수 번호 ' + result.batchId);
      $('form').hidden = true;
    } catch (error) {
      show('err', (error && typeof error.message === 'string' ? error.message : '접수에 실패했습니다.')
        + (error?.retryable ? ' 다시 누르면 같은 접수 번호로 재시도합니다.' : ''));
      button.disabled = false;
    }
  });
}

init().catch(() => show('err', '확장을 시작하지 못했습니다.'));
