// X-7 popup: show the confirm form for the active tab and submit one candidate on click.
// All page-derived values are written with textContent / value only, never as HTML.
import {readActivePage, submitConfirmed} from './lib/flow.js';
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
  if (!await loadConfig()) { $('setup').hidden = false; return; }
  const page = await readActivePage(chrome);
  if (!page.sourceUrl) { $('unsupported').hidden = false; return; }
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
