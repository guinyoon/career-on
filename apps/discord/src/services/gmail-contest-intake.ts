import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { readFile } from "node:fs/promises";
import { google, type gmail_v1 } from "googleapis";
import type { Client } from "discord.js";
import { publishManualContestIntake } from "./contest-feed.js";
import { GmailContestTokenStore } from "./gmail-contest-token-store.js";
import type { Contest } from "./contests.js";
import { writeJsonAtomic } from "../storage/atomic-file.js";

const INBOX = "hello.guinyoon@gmail.com";
const SUBJECT_PREFIXES = ["[커리온]", "[공고 접수]"] as const;
const POLL_MS = 60_000;
const MAX_MESSAGES = 50;
const MAX_BODY_BYTES = 512_000;
const STATE_FILE = "data/gmail-contest-intake.json";
let runtimePollStatus = "수신기 시작 전";

type IntakeState = { enabledAt: number; processed: string[] };
type GmailIntakeConfig = { clientId: string; clientSecret: string; allowedSenders: Set<string> };
type ParsedContestEmail = Partial<Pick<Contest,
  "host" | "period" | "deadlineDate" | "deadlineAt" | "target" | "totalPrize" | "topic"
  | "participationConditions" | "submissionDetails" | "recommendationReason"
>> & { officialUrl?: string };

const EMAIL_FIELD_LABELS: ReadonlyMap<string, keyof ParsedContestEmail> = new Map([
  ["주최기관", "host"], ["주최기관명", "host"], ["주최주관", "host"],
  ["접수기간", "period"], ["모집기간", "period"],
  ["마감날짜및정확한시각", "deadlineAt"], ["마감일시", "deadlineAt"], ["마감날짜", "deadlineAt"], ["마감시각", "deadlineAt"], ["마감일", "deadlineAt"],
  ["참가자격", "target"], ["참가대상", "target"], ["응모대상", "target"], ["지원자격", "target"],
  ["개인팀참가조건", "participationConditions"], ["개인또는팀참가조건", "participationConditions"], ["개인팀조건", "participationConditions"], ["참가조건", "participationConditions"],
  ["시상및상금", "totalPrize"], ["시상상금", "totalPrize"], ["총상금", "totalPrize"], ["상금", "totalPrize"],
  ["공모주제", "topic"], ["주제", "topic"],
  ["제출방법및제출물", "submissionDetails"], ["제출방법", "submissionDetails"], ["제출물", "submissionDetails"],
  ["추천이유", "recommendationReason"],
  ["공식공고링크", "officialUrl"], ["공식링크", "officialUrl"], ["공고링크", "officialUrl"],
]);

function configuration(env: NodeJS.ProcessEnv): GmailIntakeConfig | null {
  if (env.CONTEST_GMAIL_INTAKE_ENABLED?.trim() !== "true") return null;
  const clientId = env.CONTEST_GMAIL_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.CONTEST_GMAIL_CLIENT_SECRET?.trim() ?? "";
  const allowedSenders = new Set((env.CONTEST_GMAIL_ALLOWED_SENDERS ?? "").split(",")
    .map((value) => value.trim().toLowerCase()).filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value)));
  if (!clientId || !clientSecret || allowedSenders.size === 0) return null;
  return { clientId, clientSecret, allowedSenders };
}

/** Safe operator-facing state: never includes mailbox credentials or OAuth material. */
export function gmailContestIntakeStatus(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CONTEST_GMAIL_INTAKE_ENABLED?.trim() !== "true") return "꺼짐 (CONTEST_GMAIL_INTAKE_ENABLED=true 필요)";
  const missing: string[] = [];
  if (!env.CONTEST_GMAIL_CLIENT_ID?.trim()) missing.push("OAuth client ID");
  if (!env.CONTEST_GMAIL_CLIENT_SECRET?.trim()) missing.push("OAuth client secret");
  if (!(env.CONTEST_GMAIL_ALLOWED_SENDERS ?? "").split(",").some((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value.trim()))) missing.push("허용 발신자");
  if (missing.length) return `설정 미완료 (${missing.join(", ")})`;
  return env === process.env ? runtimePollStatus : "활성 설정됨 (실행 상태 미확인)";
}

function decodePart(part: gmail_v1.Schema$MessagePart): string {
  const data = part.body?.data;
  if (!data) return "";
  const bytes = Buffer.from(data, "base64url");
  if (bytes.byteLength > MAX_BODY_BYTES) return "";
  return bytes.toString("utf8");
}

function plainTextBody(payload?: gmail_v1.Schema$MessagePart): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain") return decodePart(payload);
  return (payload.parts ?? []).map(plainTextBody).filter(Boolean).join("\n").slice(0, MAX_BODY_BYTES);
}

function header(message: gmail_v1.Schema$Message, name: string): string {
  return message.payload?.headers?.find((entry) => entry.name?.toLowerCase() === name.toLowerCase())?.value?.trim() ?? "";
}

function senderAddress(from: string): string {
  const angle = from.match(/<([^<>]+)>/u)?.[1];
  return (angle ?? from).trim().toLowerCase();
}

function normalizeEmailFieldLabel(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[\s·/]/gu, "");
}

function parseEmailFields(body: string): ParsedContestEmail {
  const values = new Map<keyof ParsedContestEmail, string[]>();
  let activeField: keyof ParsedContestEmail | undefined;
  for (const rawLine of body.split(/\r?\n/u)) {
    const line = rawLine.trim().replace(/^[-*•]\s*/u, "");
    if (!line) continue;
    const match = line.match(/^\*\*([^*]{1,80})\*\*\s*[:：]\s*(.*)$/u)
      ?? line.match(/^([^:：]{1,80})\s*[:：]\s*(.*)$/u);
    const field = match ? EMAIL_FIELD_LABELS.get(normalizeEmailFieldLabel(match[1] ?? "")) : undefined;
    if (match && field) {
      activeField = field;
      const current = values.get(field) ?? [];
      if (match[2]?.trim()) current.push(match[2].trim());
      values.set(field, current);
      continue;
    }
    if (activeField) values.get(activeField)?.push(line);
  }

  const parsed: ParsedContestEmail = {};
  for (const [field, parts] of values) {
    const value = parts.join("\n").trim().slice(0, 2_000);
    if (value) Object.assign(parsed, { [field]: value });
  }
  return parsed;
}

function parseKstDeadline(raw?: string): Pick<Contest, "deadlineDate" | "deadlineAt"> {
  if (!raw) return {};
  const dateMatch = raw.match(/(?<!\d)(20\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?/u);
  if (!dateMatch) return {};
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const checked = new Date(Date.UTC(year, month - 1, day));
  if (checked.getUTCFullYear() !== year || checked.getUTCMonth() !== month - 1 || checked.getUTCDate() !== day) return {};
  const deadlineDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const meridiem = raw.match(/오전|오후/u)?.[0];
  const timeMatch = raw.match(/(?<!\d)(\d{1,2})\s*[:시]\s*(\d{1,2})?\s*분?/u);
  if (!timeMatch) return { deadlineDate };
  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2] ?? 0);
  if (hour > 23 || minute > 59) return { deadlineDate };
  if (meridiem === "오후" && hour < 12) hour += 12;
  if (meridiem === "오전" && hour === 12) hour = 0;
  const deadlineAt = `${deadlineDate}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+09:00`;
  return { deadlineDate, deadlineAt };
}

function titleFromSubject(subject: string): string | undefined {
  const prefix = SUBJECT_PREFIXES.find((candidate) => subject.startsWith(candidate));
  if (!prefix) return undefined;
  const title = subject.slice(prefix.length)
    .replace(/^\s*[:|—-]\s*/u, "")
    .replace(/^\s*\[D-(?:\d+|DAY)\]\s*/iu, "")
    .replace(/\s*\|\s*마감\s*\d{4}[-./]\d{1,2}[-./]\d{1,2}\s*$/u, "")
    .replace(/[\r\n\t]+/gu, " ").replace(/\s+/gu, " ").trim();
  return title ? title.replace(/@/gu, "@\u200b").slice(0, 180) : undefined;
}

function contestFromMessage(message: gmail_v1.Schema$Message): Contest | null {
  const subject = header(message, "subject");
  const title = titleFromSubject(subject);
  const body = plainTextBody(message.payload);
  const fields = parseEmailFields(body);
  const candidates = [fields.officialUrl ?? "", ...(body.match(/https:\/\/[^\s<>"'\])}]+/giu) ?? [])];
  const url = candidates.map((value) => value.replace(/[),.;!?]+$/u, ""))
    .find((value) => isPublicHttpsUrl(value));
  if (!title || !url) return null;
  const subjectDeadline = subject.match(/마감\s*[:：]?\s*(20\d{2}[-./]\d{1,2}[-./]\d{1,2})/u)?.[1];
  const parsedDeadline = parseKstDeadline(fields.deadlineAt);
  const deadline = parsedDeadline.deadlineDate ? parsedDeadline : parseKstDeadline(subjectDeadline);
  return {
    title,
    url,
    homepage: url,
    sources: ["이메일"],
    field: "공모전",
    topic: fields.topic,
    host: fields.host ?? "미확인",
    target: fields.target ?? "미확인",
    period: fields.period ?? "접수 기간 미확인",
    ...deadline,
    totalPrize: fields.totalPrize,
    participationConditions: fields.participationConditions,
    submissionDetails: fields.submissionDetails,
    recommendationReason: fields.recommendationReason,
    attachments: [],
    status: "이메일 접수 · 공식 공고 확인 전",
    detailStatus: "unavailable",
  };
}

function isPublicHttpsUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/gu, "");
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
      || host.endsWith(".internal") || host.endsWith(".lan") || isIP(host) !== 0) return false;
    return true;
  } catch { return false; }
}

function messageKey(id: string): string {
  return createHash("sha256").update(id).digest("hex");
}

async function loadState(): Promise<IntakeState> {
  const raw = await readFile(STATE_FILE, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  if (!raw) {
    const initial = { enabledAt: Date.now(), processed: [] };
    await saveState(initial);
    return initial;
  }
  const value = JSON.parse(raw) as Partial<IntakeState>;
  return {
    enabledAt: typeof value.enabledAt === "number" && Number.isFinite(value.enabledAt) ? value.enabledAt : Date.now(),
    processed: Array.isArray(value.processed) ? value.processed.filter((entry): entry is string => typeof entry === "string" && /^[a-f0-9]{64}$/u.test(entry)) : [],
  };
}

async function saveState(state: IntakeState): Promise<void> {
  await writeJsonAtomic(STATE_FILE, { enabledAt: state.enabledAt, processed: state.processed.slice(-5000) });
}

export async function processGmailContestCandidate(input: {
  contest: Contest | null;
  publish: (contest: Contest) => Promise<{ published: number; duplicate: number; held?: boolean }>;
  observePublished?: (contest: Contest) => void;
}): Promise<"invalid" | "queued" | "duplicate" | "published"> {
  if (!input.contest) return "invalid";
  input.observePublished?.(input.contest);
  const result = await input.publish(input.contest);
  if (result.held) return "queued";
  if (result.published <= 0) return "duplicate";
  return "published";
}

async function poll(client: Client, gmail: gmail_v1.Gmail, config: GmailIntakeConfig, observePublished?: (contest: Contest) => void): Promise<void> {
  const state = await loadState();
  const profile = await gmail.users.getProfile({ userId: "me" });
  if ((profile.data.emailAddress ?? "").toLowerCase() !== INBOX) throw new Error("gmail_account_mismatch");
  const after = Math.floor(state.enabledAt / 1000);
  const senderQuery = [...config.allowedSenders].map((sender) => `from:${sender}`).join(" ");
  const listedMessages: gmail_v1.Schema$Message[] = [];
  let pageToken: string | undefined;
  // Gmail list pages are newest-first. Keep a generous bound so a pathological
  // backlog cannot monopolize the bot process; surface the bound explicitly.
  for (let page = 0; page < 100; page += 1) {
    const listed = await gmail.users.messages.list({
      userId: "me",
      q: `to:${INBOX} after:${after} {${senderQuery}} {subject:커리온 subject:"공고 접수"}`,
      maxResults: MAX_MESSAGES,
      pageToken,
    });
    listedMessages.push(...(listed.data.messages ?? []));
    pageToken = listed.data.nextPageToken ?? undefined;
    if (!pageToken) break;
  }
  if (pageToken) {
    console.error("Gmail contest intake backlog exceeds 5000 messages · older matching messages remain pending");
  }
  const processed = new Set(state.processed);
  const messages = [...listedMessages].reverse();
  for (const item of messages) {
    if (!item.id) continue;
    const key = messageKey(item.id);
    if (processed.has(key)) continue;
    const fetched = await gmail.users.messages.get({ userId: "me", id: item.id, format: "full" });
    const message = fetched.data;
    const internalDate = Number(message.internalDate ?? 0);
    if (internalDate < state.enabledAt) continue;
    if (!config.allowedSenders.has(senderAddress(header(message, "from")))) continue;
    const contest = contestFromMessage(message);
    if (!contest) {
      console.warn("Gmail contest intake skipped · invalid_subject_or_official_url");
      processed.add(key);
      continue;
    }
    const outcome = await processGmailContestCandidate({ contest, publish: (item) => publishManualContestIntake(client, item), observePublished });
    if (outcome === "queued" && !observePublished) {
      console.warn("Gmail contest intake held · official-research queue unavailable; message remains pending");
      continue;
    }
    processed.add(key);
    state.processed = [...processed];
    await saveState(state);
  }
  if (processed.size !== state.processed.length) {
    state.processed = [...processed];
    await saveState(state);
  }
}

export function startGmailContestIntakePolling(client: Client, env = process.env, observePublished?: (contest: Contest) => void): void {
  const config = configuration(env);
  if (!config) {
    if (env === process.env) runtimePollStatus = gmailContestIntakeStatus(env);
    console.log("Gmail contest intake disabled · requires explicit enable, OAuth credentials, and allowed sender");
    return;
  }
  const tokenStore = new GmailContestTokenStore(env.CHATGPT_PLAN_STORAGE_KEY);
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await loadState();
      const refreshToken = await tokenStore.getRefreshToken();
      if (!refreshToken) {
        if (env === process.env) runtimePollStatus = "OAuth 토큰 미연결";
        throw new Error("gmail_oauth_not_connected");
      }
      const auth = new google.auth.OAuth2(config.clientId, config.clientSecret);
      auth.setCredentials({ refresh_token: refreshToken });
      await poll(client, google.gmail({ version: "v1", auth }), config, observePublished);
      if (env === process.env) runtimePollStatus = `정상 · 마지막 확인 ${new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} KST`;
    } catch (error) {
      const code = error instanceof Error ? error.message.replace(/[^a-z0-9_:-]/giu, "_").slice(0, 80) : "unknown";
      if (env === process.env) runtimePollStatus = `오류 · ${code}`;
      console.warn(`Gmail contest intake poll failed · ${code}`);
    } finally { running = false; }
  };
  void run();
  setInterval(() => void run(), POLL_MS);
  console.log("Gmail contest intake polling enabled · read-only · 60s");
}
