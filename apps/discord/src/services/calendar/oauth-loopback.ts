import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * CSRF `state` and redirect checks for the local (loopback) OAuth helper
 * `scripts/google-calendar-auth.ts`. Pure functions so they can be tested without a browser or network.
 */

export const LOOPBACK_STATE_TTL_MS = 5 * 60 * 1000;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Accepts only `http://127.0.0.1|localhost|[::1]:<port>/<path>` and returns the parsed URL. */
export function assertLoopbackRedirectUri(redirectUri: string): URL {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    throw new Error("GOOGLE_REDIRECT_URI 형식이 올바르지 않습니다.");
  }
  if (url.protocol !== "http:" || !LOOPBACK_HOSTS.has(url.hostname) || !url.port || url.username || url.password || url.search || url.hash) {
    throw new Error("GOOGLE_REDIRECT_URI는 로컬 OAuth용 http://127.0.0.1:<port>/... 형식을 사용해주세요.");
  }
  return url;
}

export type LoopbackOAuthState = {
  readonly value: string;
  readonly expiresAt: number;
  used: boolean;
};

export function createLoopbackOAuthState(now = Date.now(), ttlMs = LOOPBACK_STATE_TTL_MS): LoopbackOAuthState {
  return { value: randomBytes(32).toString("base64url"), expiresAt: now + ttlMs, used: false };
}

export type LoopbackCallbackCheck =
  | { ok: true; code: string }
  | { ok: false; status: 400 | 404 | 410; reason: "wrong_path" | "oauth_error" | "state_mismatch" | "state_expired" | "state_used" | "code_missing" };

function sameState(expected: string, received: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Validates one callback request. A matching, unexpired state is consumed (single use).
 * A mismatching state is rejected without consuming the expected one, so a stray request
 * cannot block the real callback.
 */
export function checkLoopbackCallback(
  requestUrl: URL,
  redirect: URL,
  state: LoopbackOAuthState,
  now = Date.now(),
): LoopbackCallbackCheck {
  if (requestUrl.pathname !== redirect.pathname) return { ok: false, status: 404, reason: "wrong_path" };
  const received = requestUrl.searchParams.get("state") ?? "";
  if (!received || !sameState(state.value, received)) return { ok: false, status: 400, reason: "state_mismatch" };
  if (state.used) return { ok: false, status: 410, reason: "state_used" };
  if (now > state.expiresAt) return { ok: false, status: 410, reason: "state_expired" };
  if (requestUrl.searchParams.get("error")) {
    state.used = true;
    return { ok: false, status: 400, reason: "oauth_error" };
  }
  const code = requestUrl.searchParams.get("code") ?? "";
  if (!code) return { ok: false, status: 400, reason: "code_missing" };
  state.used = true;
  return { ok: true, code };
}
