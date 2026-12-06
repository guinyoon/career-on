// X-7 options: validate the backend address and token, then ask for the one host permission the
// extension needs. chrome.permissions.request must start inside the click handler (user gesture), so
// it is called before the first await.
import {ConfigError, originPattern, parseBaseUrl, parseToken, readStoredConfig} from './config.js';

const CONFIG_KEY = 'careeronConfig';
const PENDING_KEY = 'careeronPendingBatch';

/** Save from the options form. An empty token keeps the previously stored token. */
export async function saveOptions({baseUrl, token}, chrome) {
  const base = parseBaseUrl(baseUrl);
  if (token) parseToken(token);
  const pattern = originPattern(base);
  const request = chrome.permissions.request({origins: [pattern]});
  const granted = await request;
  if (!granted) throw new ConfigError('백엔드 주소 접근 권한이 허용되지 않아 저장하지 않았습니다.');
  const previous = readStoredConfig((await chrome.storage.local.get(CONFIG_KEY))?.[CONFIG_KEY]);
  const nextToken = token || previous?.token;
  if (!nextToken) {
    if (!previous || originPattern(previous.base) !== pattern) await chrome.permissions.remove({origins: [pattern]});
    throw new ConfigError('토큰을 입력하세요.');
  }
  await chrome.storage.local.set({[CONFIG_KEY]: {baseUrl: base.origin + base.pathPrefix, token: nextToken}});
  // A pending batch belongs to the previous backend; never resend it elsewhere.
  if (previous && previous.base.origin !== base.origin) {
    await chrome.storage.local.remove(PENDING_KEY);
    const old = originPattern(previous.base);
    if (old !== pattern) await chrome.permissions.remove({origins: [old]});
  }
  return {origin: base.origin, pattern};
}

/** Forget the configuration and give back the host permission. */
export async function resetOptions(chrome) {
  const previous = readStoredConfig((await chrome.storage.local.get(CONFIG_KEY))?.[CONFIG_KEY]);
  await chrome.storage.local.remove([CONFIG_KEY, PENDING_KEY]);
  if (previous) await chrome.permissions.remove({origins: [originPattern(previous.base)]});
}

/** What the options page may display: the address, and only whether a token exists. */
export async function describeOptions(chrome) {
  const previous = readStoredConfig((await chrome.storage.local.get(CONFIG_KEY))?.[CONFIG_KEY]);
  return previous ? {baseUrl: previous.base.origin + previous.base.pathPrefix, hasToken: true} : {baseUrl: '', hasToken: false};
}
