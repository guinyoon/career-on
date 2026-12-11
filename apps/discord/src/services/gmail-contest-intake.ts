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
const SUBJECT_PREFIX = "[공고 접수]";
const POLL_MS = 60_000;
const MAX_MESSAGES = 50;
const MAX_BODY_BYTES = 512_000;
const STATE_FILE = "data/gmail-contest-intake.json";

type IntakeState = { enabledAt: number; processed: string[] };
type GmailIntakeConfig = { clientId: string; clientSecret: string; allowedSenders: Set<string> };

function configuration(env: NodeJS.ProcessEnv): GmailIntakeConfig | null {
  if (env.CONTEST_GMAIL_INTAKE_ENABLED?.trim() !== "true") return null;
  const clientId = env.CONTEST_GMAIL_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.CONTEST_GMAIL_CLIENT_SECRET?.trim() ?? "";
  const allowedSenders = new Set((env.CONTEST_GMAIL_ALLOWED_SENDERS ?? "").split(",")
    .map((value) => value.trim().toLowerCase()).filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value)));
  if (!clientId || !clientSecret || allowedSenders.size === 0) return null;
  return { clientId, clientSecret, allowedSenders };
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

function contestFromMessage(message: gmail_v1.Schema$Message): Contest | null {
  const subject = header(message, "subject");
  if (!subject.startsWith(SUBJECT_PREFIX)) return null;
  const title = subject.slice(SUBJECT_PREFIX.length).replace(/^\s*[:|—-]\s*/u, "")
    .replace(/\s*\|\s*마감\s*\d{4}-\d{2}-\d{2}\s*$/u, "")
    .replace(/[\r\n\t]+/gu, " ").replace(/\s+/gu, " ").replace(/@/gu, "@\u200b").trim().slice(0, 180);
  const body = plainTextBody(message.payload);
  const candidates = body.match(/https:\/\/[^\s<>"'\])}]+/giu) ?? [];
  const url = candidates.map((value) => value.replace(/[),.;!?]+$/u, ""))
    .find((value) => isPublicHttpsUrl(value));
  if (!title || !url) return null;
  return {
    title,
    url,
    homepage: url,
    sources: ["이메일"],
    field: "미확인",
    target: "미확인",
    host: "미확인",
    period: "마감일 미확인",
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

async function poll(client: Client, gmail: gmail_v1.Gmail, config: GmailIntakeConfig): Promise<void> {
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
      q: `to:${INBOX} subject:"${SUBJECT_PREFIX}" after:${after} {${senderQuery}}`,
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
    await publishManualContestIntake(client, contest);
    processed.add(key);
    state.processed = [...processed];
    await saveState(state);
  }
  if (processed.size !== state.processed.length) {
    state.processed = [...processed];
    await saveState(state);
  }
}

export function startGmailContestIntakePolling(client: Client, env = process.env): void {
  const config = configuration(env);
  if (!config) {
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
      if (!refreshToken) throw new Error("gmail_oauth_not_connected");
      const auth = new google.auth.OAuth2(config.clientId, config.clientSecret);
      auth.setCredentials({ refresh_token: refreshToken });
      await poll(client, google.gmail({ version: "v1", auth }), config);
    } catch (error) {
      const code = error instanceof Error ? error.message.replace(/[^a-z0-9_:-]/giu, "_").slice(0, 80) : "unknown";
      console.warn(`Gmail contest intake poll failed · ${code}`);
    } finally { running = false; }
  };
  void run();
  setInterval(() => void run(), POLL_MS);
  console.log("Gmail contest intake polling enabled · read-only · 60s");
}
