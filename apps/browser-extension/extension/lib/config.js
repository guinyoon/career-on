// X-7: backend configuration entered by the user on the options page. Same rules as apps/cli and
// apps/mcp (config.mjs): https only, plain http only for a loopback host, no credentials, query or
// fragment. Error messages never include the entered values.

// Same alphabet and length as the /v1 bearer rule (src/api-v1/principals.mjs).
const tokenShape = /^[A-Za-z0-9_-]{32,256}$/u;
// The backend's own loopback rule admits these Host values. `[::1]` is not offered because a
// Chrome host-permission match pattern for an IPv6 literal is not portable.
const loopbackHosts = new Set(['127.0.0.1', 'localhost']);

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Parse the backend base URL into {origin, pathPrefix}. A trailing /v1 is accepted and removed. */
export function parseBaseUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new ConfigError('백엔드 주소를 입력하세요.');
  const text = raw.trim();
  let url;
  try { url = new URL(text); } catch { throw new ConfigError('백엔드 주소가 올바른 URL이 아닙니다.'); }
  if (url.username || url.password) throw new ConfigError('백엔드 주소에 사용자 정보를 넣을 수 없습니다.');
  if (url.search || url.hash || text.includes('?') || text.includes('#')) throw new ConfigError('백엔드 주소에 query나 fragment를 넣을 수 없습니다.');
  if (url.protocol === 'http:') {
    if (!loopbackHosts.has(url.hostname)) throw new ConfigError('https 주소만 쓸 수 있습니다. http는 127.0.0.1·localhost 개발용만 허용합니다.');
  } else if (url.protocol !== 'https:') {
    throw new ConfigError('https 주소만 쓸 수 있습니다.');
  }
  const prefix = url.pathname.replace(/\/+$/u, '');
  const pathPrefix = prefix.endsWith('/v1') ? prefix.slice(0, -3) : prefix;
  return Object.freeze({origin: url.origin, pathPrefix});
}

export function parseToken(raw) {
  if (typeof raw !== 'string' || raw === '') throw new ConfigError('토큰을 입력하세요.');
  if (!tokenShape.test(raw)) throw new ConfigError('토큰 형식이 맞지 않습니다 (32~256자 A-Z a-z 0-9 _ -).');
  return raw;
}

/**
 * Host-permission match pattern for the configured backend (requested as an optional host
 * permission). Match patterns carry no port, so the pattern covers the host on every port.
 */
export function originPattern(base) {
  const url = new URL(base.origin);
  return url.protocol + '//' + url.hostname + '/*';
}

/** Validate a stored configuration object; returns null when it is missing or invalid. */
export function readStoredConfig(stored) {
  if (!stored || typeof stored !== 'object') return null;
  try {
    const base = parseBaseUrl(stored.baseUrl);
    const token = parseToken(stored.token);
    return Object.freeze({base, token});
  } catch {
    return null;
  }
}
