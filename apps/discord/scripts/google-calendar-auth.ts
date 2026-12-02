import { exec } from "node:child_process";
import { createServer } from "node:http";
import { google } from "googleapis";
import "dotenv/config";
import { GoogleOAuthTokenStore } from "../src/services/calendar/google-token-store.js";
import { assertLoopbackRedirectUri, checkLoopbackCallback, createLoopbackOAuthState } from "../src/services/calendar/oauth-loopback.js";

// Local helper: authorizes Google Calendar once and stores the refresh token encrypted
// in data/google-oauth.enc (GOOGLE_TOKEN_KEY). The token is never written to .env or printed.
const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || "http://127.0.0.1:53682/oauth2/callback";

if (!clientId || !clientSecret) {
  throw new Error("GOOGLE_CLIENT_ID와 GOOGLE_CLIENT_SECRET을 .env에 먼저 설정해주세요.");
}

const redirect = assertLoopbackRedirectUri(redirectUri);
const store = new GoogleOAuthTokenStore();
if (!store.keyReady()) {
  throw new Error("GOOGLE_TOKEN_KEY(32바이트 base64)를 먼저 설정해주세요. refresh token은 이 키로 암호화해서만 저장합니다.");
}

const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
const scope = "https://www.googleapis.com/auth/calendar";
const state = createLoopbackOAuthState();
const authUrl = oauth2.generateAuthUrl({ access_type: "offline", prompt: "consent", scope: [scope], state: state.value });

console.log("브라우저에서 Google Calendar 권한을 승인합니다.");
if (process.platform === "win32") exec(`start "" "${authUrl.replace(/"/g, "")}"`);
else if (process.platform === "darwin") exec(`open "${authUrl.replace(/"/g, "")}"`);
else exec(`xdg-open "${authUrl.replace(/"/g, "")}"`);

const server = createServer(async (req, res) => {
  const check = checkLoopbackCallback(new URL(req.url ?? "/", redirectUri), redirect, state);
  if (!check.ok) {
    res.writeHead(check.status, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(check.reason === "wrong_path" ? "not found" : `OAuth callback 거부: ${check.reason}`);
    if (check.reason !== "wrong_path") console.error(`OAuth callback 거부: ${check.reason}`);
    // A stray request with a wrong state does not end the flow; an expired or cancelled state does.
    if (check.reason === "state_expired" || check.reason === "oauth_error") finish();
    return;
  }

  try {
    const { tokens } = await oauth2.getToken(check.code);
    if (!tokens.refresh_token) throw new Error("refresh token이 발급되지 않았습니다. Google 계정 권한을 해제한 뒤 다시 시도해주세요.");
    await store.saveRefreshToken(tokens.refresh_token);
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Google Calendar 인증 완료. 이 창을 닫아도 됩니다.");
    console.log(`Google Calendar refresh token을 암호화해서 ${store.encryptedPath}에 저장했습니다.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google OAuth 처리 실패";
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Google OAuth 처리 실패");
    console.error(message);
  } finally {
    finish();
  }
});

const expiryTimer = setTimeout(() => {
  console.error("OAuth state가 만료되었습니다. 스크립트를 다시 실행하세요.");
  server.close();
}, Math.max(0, state.expiresAt - Date.now()));

function finish(): void {
  clearTimeout(expiryTimer);
  server.close();
}

server.listen(Number(redirect.port), redirect.hostname.replace(/^\[|\]$/g, ""), () => {
  console.log(`OAuth callback 대기 중: ${redirectUri}`);
  console.log("브라우저가 자동으로 열리지 않으면 아래 URL을 직접 여세요:");
  console.log(authUrl);
});
