import { dirname, resolve } from "node:path";
import { google, type gmail_v1 } from "googleapis";
import { hasCurrentPlanningConsensus, type ProjectWorkflow } from "./project-workflow.js";
import { updateJsonFile } from "../storage/atomic-file.js";
import { GmailContestTokenStore } from "./gmail-contest-token-store.js";

const ACCOUNT = "hello.guinyoon@gmail.com";
const STATE_FILE = "data/gmail-contest-final-outbox.json";
type Delivery = { workflowId: string; planVersion: string; planDigest: string; status: "sending" | "sent"; gmailMessageId?: string; updatedAt: string };
type State = Delivery[];

export function extractApprovedFinalPlan(workflow: ProjectWorkflow): { planVersion: string; planDigest: string; markdown: string } | null {
  if (!hasCurrentPlanningConsensus(workflow)) return null;
  const quality = workflow.planningQuality;
  if (workflow.stage !== "plan_approval" || !quality?.passed || !workflow.planVersion || !workflow.planDigest
    || quality.consensus.planVersion !== workflow.planVersion || quality.consensus.planDigest !== workflow.planDigest
    || quality.consensus.approvals.length !== 2
    || !(["iseol", "guinyoon"] as const).every((role) => quality.consensus.approvals.some((approval) =>
      approval.role === role && approval.decision === "approve" && approval.blockers.length === 0))) return null;
  const text = workflow.artifacts?.at(-1)?.text ?? "";
  const match = /(?:^|\n)## 최종 통합 기획안\n\n([\s\S]*?)(?=\n\n## 내부 평가 대응|\n\n### 평가 기준 대응 · 내부 참고|\n\n## 최종 동일 버전 상호 승인|$)/u.exec(text);
  if (!match?.[1]?.trim()) return null;
  return { planVersion: workflow.planVersion, planDigest: workflow.planDigest, markdown: match[1].trim() };
}

export function createGmailContestFinalDelivery(input: {
  gmail: Pick<gmail_v1.Gmail, "users">;
  stateFile?: string;
  now?: () => Date;
}) {
  const stateFile = resolve(input.stateFile ?? STATE_FILE);
  const now = input.now ?? (() => new Date());
  return async (workflow: ProjectWorkflow): Promise<"sent" | "already-sent" | "not-ready"> => {
    const plan = extractApprovedFinalPlan(workflow);
    if (!plan) return "not-ready";
    const claimed = await updateJsonFile<State, boolean>(stateFile, [], (state) => {
      if (state.some((item) => item.workflowId === workflow.id && item.planDigest === plan.planDigest)) return { next: state, result: false, write: false };
      if (state.some((item) => item.workflowId === workflow.id && item.status === "sending")) return { next: state, result: false, write: false };
      return { next: [...state, { workflowId: workflow.id, planVersion: plan.planVersion, planDigest: plan.planDigest,
        status: "sending", updatedAt: now().toISOString() }], result: true };
    });
    if (!claimed) return "already-sent";
    const profile = await input.gmail.users.getProfile({ userId: "me" });
    if ((profile.data.emailAddress ?? "").toLowerCase() !== ACCOUNT) throw new Error("gmail_account_mismatch");
    const filename = `${safeFilename(workflow.title)}-최종기획안.md`;
    const subject = encodeHeader(`${workflow.title} 기획안`);
    const body = "이 메일은 이설과 구인윤이 같은 최종 버전을 승인한 검토용 기획안입니다. 공모전 공식 접수와 혼동하지 마세요. 실제 제출은 별도 절차입니다.";
    const boundary = `guinyoon-${plan.planDigest.slice(0, 24)}`;
    const mime = [
      `From: ${ACCOUNT}`, `To: ${ACCOUNT}`, `Subject: ${subject}`, "MIME-Version: 1.0",
      `Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", Buffer.from(body).toString("base64"),
      `--${boundary}`, `Content-Type: text/markdown; name="${encodeURIComponent(filename)}"`,
      `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(filename)}`, "Content-Transfer-Encoding: base64", "",
      wrapBase64(Buffer.from(plan.markdown, "utf8").toString("base64")), `--${boundary}--`, "",
    ].join("\r\n");
    const response = await input.gmail.users.messages.send({ userId: "me", requestBody: { raw: Buffer.from(mime, "utf8").toString("base64url") } });
    await updateJsonFile<State, void>(stateFile, [], (state) => ({ next: state.map((item) => item.workflowId === workflow.id && item.planDigest === plan.planDigest
      ? { ...item, status: "sent", gmailMessageId: response.data.id ?? undefined, updatedAt: now().toISOString() } : item), result: undefined }));
    return "sent";
  };
}

export function createConfiguredGmailContestFinalDelivery(env = process.env) {
  if (env.CONTEST_GMAIL_FINAL_DELIVERY_ENABLED !== "true") return undefined;
  const clientId = env.CONTEST_GMAIL_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.CONTEST_GMAIL_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) throw new Error("gmail_final_delivery_oauth_config_missing");
  const oauth = new google.auth.OAuth2(clientId, clientSecret);
  return async (workflow: ProjectWorkflow) => {
    const refreshToken = await new GmailContestTokenStore(env.CHATGPT_PLAN_STORAGE_KEY).getRefreshToken();
    if (!refreshToken) throw new Error("gmail_oauth_not_connected");
    oauth.setCredentials({ refresh_token: refreshToken });
    return createGmailContestFinalDelivery({ gmail: google.gmail({ version: "v1", auth: oauth }) })(workflow);
  };
}

function encodeHeader(value: string): string { return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`; }
function wrapBase64(value: string): string { return value.match(/.{1,76}/gu)?.join("\r\n") ?? ""; }
function safeFilename(value: string): string { return value.replace(/[\\/:*?"<>|\u0000-\u001f]/gu, "_").slice(0, 80) || "공모전"; }
