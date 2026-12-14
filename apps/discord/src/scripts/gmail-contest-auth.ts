import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { google } from "googleapis";
import "dotenv/config";
import { GmailContestTokenStore } from "../services/gmail-contest-token-store.js";

const ACCOUNT = "hello.guinyoon@gmail.com";
const CALLBACK = process.env.CONTEST_GMAIL_REDIRECT_URI?.trim() || "http://127.0.0.1:53682/oauth2/callback";
const clientId = process.env.CONTEST_GMAIL_CLIENT_ID?.trim() ?? "";
const clientSecret = process.env.CONTEST_GMAIL_CLIENT_SECRET?.trim() ?? "";
if (!clientId || !clientSecret) throw new Error("CONTEST_GMAIL_CLIENT_ID와 CONTEST_GMAIL_CLIENT_SECRET을 서버 .env에 설정하세요.");
const redirect = new URL(CALLBACK);
if (redirect.protocol !== "http:" || redirect.hostname !== "127.0.0.1" || redirect.pathname !== "/oauth2/callback") {
  throw new Error("CONTEST_GMAIL_REDIRECT_URI는 127.0.0.1 loopback callback이어야 합니다.");
}
const oauth = new google.auth.OAuth2(clientId, clientSecret, CALLBACK);
const state = randomBytes(24).toString("hex");
const authUrl = oauth.generateAuthUrl({
  access_type: "offline",
  prompt: "consent",
  login_hint: ACCOUNT,
  scope: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"],
  state,
});

console.log("Gmail 공고 접수·최종안 전달 연동 동의 안내:");
console.log(`- 요청 계정: ${ACCOUNT}`);
console.log("- Gmail OAuth scope는 기술적으로 이 계정의 메일 전체를 읽을 수 있습니다. 이 서비스 코드는 대상 주소·제목·허용 발신자 조건에 맞는 메일만 조회합니다.");
console.log("- 서버는 [공고 접수] 제목으로 이 계정에 도착한 메일만 읽고, 허용된 발신자의 제목과 HTTPS 공고 URL만 공모전 채널에 기록합니다.");
console.log("- 메일 본문·첨부 원본은 서버에 저장하지 않습니다. 첨부는 읽지 않으며 공식 공고 페이지에서 확인합니다.");
console.log("- Gmail 권한은 받은 공고 메일을 읽고, 양 봇이 동일 버전을 승인한 경우 검토용 최종안 메일 한 건을 보내는 데 사용합니다. OAuth 토큰은 서버의 암호화 저장소에 보관합니다.");
console.log("- OAuth 동의 화면에서 접근 권한을 직접 확인한 뒤 승인하세요. 취소하려면 이 프로세스를 종료하면 됩니다.");
console.log(`승인 URL: ${authUrl}`);

const expectedState = Buffer.from(state, "utf8");
let finished = false;
const expiryTimer = setTimeout(() => {
  console.error("Gmail OAuth expired · retry the auth command");
  finish(1);
}, 5 * 60_000);
const server = createServer(async (request, response) => {
  if (request.socket.remoteAddress !== "127.0.0.1" || request.url?.split("?", 1)[0] !== redirect.pathname) {
    response.writeHead(404).end("not found");
    return;
  }
  const url = new URL(request.url ?? "/", CALLBACK);
  const suppliedState = Buffer.from(url.searchParams.get("state") ?? "", "utf8");
  if (suppliedState.length !== expectedState.length || !timingSafeEqual(suppliedState, expectedState)) {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("OAuth state mismatch");
    return;
  }
  const code = url.searchParams.get("code");
  if (url.searchParams.has("error") || !code) {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("Gmail connection was not completed.");
    finish(1);
    return;
  }
  try {
    const { tokens } = await oauth.getToken(code);
    if (!tokens.refresh_token) throw new Error("gmail_refresh_token_missing");
    oauth.setCredentials(tokens);
    const gmail = google.gmail({ version: "v1", auth: oauth });
    const profile = await gmail.users.getProfile({ userId: "me" });
    if ((profile.data.emailAddress ?? "").toLowerCase() !== ACCOUNT) throw new Error("gmail_account_mismatch");
    await new GmailContestTokenStore().saveRefreshToken(tokens.refresh_token);
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("GUINYOON Gmail 연결이 저장되었습니다. 이 창을 닫으세요.");
    console.log(`Gmail OAuth connected · ${ACCOUNT} · token encrypted at rest`);
    finish(0);
  } catch (error) {
    const code = error instanceof Error ? error.message.replace(/[^a-z0-9_:-]/giu, "_").slice(0, 80) : "oauth_failed";
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("Gmail OAuth could not be completed.");
    console.error(`Gmail OAuth failed · ${code}`);
    finish(1);
  }
});

function finish(exitCode: number): void {
  if (finished) return;
  finished = true;
  clearTimeout(expiryTimer);
  server.close(() => { process.exitCode = exitCode; });
  setTimeout(() => process.exit(exitCode), 5_000).unref();
}

server.listen(Number(redirect.port || "80"), "127.0.0.1", () => {
  console.log(`OAuth callback listening on 127.0.0.1:${redirect.port}`);
});
