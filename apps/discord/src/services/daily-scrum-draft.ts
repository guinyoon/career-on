import {z} from "zod";
import {resolveContestFeedSource} from "./contest-feed.js";

const localId = /^[A-Za-z0-9_-]{1,80}$/u;
const opaqueId = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const email = /[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/u;
const phone = /(?:01[016789][-. ]\d{3,4}[-. ]\d{4}|\+82[-. ]?1[016789][-. ]?\d{3,4}[-. ]?\d{4})/u;
const phoneWhole = /^(?:01[016789]\d{7,8}|\+?821[016789]\d{7,8})$/u;
const safeText = (value: string) => !email.test(value) && !phone.test(value) && !phoneWhole.test(value);
const opaque = z.string().regex(opaqueId).refine(safeText);
const citationUrl = z.string().max(2048).regex(/^https?:\/\/[^\s<>]+$/u).refine(value => {
  if (!URL.canParse(value) || !safeText(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password;
});
const bindingSchema = z.object({
  guildId: z.string().regex(localId),
  localProjectId: z.string().regex(localId),
  userId: z.string().regex(localId),
  backendProjectId: z.string().regex(localId),
  actorRef: opaque,
}).strict().refine(value => value.actorRef !== value.userId);
const responseSchema = z.object({
  schemaVersion: z.literal(1),
  projectId: z.string().regex(localId),
  actorRef: opaque,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  sourceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  generatedWithAi: z.literal(false),
  truncated: z.boolean(),
  did: z.array(z.object({
    text: z.enum(["GitHub commit 기록", "GitHub pr 기록", "Figma design_version 기록"]),
    citations: z.array(z.object({activityId: opaque, url: citationUrl}).strict()).length(1),
  }).strict()).max(20),
}).strict();

export type DailyScrumDraftOptions = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  clock?: () => number;
};
type DraftInput = {guildId: string; localProjectId: string; userId: string; existingDid?: string};

function resolveBinding(input: DraftInput, env: Record<string, string | undefined>) {
  const raw = env.SCRUM_ACTIVITY_BINDINGS;
  if (!raw || raw.length > 64_000) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const result = z.array(bindingSchema).min(1).max(256).safeParse(parsed);
  if (!result.success) return null;
  const seen = new Set<string>();
  for (const entry of result.data) {
    const key = JSON.stringify([entry.guildId, entry.localProjectId, entry.userId]);
    if (seen.has(key)) return null;
    seen.add(key);
  }
  return result.data.find(entry => entry.guildId === input.guildId
    && entry.localProjectId === input.localProjectId && entry.userId === input.userId) ?? null;
}
async function readBoundedJson(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.body) throw new Error("empty draft response");
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, {once: true});
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      if (signal.aborted) throw new Error("draft timeout");
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > 65_536) {
        cancel();
        throw new Error("draft response too large");
      }
      chunks.push(next.value);
    }
    if (signal.aborted) throw new Error("draft timeout");
    const combined = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(combined));
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}
export async function fetchDailyScrumDraft(input: DraftInput, {
  env = process.env, fetchImpl = fetch, clock = Date.now,
}: DailyScrumDraftOptions = {}): Promise<{did: string; truncated: boolean}> {
  const fallback = {did: input.existingDid ?? "", truncated: false};
  if (fallback.did.trim()) return fallback;
  const binding = resolveBinding(input, env);
  if (!binding || !env.SCRUM_ACTIVITY_API_URL?.trim() || !env.SCRUM_ACTIVITY_API_TOKEN?.trim()) return fallback;
  let source: ReturnType<typeof resolveContestFeedSource>;
  try {
    source = resolveContestFeedSource({...env, CONTEST_FEED_SOURCE: "ledger",
      CONTEST_LEDGER_API_URL: env.SCRUM_ACTIVITY_API_URL,
      CONTEST_LEDGER_API_TOKEN: env.SCRUM_ACTIVITY_API_TOKEN, CONTEST_LEDGER_EXPORT_PATH: undefined});
  } catch { return fallback; }
  if (source.mode !== "ledger" || source.transport !== "http") return fallback;
  const now = clock();
  const today = new Date(now + 9 * 3_600_000);
  if (!Number.isFinite(now) || !Number.isFinite(today.valueOf())) return fallback;
  const date = today.toISOString().slice(0, 10);
  const sourceDate = new Date(now + 9 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
  const query = new URLSearchParams({actorRef: binding.actorRef, date});
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof fallback>(resolve => {
    timer = setTimeout(() => {controller.abort(); resolve(fallback);}, 400);
  });
  const request = async (): Promise<typeof fallback> => {
    try {
      const response = await fetchImpl(source.baseUrl + "/v1/projects/" + binding.backendProjectId + "/scrum-draft?" + query, {
        method: "GET", headers: {Authorization: "Bearer " + source.token, Accept: "application/json"},
        signal: controller.signal, redirect: "error",
      });
      if (controller.signal.aborted || response.status !== 200) {
        void response.body?.cancel().catch(() => undefined);
        return fallback;
      }
      const body = responseSchema.parse(await readBoundedJson(response, controller.signal));
      if (body.projectId !== binding.backendProjectId || body.actorRef !== binding.actorRef
          || body.date !== date || body.sourceDate !== sourceDate) return fallback;
      const lines: string[] = [];
      let characters = 0;
      let truncated = body.truncated;
      for (const entry of body.did) {
        const line = entry.text + " · " + entry.citations[0]!.url;
        const required = line.length + (lines.length ? 1 : 0);
        if (characters + required > 900) {truncated = true; break;}
        lines.push(line);
        characters += required;
      }
      return {did: lines.join("\n"), truncated};
    } catch { return fallback; }
  };
  try { return await Promise.race([request(), timeout]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
