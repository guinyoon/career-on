// In-memory stand-ins for the chrome.* APIs the extension uses. No browser, no network.
export function fakeChrome({tab = null, selection = '', formStructure = null, selectionThrows = false, grant = true, granted = []} = {}) {
  const store = new Map();
  const origins = new Set(granted);
  const calls = {requests: [], removes: [], scripts: []};
  return {
    calls, store, origins,
    tabs: {query: async () => (tab ? [tab] : [])},
    scripting: {
      executeScript: async ({target, func}) => {
        calls.scripts.push({target, func});
        if (selectionThrows) throw new Error('Cannot access contents of the page');
        if (func?.name === 'readFormStructure') return [{result: structuredClone(formStructure)}];
        return [{result: selection}];
      },
    },
    permissions: {
      contains: async ({origins: list}) => list.every(o => origins.has(o)),
      request: ({origins: list}) => { calls.requests.push(list); if (grant) list.forEach(o => origins.add(o)); return Promise.resolve(grant); },
      remove: async ({origins: list}) => { calls.removes.push(list); list.forEach(o => origins.delete(o)); return true; },
    },
    storage: {
      local: {
        get: async key => (store.has(key) ? {[key]: structuredClone(store.get(key))} : {}),
        set: async items => { for (const [k, v] of Object.entries(items)) store.set(k, structuredClone(v)); },
        remove: async keys => { for (const k of [].concat(keys)) store.delete(k); },
      },
    },
  };
}

/** storage object in the shape lib/flow.js expects, backed by a fakeChrome store. */
export async function flowStorage(chrome) {
  globalThis.chrome = chrome;
  const storage = await import('../extension/lib/storage.js');
  return {loadConfig: storage.loadConfig, loadPending: storage.loadPending, savePending: storage.savePending, clearPending: storage.clearPending};
}
