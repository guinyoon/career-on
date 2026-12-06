// X-7: chrome.storage.local wrapper. Local (not sync) storage keeps the token on this device only.
// Nothing here logs or returns the token outside the configuration object.
import {readStoredConfig} from './config.js';

const CONFIG_KEY = 'careeronConfig';
const PENDING_KEY = 'careeronPendingBatch';

const area = () => globalThis.chrome.storage.local;

export async function loadConfig() {
  const stored = await area().get(CONFIG_KEY);
  return readStoredConfig(stored?.[CONFIG_KEY]);
}

export async function hasStoredToken() {
  return (await loadConfig()) !== null;
}

export async function saveConfig({baseUrl, token}) {
  await area().set({[CONFIG_KEY]: {baseUrl, token}});
}

export async function clearConfig() {
  await area().remove([CONFIG_KEY, PENDING_KEY]);
}

export async function loadPending() {
  const stored = await area().get(PENDING_KEY);
  const batch = stored?.[PENDING_KEY];
  return batch && typeof batch === 'object' && Array.isArray(batch.candidates) ? batch : null;
}

export async function savePending(batch) {
  await area().set({[PENDING_KEY]: batch});
}

export async function clearPending() {
  await area().remove(PENDING_KEY);
}
