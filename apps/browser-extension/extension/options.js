// X-7 options page wiring. The token input is never pre-filled and its value is never displayed.
import {describeOptions, resetOptions, saveOptions} from './lib/options-flow.js';

const $ = id => document.getElementById(id);

function show(kind, text) {
  const box = $('result');
  box.hidden = false;
  box.className = 'state' + (kind ? ' ' + kind : '');
  box.textContent = text;
}

async function refresh() {
  const current = await describeOptions(chrome);
  $('base').value = current.baseUrl;
  $('token').value = '';
  $('token-state').textContent = current.hasToken ? '저장된 토큰 있음 (비워 두면 유지)' : '저장된 토큰 없음';
}

$('form').addEventListener('submit', event => {
  event.preventDefault();
  // saveOptions starts the permission request synchronously, inside this user gesture.
  saveOptions({baseUrl: $('base').value, token: $('token').value}, chrome)
    .then(({origin}) => { show('ok', '저장했습니다: ' + origin); return refresh(); })
    .catch(error => show('err', error?.name === 'ConfigError' ? error.message : '저장하지 못했습니다.'));
});

$('reset').addEventListener('click', () => {
  resetOptions(chrome).then(() => { show('', '설정을 삭제했습니다.'); return refresh(); })
    .catch(() => show('err', '삭제하지 못했습니다.'));
});

refresh().catch(() => show('err', '설정을 읽지 못했습니다.'));
