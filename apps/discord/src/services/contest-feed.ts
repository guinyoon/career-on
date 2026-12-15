import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  Guild,
  type GuildMember,
  PermissionFlagsBits,
  TextChannel,
} from "discord.js";
import {
  createContestVoteId,
  listContestVotesForChannel,
  saveContestVote,
  updateContestVote,
  type ContestVote,
} from "./contest-votes.js";
import { listActiveItContestsWithHealth, type Contest, type ContestAttachment } from "./contests.js";
import { classifyGuinyoonContest, isGuinyoonContestEligible, type GuinyoonContestScope } from "./contest-fit.js";
import { safeErrorType } from "./safe-error.js";
import { CONTEST_MINIMUM_REMAINING_TIME_MS, hasKnownContestDeadline, isContestDeadlinePassed, isContestDeadlineTooClose } from "./contest-time.js";
import {
  ledgerFeedListings,
  ledgerListingKey,
  parseCandidateLedgerExport,
} from "./opportunity-candidates.js";

const DATA_FILE = resolve(process.cwd(), "data", "contest-feed.json");
export const CONTEST_POLL_INTERVAL_MS = 60 * 60 * 1000;

/// P1-D / P1-D2 feed source switch. Unset or "collector" keeps the current behavior (the bot crawls the portals
// itself). "ledger" reads the backend candidate ledger: by default over HTTP from GET /v1/candidates/ledger
// (CONTEST_LEDGER_API_URL, loopback only, default http://127.0.0.1:5186, bearer token CONTEST_LEDGER_API_TOKEN with
// scope opportunity:read). Fallback: CONTEST_LEDGER_EXPORT_PATH reads a `node src/intake/cli.mjs export --out` file.
// Exactly one of the two transports must be configured.
export const CONTEST_FEED_SOURCE_ENV = "CONTEST_FEED_SOURCE";
export const CONTEST_LEDGER_EXPORT_ENV = "CONTEST_LEDGER_EXPORT_PATH";
export const CONTEST_LEDGER_MAX_AGE_ENV = "CONTEST_LEDGER_MAX_AGE_MINUTES";
export const CONTEST_LEDGER_API_URL_ENV = "CONTEST_LEDGER_API_URL";
export const CONTEST_LEDGER_API_TOKEN_ENV = "CONTEST_LEDGER_API_TOKEN";
export const CONTEST_AUTO_COLLECTOR_ENABLED_ENV = "CONTEST_AUTO_COLLECTOR_ENABLED";
export const DEFAULT_CONTEST_LEDGER_API_URL = "http://127.0.0.1:5186";
const DEFAULT_LEDGER_MAX_AGE_MS = 3 * CONTEST_POLL_INTERVAL_MS;
const LEDGER_HTTP_TIMEOUT_MS = 15_000;
const LEDGER_MAX_RESPONSE_CHARS = 16 * 1024 * 1024;

export type ContestFeedSource =
  | { mode: "collector" }
  | { mode: "ledger"; transport: "file"; exportPath: string; maxAgeMs: number }
  | { mode: "ledger"; transport: "http"; baseUrl: string; token: string; maxAgeMs: number };

export type ContestResearchResolver = (contest: Contest) => Contest | undefined;
export type ContestResearchFeedGate = {
  observe: (contests: readonly Contest[]) => void;
  resolve: ContestResearchResolver;
  listCandidates: () => readonly Contest[];
};
let contestResearchFeedGate: ContestResearchFeedGate | undefined;

export function configureContestResearchFeedGate(gate: ContestResearchFeedGate | undefined): void {
  contestResearchFeedGate = gate;
}

/** Portal crawling is on by default; an explicit false/0/off keeps deployments able to pause it. */
export function isContestAutoCollectorEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const value = env[CONTEST_AUTO_COLLECTOR_ENABLED_ENV]?.trim().toLowerCase();
  return value !== "false" && value !== "0" && value !== "off";
}

/** The backend /v1 API only answers loopback hosts; refuse anything else instead of sending the token there. */
function loopbackBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${CONTEST_LEDGER_API_URL_ENV} 값이 올바른 URL이 아닙니다.`);
  }
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname) || url.username || url.password ||
      (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) {
    throw new Error(`${CONTEST_LEDGER_API_URL_ENV}는 http://127.0.0.1:<port> 또는 http://localhost:<port> 형식이어야 합니다.`);
  }
  return url.origin;
}

export function resolveContestFeedSource(env: Record<string, string | undefined> = process.env): ContestFeedSource {
  const mode = env[CONTEST_FEED_SOURCE_ENV]?.trim() || "collector";
  if (mode === "collector") return { mode };
  // A typo must not silently fall back to another source.
  if (mode !== "ledger") throw new Error(`${CONTEST_FEED_SOURCE_ENV}는 collector 또는 ledger여야 합니다: ${mode}`);
  const minutes = env[CONTEST_LEDGER_MAX_AGE_ENV]?.trim();
  const maxAgeMs = minutes ? Number(minutes) * 60_000 : DEFAULT_LEDGER_MAX_AGE_MS;
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0) throw new Error(`${CONTEST_LEDGER_MAX_AGE_ENV} 값이 올바르지 않습니다: ${minutes}`);
  const exportPath = env[CONTEST_LEDGER_EXPORT_ENV]?.trim();
  const token = env[CONTEST_LEDGER_API_TOKEN_ENV]?.trim();
  if (exportPath && token) {
    throw new Error(`${CONTEST_LEDGER_API_TOKEN_ENV}와 ${CONTEST_LEDGER_EXPORT_ENV} 중 하나만 설정해야 합니다.`);
  }
  if (exportPath) return { mode, transport: "file", exportPath: resolve(exportPath), maxAgeMs };
  if (!token) {
    throw new Error(`ledger 피드에는 ${CONTEST_LEDGER_API_TOKEN_ENV}(백엔드 /v1) 또는 ${CONTEST_LEDGER_EXPORT_ENV}(내보내기 파일) 환경변수가 필요합니다.`);
  }
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new Error(`${CONTEST_LEDGER_API_TOKEN_ENV} 형식이 올바르지 않습니다.`);
  const baseUrl = loopbackBaseUrl(env[CONTEST_LEDGER_API_URL_ENV]?.trim() || DEFAULT_CONTEST_LEDGER_API_URL);
  return { mode, transport: "http", baseUrl, token, maxAgeMs };
}

export type LedgerFetch = (url: string, init: { method: string; headers: Record<string, string>; signal: AbortSignal; redirect: "error" }) =>
  Promise<{ status: number; text(): Promise<string> }>;

/**
 * GET /v1/candidates/ledger. Any non-200 answer, an oversized or malformed body throws, so the caller logs a
 * failure instead of "no new postings". Error messages carry the status and stable error code only, never the token.
 */
export async function fetchCandidateLedgerView(
  source: { baseUrl: string; token: string },
  fetchImpl: LedgerFetch = fetch as unknown as LedgerFetch,
): Promise<unknown> {
  let response: Awaited<ReturnType<LedgerFetch>>;
  try {
    response = await fetchImpl(`${source.baseUrl}/v1/candidates/ledger`, {
      method: "GET",
      headers: { Authorization: `Bearer ${source.token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(LEDGER_HTTP_TIMEOUT_MS),
      redirect: "error",
    });
  } catch (error) {
    throw new Error(`후보 원장 API에 연결할 수 없습니다 (${source.baseUrl}): ${error instanceof Error ? error.name : "error"}`);
  }
  const text = await response.text();
  if (text.length > LEDGER_MAX_RESPONSE_CHARS) throw new Error("후보 원장 API 응답이 너무 큽니다.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`후보 원장 API 응답을 읽을 수 없습니다 (HTTP ${response.status}).`);
  }
  if (response.status !== 200) {
    const error = typeof body === "object" && body !== null ? (body as { error?: { code?: unknown } }).error : undefined;
    const code = typeof error?.code === "string" ? error.code : "unknown";
    throw new Error(`후보 원장 API 오류 (HTTP ${response.status}, ${code})`);
  }
  return body;
}

export type ContestFeedListings = {
  source: "collector" | "ledger";
  contests: Contest[];
  excludedByScope: Array<{ reasonCode: GuinyoonContestScope["reasonCode"]; count: number }>;
  expiredCount: number;
  unknownDeadlineCount: number;
  tooCloseDeadlineCount: number;
  /** Feed state keys for a listing; the first is written, any of them counts as already handled. */
  keysOf: (contest: ContestCardData & { sources?: string[] }) => string[];
  /** Ledger mode: producers whose latest run did not complete. Collector mode reports none (unchanged behavior). */
  incompleteSources: string[];
  canReportNoNewPostings: boolean;
  /** Collector leads withheld because their current official-research result is not promotion eligible. */
  heldForResearchCount?: number;
};

function applyGuinyoonContestScope(
  contests: readonly Contest[], now = new Date(),
): Pick<ContestFeedListings, "contests" | "excludedByScope" | "expiredCount" | "unknownDeadlineCount" | "tooCloseDeadlineCount"> {
  const eligible: Contest[] = [];
  const excluded = new Map<GuinyoonContestScope["reasonCode"], number>();
  let expiredCount = 0;
  let unknownDeadlineCount = 0;
  let tooCloseDeadlineCount = 0;
  for (const contest of contests) {
    if (!hasKnownContestDeadline(contest)) {
      unknownDeadlineCount += 1;
      continue;
    }
    if (isContestDeadlinePassed(contest, now)) {
      expiredCount += 1;
      continue;
    }
    if (isContestDeadlineTooClose(contest, now, CONTEST_MINIMUM_REMAINING_TIME_MS)) {
      tooCloseDeadlineCount += 1;
      continue;
    }
      // Persisted decisions are a useful audit snapshot, never an eligibility override:
      // recompute from the current structured title/field/submission evidence each time.
      const computed = classifyGuinyoonContest(contest);
      // A typed merge conflict is an explicit conservative hold, not a persisted eligibility override.
      const scope = contest.scopeDecision?.reasonCode === "conflicting_source_requirements"
        ? contest.scopeDecision : computed;
    if (isGuinyoonContestEligible(scope)) eligible.push({ ...contest, scopeDecision: scope });
    else excluded.set(scope.reasonCode, (excluded.get(scope.reasonCode) ?? 0) + 1);
  }
  return {
    contests: eligible,
    expiredCount,
    unknownDeadlineCount,
    tooCloseDeadlineCount,
    excludedByScope: [...excluded].map(([reasonCode, count]) => ({ reasonCode, count })).sort((a, b) => a.reasonCode.localeCompare(b.reasonCode)),
  };
}

/** Research may resolve uncertainty; only definitely excluded scope is omitted from the outbox. */
function isDefinitelyOutOfScopeForResearch(contest: Contest): boolean {
  const computed = classifyGuinyoonContest(contest);
  if (computed.reasonCode === "excluded_game" || computed.reasonCode === "excluded_music") return true;
  if (contest.scopeDecision?.reasonCode === "conflicting_source_requirements") return false;
  return computed.reasonCode === "nonsoftware_artifact_required";
}

export function contestPublicationHoldReason(contest: Contest, now = new Date()): string | null {
  if (!hasKnownContestDeadline(contest)) return "deadline_unverified";
  if (isContestDeadlinePassed(contest, now)) return "deadline_passed";
  if (isContestDeadlineTooClose(contest, now, CONTEST_MINIMUM_REMAINING_TIME_MS)) return "deadline_too_close";
  const scope = classifyGuinyoonContest(contest);
  return isGuinyoonContestEligible(scope) ? null : `scope:${scope.reasonCode}`;
}

export async function loadContestFeedListings(
  env: Record<string, string | undefined> = process.env,
  deps: { readText?: (path: string) => Promise<string>; fetch?: LedgerFetch; now?: () => Date;
    collect?: () => Promise<Contest[] | { contests: Contest[]; incompleteSources: string[] }>;
    onCollectedCandidates?: (contests: readonly Contest[]) => void; resolveResearchedCandidate?: ContestResearchResolver } = {},
): Promise<ContestFeedListings> {
  const source = resolveContestFeedSource(env);
  const now = (deps.now ?? (() => new Date()))();
  if (source.mode === "collector") {
    const result = await (deps.collect ?? listActiveItContestsWithHealth)();
    const collected = Array.isArray(result) ? result : result.contests;
    const incompleteSources = Array.isArray(result) ? [] : result.incompleteSources;
    const researchCandidates = collected.filter((contest) => !isDefinitelyOutOfScopeForResearch(contest));
    let observerSucceeded = true;
    // The feed requires known, non-imminent deadlines and fully resolved scope. Official research
    // resolves uncertainty. When a resolver is configured, never fall back to unresearched scrape data.
    try { (deps.onCollectedCandidates ?? (contestResearchFeedGate ? (items: readonly Contest[]) => contestResearchFeedGate!.observe(items) : undefined))?.(researchCandidates); }
    catch (error) { observerSucceeded = false; console.error("Contest official-research enqueue failed", safeErrorType(error)); }
    const extraCandidates = [...(contestResearchFeedGate?.listCandidates() ?? [])];
    const candidateByUrl = new Map<string, Contest>();
    for (const candidate of [...collected, ...extraCandidates]) candidateByUrl.set(canonicalNoticeUrl(candidate.url), candidate);
    const allCandidateValues = [...candidateByUrl.values()];
    const preExcludedCandidates = allCandidateValues.filter(isDefinitelyOutOfScopeForResearch);
    const allResearchCandidates = allCandidateValues.filter((contest) => !isDefinitelyOutOfScopeForResearch(contest));
    let publicationCandidates: Contest[] = [];
    let heldForResearchCount: number | undefined;
    const resolver = deps.resolveResearchedCandidate ?? contestResearchFeedGate?.resolve;
    if (resolver) {
      try {
        publicationCandidates = observerSucceeded ? allResearchCandidates.flatMap((contest) => {
          const resolved = resolver(contest);
          return resolved ? [resolved] : [];
        }) : [];
      } catch (error) {
        publicationCandidates = [];
        console.error("Contest official-research promotion failed", safeErrorType(error));
      }
      heldForResearchCount = Math.max(0, allResearchCandidates.length - publicationCandidates.length);
    } else {
      // Research is a publication prerequisite. Configuration loss must not restore raw scraping.
      heldForResearchCount = allResearchCandidates.length;
    }
    const contests = applyGuinyoonContestScope([...publicationCandidates, ...preExcludedCandidates], now);
    return { source: "collector", ...contests, ...(heldForResearchCount !== undefined ? { heldForResearchCount } : {}),
      keysOf: (contest) => [ledgerListingKey({ url: contest.url, sources: (contest.sources ?? []) as Contest["sources"] }), contestKey(contest)],
      incompleteSources, canReportNoNewPostings: false };
  }
  let view: ReturnType<typeof parseCandidateLedgerExport>;
  if (source.transport === "http") {
    const raw = await fetchCandidateLedgerView(source, deps.fetch);
    view = parseCandidateLedgerExport(raw);
    // The API computes the view per request, so generatedAt is always fresh: freshness comes from the newest
    // recorded run instead. No run at all, or an old one, fails loudly (the periodic collection chain stopped).
    const latestRunAt = (raw as { latestRunAt?: unknown }).latestRunAt;
    if (typeof latestRunAt !== "string" || Number.isNaN(Date.parse(latestRunAt))) {
      throw new Error("후보 원장에 수집 기록이 없습니다.");
    }
    view = { ...view, generatedAt: latestRunAt };
  } else {
    // Missing, unreadable, malformed or stale exports throw: the caller logs a failure, never "no new postings".
    const text = await (deps.readText ?? ((path: string) => readFile(path, "utf8")))(source.exportPath);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.replace(/^﻿/, ""));
    } catch {
      throw new Error(`후보 원장 내보내기 파일을 읽을 수 없습니다: ${source.exportPath}`);
    }
    view = parseCandidateLedgerExport(parsed);
  }
  const feed = ledgerFeedListings(view, now, source.maxAgeMs);
  const researchCandidates = feed.contests.filter((contest) => !isDefinitelyOutOfScopeForResearch(contest));
  let observerSucceeded = true;
  try { (deps.onCollectedCandidates ?? (contestResearchFeedGate ? (items: readonly Contest[]) => contestResearchFeedGate!.observe(items) : undefined))?.(researchCandidates); }
  catch (error) { observerSucceeded = false; console.error("Contest official-research enqueue failed", safeErrorType(error)); }
  const extras = [...(contestResearchFeedGate?.listCandidates() ?? [])];
  const byUrl = new Map<string, Contest>();
  for (const candidate of [...feed.contests, ...extras]) byUrl.set(canonicalNoticeUrl(candidate.url), candidate);
  const allCandidates = [...byUrl.values()];
  const preExcludedCandidates = allCandidates.filter(isDefinitelyOutOfScopeForResearch);
  const allResearchCandidates = allCandidates.filter((contest) => !isDefinitelyOutOfScopeForResearch(contest));
  const resolver = deps.resolveResearchedCandidate ?? contestResearchFeedGate?.resolve;
  let publicationCandidates: Contest[] = [];
  if (resolver && observerSucceeded) {
    try { publicationCandidates = allResearchCandidates.flatMap((contest) => { const resolved = resolver(contest); return resolved ? [resolved] : []; }); }
    catch (error) { console.error("Contest official-research promotion failed", safeErrorType(error)); }
  }
  const contests = applyGuinyoonContestScope([...publicationCandidates, ...preExcludedCandidates], now);
  return {
    source: "ledger",
    ...contests,
    heldForResearchCount: Math.max(0, allResearchCandidates.length - publicationCandidates.length),
    // Listing identity first; the legacy title key only prevents reposting what collector mode already posted.
    keysOf: (contest) => [ledgerListingKey({ url: contest.url, sources: (contest.sources ?? []) as Contest["sources"] }), contestKey(contest)],
    incompleteSources: feed.incompleteSources,
    canReportNoNewPostings: feed.canReportNoNewPostings && allResearchCandidates.length === 0,
  };
}

/** Log line for a sync: an incomplete run is reported as such, never as "no new postings". */
export function describeContestSyncOutcome(added: number, listings: Pick<ContestFeedListings, "source" | "incompleteSources" | "canReportNoNewPostings"> & Partial<Pick<ContestFeedListings, "excludedByScope" | "expiredCount" | "unknownDeadlineCount" | "tooCloseDeadlineCount" | "heldForResearchCount">>): string | null {
  const incomplete = listings.incompleteSources.length > 0
    ? `일부 출처를 확인하지 못했어요 (${listings.incompleteSources.join(", ")})`
    : null;
  const expired = "expiredCount" in listings && listings.expiredCount
    ? `마감된 공고 제외: ${listings.expiredCount}개` : null;
  const unknownDeadline = "unknownDeadlineCount" in listings && listings.unknownDeadlineCount
    ? `마감일 확인 필요로 보류: ${listings.unknownDeadlineCount}개` : null;
  const tooClose = "tooCloseDeadlineCount" in listings && listings.tooCloseDeadlineCount
    ? `마감까지 24시간 미만이라 제외: ${listings.tooCloseDeadlineCount}개` : null;
  const researchHeld = listings.heldForResearchCount ? `공식 조사 필수조건 미충족으로 보류: ${listings.heldForResearchCount}개` : null;
  if (added > 0) return `새 IT 공모전 게시 완료: ${added}개${[incomplete, expired, unknownDeadline, tooClose, researchHeld].filter(Boolean).length ? ` · ${[incomplete, expired, unknownDeadline, tooClose, researchHeld].filter(Boolean).join(" · ")}` : ""}`;
    const excludedByScope = listings.excludedByScope ?? [];
    const excluded = excludedByScope.length > 0
      ? `범위 제외 ${excludedByScope.map((item) => `${item.reasonCode}:${item.count}`).join(",")}` : "";
  if (incomplete || expired || unknownDeadline || tooClose || researchHeld) return [incomplete, expired, unknownDeadline, tooClose, researchHeld, excluded].filter(Boolean).join(" · ");
  if (listings.source === "ledger" && listings.canReportNoNewPostings) {
    return ["모든 출처 확인 완료 · 새 적합 공모전 없음", excluded].filter(Boolean).join(" · ");
  }
  if (excluded) return excluded;
  return null;
}
const DEADLINE_REMINDER_DAYS = 10;
const DAY_MS = 86_400_000;
const GUILD_MEMBER_CACHE_TTL_MS = 60_000;
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
let contestFeedSyncInProgress = false;
let contestFeedSyncRequestedAgain = false;

const guildHumanIdsCache = new Map<string, { expiresAt: number; userIds: string[] }>();
const guildHumanIdsFetches = new Map<string, Promise<string[]>>();

export type ContestAudienceFilter = "all" | "high-school" | "university";

export type ContestFeedState = {
  guildId: string;
  categoryId: string;
  channelId: string;
  postedKeys: string[];
  remindedKeys?: string[];
  audienceFilter?: ContestAudienceFilter;
  createdAt: string;
  lastSyncedAt?: string;
  lastSyncError?: string;
};

export function contestFeedSyncFailure(state: ContestFeedState, error: unknown): ContestFeedState {
  const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
  const discordFailures = new Map<number, string>([
    [10_003, "discord_unknown_channel"], [10_004, "discord_unknown_guild"],
    [50_001, "discord_missing_access"], [50_013, "discord_missing_permissions"],
  ]);
  const safeCode = typeof code === "number" && Number.isInteger(code) ? discordFailures.get(code) : undefined;
  return { ...state, lastSyncError: safeCode ?? safeErrorType(error) };
}

export function moveContestFeed(state: ContestFeedState, categoryId: string, channelId: string): ContestFeedState {
  return { ...state, categoryId, channelId, postedKeys: [], remindedKeys: [], lastSyncError: undefined };
}

export type ContestCardData = {
  title: string;
  url: string;
  sources?: string[];
  field?: string;
  target?: string;
  host?: string;
  sponsor?: string;
  period?: string;
  deadlineAt?: string;
  initialDeadlineDays?: number;
  deadlineDate?: string;
  deadlineLastRenderedDate?: string;
  totalPrize?: string;
  firstPrize?: string;
  topic?: string;
  participationConditions?: string;
  submissionDetails?: string;
  recommendationReason?: string;
  homepage?: string;
  applicationUrl?: string;
  attachments?: ContestAttachment[];
  status?: string;
  researchDigest?: string;
};

type DeadlineSnapshot = {
  initialDeadlineDays?: number;
  deadlineDate?: string;
};

type PeriodDateMatch = {
  raw: string;
  index: number;
  dateKey: string;
};

async function readStates(): Promise<ContestFeedState[]> {
  try {
    return JSON.parse(await readFile(DATA_FILE, "utf8")) as ContestFeedState[];
  } catch {
    return [];
  }
}

async function writeStates(states: ContestFeedState[]): Promise<void> {
  await mkdir(dirname(DATA_FILE), { recursive: true });
  await writeFile(DATA_FILE, JSON.stringify(states, null, 2), "utf8");
}

export async function findContestFeed(guildId: string): Promise<ContestFeedState | null> {
  const states = await readStates();
  return states.find((state) => state.guildId === guildId) ?? null;
}

async function saveContestFeed(state: ContestFeedState): Promise<void> {
  const states = await readStates();
  const index = states.findIndex((item) => item.guildId === state.guildId);
  if (index >= 0) states[index] = state;
  else states.push(state);
  await writeStates(states);
}

async function fetchContestChannel(guild: Guild, id: string | undefined) {
  if (!id) return null;
  try { return await guild.channels.fetch(id); }
  catch (error) {
    const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
    if (code === 10_003) return null;
    throw error;
  }
}

async function restoreContestFeedChannel(guild: Guild, state: ContestFeedState): Promise<TextChannel> {
  let category = await fetchContestChannel(guild, state.categoryId);
  if (!category || category.type !== ChannelType.GuildCategory) {
    category = await guild.channels.create({
      name: "🏆・공모전", type: ChannelType.GuildCategory,
      reason: "기존 IT 공모전 자동 수집 카테고리 복구",
    });
  }
  const channel = await guild.channels.create({
    name: "📢・공모전", type: ChannelType.GuildText, parent: category.id,
    reason: "삭제된 IT 공모전 자동 수집 채널 복구",
  });
  Object.assign(state, moveContestFeed(state, category.id, channel.id));
  await saveContestFeed(state);
  await channel.send({
    content: "기존 자동 수집 채널이 없어 이 채널을 복구했습니다. 공식 공고와 접수 양식을 확인하고, 실제 제출은 별도 승인 없이 실행하지 않습니다.",
    allowedMentions: { parse: [] },
  });
  return channel;
}

export function contestAudienceFilterLabel(filter: ContestAudienceFilter): string {
  if (filter === "high-school") return "고등학생";
  if (filter === "university") return "대학생";
  return "전체";
}

export async function setContestAudienceFilter(
  guildId: string,
  audienceFilter: ContestAudienceFilter,
): Promise<ContestFeedState> {
  const state = await findContestFeed(guildId);
  if (!state) throw new Error("먼저 /contest setup으로 공모전 공간을 만들어주세요.");

  const updated: ContestFeedState = {
    ...state,
    audienceFilter,
  };
  await saveContestFeed(updated);
  return updated;
}

function normalizeAudienceText(value?: string): string {
  return value?.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim() ?? "";
}

export function matchesContestAudience(
  contest: Pick<ContestCardData, "target">,
  filter: ContestAudienceFilter,
): boolean {
  if (filter === "all") return true;

  const target = normalizeAudienceText(contest.target);
  if (!target || target === "정보없음") return true;

  const universal = /일반인|누구나|누구든|제한\s*없|전\s*국민|모든\s*사람|모든\s*국민|전\s*연령|전체\s*대상/.test(target);
  if (universal) return true;

  const highSchool = /고등학생|고교생|중\s*[·,/및]*\s*고등학생|중고등학생|청소년|초중고/.test(target);
  const university = /대학생|대학원생|대학\s*\(?원\)?생|대학\s*재학생/.test(target);
  const elementaryOnly = /초등학생|초등생/.test(target) && !highSchool;
  const middleOnly = /중학생|중등학생/.test(target) && !highSchool;
  const adultOnly = /성인|직장인|만\s*(?:19|20)\s*세\s*이상/.test(target);
  const genericStudent = /학생/.test(target);

  if (filter === "high-school") {
    if (highSchool) return true;
    if (university || elementaryOnly || middleOnly || adultOnly) return false;
    if (genericStudent) return true;
    return true;
  }

  if (university) return true;
  if (highSchool || elementaryOnly || middleOnly) return false;
  if (genericStudent) return true;
  return true;
}

function normalizeTitle(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/제\s*\d+\s*회/g, "")
    .replace(/[\[\](){}<>「」『』【】'"“”‘’·•,:.!?~_\-–—/\\|]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function contestKey(contest: ContestCardData): string {
  return normalizeTitle(contest.title) || contest.url;
}

function seoulDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function dateKeyToUtc(dateKey: string): number | null {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || !month || !day) return null;
  return Date.UTC(year, month - 1, day);
}

function parsePeriodDateMatches(period?: string): PeriodDateMatch[] {
  if (!period) return [];

  const result: PeriodDateMatch[] = [];
  for (const match of period.matchAll(/(?:(20)?(\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2}))/g)) {
    if (match.index === undefined || !match[0]) continue;

    const year = Number(match[1] ? `${match[1]}${match[2]}` : `20${match[2]}`);
    const month = Number(match[3]);
    const day = Number(match[4]);
    if (!year || !month || !day) continue;

    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) continue;

    result.push({
      raw: match[0],
      index: match.index,
      dateKey: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    });
  }

  return result;
}

function dateKeyToDiscordUnix(dateKey: string, endOfDay: boolean): number | null {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || !month || !day) return null;

  const localHour = endOfDay ? 23 : 0;
  const localMinute = endOfDay ? 59 : 0;
  const utcMs = Date.UTC(year, month - 1, day, localHour, localMinute) - SEOUL_OFFSET_MS;
  return Math.floor(utcMs / 1000);
}

function discordDateTimestamp(dateKey: string, endOfDay: boolean): string | null {
  const unix = dateKeyToDiscordUnix(dateKey, endOfDay);
  if (unix === null) return null;
  return `<t:${unix}:F> (<t:${unix}:R>)`;
}

function addDaysToDateKey(dateKey: string, days: number): string | undefined {
  const base = dateKeyToUtc(dateKey);
  if (base === null) return undefined;
  return new Date(base + days * DAY_MS).toISOString().slice(0, 10);
}

function parseDeadlineDateFromPeriod(period?: string): string | undefined {
  return parsePeriodDateMatches(period).at(-1)?.dateKey;
}

function daysBetweenDateKeys(fromDateKey: string, toDateKey: string): number | null {
  const from = dateKeyToUtc(fromDateKey);
  const to = dateKeyToUtc(toDateKey);
  if (from === null || to === null) return null;
  return Math.ceil((to - from) / DAY_MS);
}

function createDeadlineSnapshot(period?: string, baseDate = new Date()): DeadlineSnapshot {
  if (!period) return {};

  const baseDateKey = seoulDateKey(baseDate);
  const explicitDeadline = parseDeadlineDateFromPeriod(period);
  if (explicitDeadline) {
    const initialDeadlineDays = daysBetweenDateKeys(baseDateKey, explicitDeadline);
    return {
      deadlineDate: explicitDeadline,
      initialDeadlineDays: initialDeadlineDays ?? undefined,
    };
  }

  if (/D-DAY/i.test(period)) {
    return { deadlineDate: baseDateKey, initialDeadlineDays: 0 };
  }

  const dDayText = period.match(/\bD-(\d+)\b/i)?.[1];
  if (dDayText) {
    const initialDeadlineDays = Number(dDayText);
    return {
      initialDeadlineDays,
      deadlineDate: addDaysToDateKey(baseDateKey, initialDeadlineDays),
    };
  }

  return {};
}

function getDeadlineDaysLeft(contest: ContestCardData, now = new Date()): number | null {
  if (contest.deadlineAt) {
    const exactDeadline = Date.parse(contest.deadlineAt);
    if (Number.isFinite(exactDeadline) && exactDeadline < now.getTime()) return -1;
  }
  if (contest.deadlineDate) {
    return daysBetweenDateKeys(seoulDateKey(now), contest.deadlineDate);
  }

  const snapshot = createDeadlineSnapshot(contest.period, now);
  if (snapshot.deadlineDate) {
    return daysBetweenDateKeys(seoulDateKey(now), snapshot.deadlineDate);
  }

  if (contest.period && /마감/i.test(contest.period) && !/마감임박/i.test(contest.period)) return -1;
  return null;
}

function stripDeadlineLabel(period?: string): string {
  if (!period) return "";

  return period
    .replace(/\s*\*{0,2}D-(?:\d+)\*{0,2}/gi, "")
    .replace(/\s*\*{0,2}D-DAY\*{0,2}/gi, "")
    .replace(/\s*\*{0,2}마감\*{0,2}\s*$/gi, "")
    .replace(/\s*홈페이지\s*[-–—]?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatContestPeriodDates(period?: string, fallbackDeadlineDate?: string): string | undefined {
  const base = stripDeadlineLabel(period);
  const matches = parsePeriodDateMatches(base);

  if (matches.length === 0) {
    if (!base && fallbackDeadlineDate) {
      const deadline = discordDateTimestamp(fallbackDeadlineDate, true);
      return deadline ? `마감일 ${deadline}` : fallbackDeadlineDate;
    }
    return base || undefined;
  }

  let formatted = base;
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const current = matches[index];
    if (!current) continue;

    const isDeadline = matches.length === 1 || index === matches.length - 1;
    const timestamp = discordDateTimestamp(current.dateKey, isDeadline);
    if (!timestamp) continue;

    formatted = `${formatted.slice(0, current.index)}${timestamp}${formatted.slice(current.index + current.raw.length)}`;
  }

  return formatted.replace(/\s+/g, " ").trim();
}

export function formatContestPeriod(contest: ContestCardData): string | undefined {
  const base = formatContestPeriodDates(contest.period, contest.deadlineDate) ?? "";
  const daysLeft = getDeadlineDaysLeft(contest);
  if (daysLeft === null) return base || undefined;

  const label = daysLeft < 0
    ? "**마감**"
    : daysLeft === 0
      ? "**D-DAY**"
      : `**D-${daysLeft}**`;

  return `${base}${base ? " " : ""}${label}`;
}

function shouldSendDeadlineReminder(contest: ContestCardData): boolean {
  const daysLeft = getDeadlineDaysLeft(contest);
  return daysLeft !== null && daysLeft >= 0 && daysLeft <= DEADLINE_REMINDER_DAYS;
}

export function majorityOf(total: number): number {
  return Math.floor(total / 2) + 1;
}

async function getGuildHumanIds(guild: Guild): Promise<string[]> {
  const now = Date.now();
  const cached = guildHumanIdsCache.get(guild.id);
  if (cached && cached.expiresAt > now) return cached.userIds;

  const inFlight = guildHumanIdsFetches.get(guild.id);
  if (inFlight) return inFlight;

  const request = guild.members.fetch()
    .then((members) => [...members.values()]
      .filter((member) => !member.user.bot)
      .map((member) => member.id))
    .then((userIds) => {
      guildHumanIdsCache.set(guild.id, {
        expiresAt: Date.now() + GUILD_MEMBER_CACHE_TTL_MS,
        userIds,
      });
      return userIds;
    })
    .finally(() => {
      guildHumanIdsFetches.delete(guild.id);
    });

  guildHumanIdsFetches.set(guild.id, request);
  return request;
}

export async function getEligibleHumans(channel: TextChannel): Promise<Map<string, GuildMember>> {
  const userIds = await getGuildHumanIds(channel.guild);
  const eligible = new Map<string, GuildMember>();

  for (const userId of userIds) {
    const member = channel.guild.members.cache.get(userId);
    if (!member) continue;
    if (channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel) !== true) continue;
    eligible.set(userId, member);
  }

  return eligible;
}

function safeValue(value?: string, fallback = "정보없음"): string {
  const text = value?.trim() || fallback;
  return text.slice(0, 1024);
}

function formatExactDeadline(value?: string): string {
  if (!value) return "정확한 시각 미확인";
  const timestampMs = Date.parse(value);
  if (!Number.isFinite(timestampMs)) return safeValue(value);
  const timestamp = Math.floor(timestampMs / 1000);
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(timestampMs);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(timestampMs);
  return `${date} ${time} KST · <t:${timestamp}:F> (<t:${timestamp}:R>)`;
}

function homepageValue(contest: ContestCardData): string {
  const source = safeValue(contest.sources?.join(" · "), "수집된 공고");
  if (!contest.homepage) return `[${source} · 공식 원문 확인 필요](${contest.url})`;
  return contest.researchDigest
    ? `[공고 원문 (AI 조사 결과 · 직접 확인 필요)](${contest.homepage})\n[수집처: ${source}](${contest.url})`
    : `[수집처: ${source}](${contest.url})\n[홈페이지 링크 · 공식 여부 확인 필요](${contest.homepage})`;
}

function attachmentValue(attachments?: ContestAttachment[]): string {
  if (!attachments || attachments.length === 0) return "파일없음";

  return attachments
    .slice(0, 5)
    .map((attachment) => attachment.url
      ? `[${attachment.name.slice(0, 80)}](${attachment.url})`
      : attachment.name.slice(0, 100))
    .join("\n")
    .slice(0, 1024);
}

export function contestInfoEmbed(contest: ContestCardData): EmbedBuilder {
  const sources = contest.sources?.length ? contest.sources.join(" · ") : "출처 확인 필요";
  const title = `🏆 ${contest.title}`.slice(0, 256);
  const description = "공식 공고 원문에서 자격과 제출 조건을 확인한 뒤 기획을 시작하세요. 지원을 마친 뒤 **지원 등록**을 누르면 공용 일정에 마감이 추가됩니다.";
  const fields = [
      { name: "공모 분야", value: safeValue(contest.field, "미확인"), inline: true },
      { name: "참가 자격", value: safeValue(contest.target), inline: true },
      { name: "주최기관", value: safeValue(contest.host), inline: false },
      { name: "접수 기간", value: safeValue(formatContestPeriod(contest)), inline: false },
      { name: "마감 날짜 및 정확한 시각", value: safeValue(formatExactDeadline(contest.deadlineAt)), inline: false },
      { name: "시상 및 상금", value: safeValue(contest.totalPrize), inline: true },
      ...(contest.firstPrize ? [{ name: "1등 상금", value: safeValue(contest.firstPrize), inline: true }] : []),
      ...(contest.topic ? [{ name: "공모 주제", value: safeValue(contest.topic), inline: false }] : []),
      ...(contest.participationConditions ? [{ name: "개인·팀 참가 조건", value: safeValue(contest.participationConditions), inline: false }] : []),
      { name: "공고 출처 / 원문 링크", value: homepageValue(contest), inline: false },
      ...(contest.applicationUrl ? [{ name: "접수 페이지 (조사 결과 · 직접 확인 필요)", value: `<${contest.applicationUrl}>`, inline: false }] : []),
      ...(contest.submissionDetails ? [{ name: "제출 방법 및 제출물", value: safeValue(contest.submissionDetails), inline: false }] : []),
      ...(contest.recommendationReason ? [{ name: "추천 이유", value: safeValue(contest.recommendationReason), inline: false }] : []),
      { name: "첨부파일", value: attachmentValue(contest.attachments), inline: false },
      { name: "출처", value: sources.slice(0, 1024), inline: false },
      ...(contest.sponsor ? [{ name: "후원/협찬", value: safeValue(contest.sponsor), inline: false }] : []),
      ...(contest.status?.trim() ? [{ name: "상태", value: safeValue(contest.status), inline: true }] : []),
    ];
  let remaining = 5_800 - title.length - description.length;
  const boundedFields = [] as typeof fields;
  for (const field of fields) {
    if (remaining <= field.name.length + 1) break;
    const value = field.value.slice(0, Math.min(1_024, remaining - field.name.length));
    boundedFields.push({ ...field, value });
    remaining -= field.name.length + value.length;
  }

  return new EmbedBuilder()
    .setTitle(title)
    .setURL(contest.homepage || contest.url)
    .setDescription(description)
    .addFields(boundedFields);
}

export function contestVoteEmbed(
  contest: ContestCardData,
  _voteCount: number,
  _majority: number,
  _finalized: boolean,
  planningStatus?: "in_progress" | "complete" | "failed",
): EmbedBuilder {
  const embed = contestInfoEmbed(contest)
    .setTitle(`${planningStatus === "complete" ? "📝 " : "🏆 "}${contest.title}`)
    .setDescription(planningStatus === "complete"
      ? "기획 초안이 준비 공간에 기록되었습니다. 아래에서 공모전 공식 자료와 초안을 확인하세요."
      : planningStatus === "in_progress"
        ? "공식 공고와 제출 양식을 확인하며 기획 초안을 작성하고 있습니다."
        : "공식 공고를 확인하고 기획 초안을 시작하려면 아래 버튼을 누르세요.");
  return embed;
}

export function contestVoteComponents(
  voteId: string,
  contestUrl: string,
  _finalized: boolean,
  planningStatus?: "in_progress" | "complete" | "failed",
  applicationRegistered = false,
  submissionClosed = false,
  noticeUrl?: string,
) {
  const safeLinkButton = (label: string, url: string): ButtonBuilder | undefined => {
    if (url.length > 512 || !url.startsWith("https://")) return undefined;
    return new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url);
  };
  const links = [safeLinkButton("관련 링크", contestUrl),
    ...(noticeUrl && noticeUrl !== contestUrl ? [safeLinkButton("공고 원문", noticeUrl)] : [])]
    .filter((button): button is ButtonBuilder => Boolean(button));
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`contest_plan:${voteId}`)
        .setLabel(planningStatus === "complete" ? "기획 완료" : planningStatus === "in_progress" ? "기획 중" : planningStatus === "failed" ? "기획 다시 시도" : "기획 시작")
        .setEmoji(planningStatus === "complete" ? "📝" : "🚀")
        .setStyle(planningStatus === "complete" ? ButtonStyle.Success : ButtonStyle.Primary)
        .setDisabled(submissionClosed || planningStatus === "complete" || planningStatus === "in_progress"),
      new ButtonBuilder()
        .setCustomId(`contest_apply:${voteId}`)
        .setLabel(applicationRegistered ? "지원 일정 등록됨" : "지원 등록")
        .setEmoji(applicationRegistered ? "📅" : "✅")
        .setStyle(applicationRegistered ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(submissionClosed || applicationRegistered),
      ...links,
    ),
  ];
}

export function hasLegacyContestVoteButton(rows: readonly unknown[]): boolean {
  return rows.some((row) => {
    if (typeof row !== "object" || row === null || !("components" in row) || !Array.isArray(row.components)) return false;
    return row.components.some((component: unknown) =>
      typeof component === "object" && component !== null && "customId" in component
      && typeof component.customId === "string" && component.customId.startsWith("contest_vote:"),
    );
  });
}

export function deadlineReminderEmbed(vote: ContestVote, majority: number): EmbedBuilder {
  const daysLeft = getDeadlineDaysLeft(vote);
  const label = daysLeft === null
    ? "마감 임박"
    : daysLeft < 0
      ? "마감"
      : daysLeft === 0
        ? "D-DAY"
        : `D-${daysLeft}`;

  return contestVoteEmbed(vote, vote.voterIds.length, majority, vote.finalized)
    .setTitle(`⏰ ${label} · ${vote.title}`)
    .setDescription(daysLeft !== null && daysLeft < 0
      ? "제출 기간이 마감된 공모전입니다."
      : `제출 마감이 **${label}**입니다. 공식 공고와 양식을 확인하고 기획을 시작하려면 아래 버튼을 누르세요.`);
}

export async function createContestFeed(guild: Guild): Promise<ContestFeedState> {
  const existing = await findContestFeed(guild.id);
  if (existing) return existing;

  const category = await guild.channels.create({
    name: "🏆 공모전",
    type: ChannelType.GuildCategory,
    reason: "IT 공모전 자동 수집 공간 생성",
  });

  try {
    const channel = await guild.channels.create({
      name: "📢・공모전",
      type: ChannelType.GuildText,
      parent: category.id,
      reason: "IT 공모전 자동 게시 채널 생성",
    });

    const state: ContestFeedState = {
      guildId: guild.id,
      categoryId: category.id,
      channelId: channel.id,
      postedKeys: [],
      remindedKeys: [],
      audienceFilter: "all",
      createdAt: new Date().toISOString(),
    };
    await saveContestFeed(state);

    await channel.send({
      embeds: [new EmbedBuilder()
        .setTitle("🏆 공모전 접수")
        .setDescription("창업자가 `hello.guinyoon@gmail.com`으로 보낸 공고를 접수하고 공식 주소 중복을 확인해 이 채널에 올립니다.\n\n공고 카드의 **기획 시작**을 누르면 공식 공고·접수 양식 확인부터 기획 초안 작성까지 시작합니다. 결과는 공모전별 준비 공간에 기록되며 실제 제출은 하지 않습니다. `/contest filter`로 참가대상 기준을 설정할 수 있습니다.")],
    });

    return state;
  } catch (error) {
    await category.delete("공모전 피드 생성 실패 롤백").catch(() => undefined);
    throw error;
  }
}

async function publishContest(channel: TextChannel, contest: Contest, eligibleVoterIds: string[]): Promise<ContestVote> {
  const voteId = createContestVoteId();
  const majority = majorityOf(eligibleVoterIds.length);
  const contestLink = contest.applicationUrl || contest.homepage || contest.url;
  const deadlineSnapshot = contest.deadlineDate
    ? { deadlineDate: contest.deadlineDate, initialDeadlineDays: daysBetweenDateKeys(seoulDateKey(), contest.deadlineDate) ?? undefined }
    : createDeadlineSnapshot(contest.period);
  const renderedDate = seoulDateKey();
  const contestWithDeadline: ContestCardData = {
    ...contest,
    ...deadlineSnapshot,
    deadlineLastRenderedDate: renderedDate,
  };

  const message = await channel.send({
    embeds: [contestVoteEmbed(contestWithDeadline, 0, majority, false)],
    components: contestVoteComponents(voteId, contestLink, false, undefined, false, false, contest.homepage),
    allowedMentions: { parse: [] },
  });

  return saveContestVote({
    id: voteId,
    guildId: channel.guild.id,
    channelId: channel.id,
    messageId: message.id,
    title: contest.title,
    url: contest.url,
    sources: contest.sources,
    field: contest.field,
    target: contest.target,
    host: contest.host,
    sponsor: contest.sponsor,
    period: contest.period,
    deadlineAt: contest.deadlineAt,
    initialDeadlineDays: deadlineSnapshot.initialDeadlineDays,
    deadlineDate: deadlineSnapshot.deadlineDate,
    deadlineLastRenderedDate: renderedDate,
    totalPrize: contest.totalPrize,
    firstPrize: contest.firstPrize,
    topic: contest.topic,
    participationConditions: contest.participationConditions,
    submissionDetails: contest.submissionDetails,
    recommendationReason: contest.recommendationReason,
    homepage: contest.homepage,
    applicationUrl: contest.applicationUrl,
    attachments: contest.attachments,
    status: contest.status,
    ...(contest.researchDigest ? { researchDigest: contest.researchDigest } : {}),
    eligibleVoterIds,
    majority,
    voterIds: [],
    finalized: false,
  });
}

function canonicalNoticeUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/iu.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch { return raw.trim(); }
}

/** Publishes a founder-submitted email notice through the existing contest channel and vote record. */
export async function publishManualContestIntake(
  client: Client,
  contest: Contest,
): Promise<{ published: number; duplicate: number; held?: boolean }> {
  const promoted = contestResearchFeedGate?.resolve(contest);
  if (!contest.researchDigest || !promoted || promoted.researchDigest !== contest.researchDigest) {
    return { published: 0, duplicate: 0, held: true };
  }
  const candidate = promoted;
  const holdReason = contestPublicationHoldReason(candidate);
  if (holdReason) throw new Error(`contest_publication_held:${holdReason}`);
  let published = 0;
  let duplicate = 0;
  for (const guild of client.guilds.cache.values()) {
    const state = await findContestFeed(guild.id);
    if (!state) continue;
    const channel = await guild.channels.fetch(state.channelId).catch(() => null);
    if (!(channel instanceof TextChannel)) continue;
    const existing = await listContestVotesForChannel(guild.id, channel.id);
    if (existing.some((vote) => canonicalNoticeUrl(vote.url) === canonicalNoticeUrl(candidate.url))) {
      duplicate += 1;
      continue;
    }
    const eligibleHumans = await getEligibleHumans(channel);
    await publishContest(channel, candidate, [...eligibleHumans.keys()]);
    const key = canonicalNoticeUrl(candidate.url);
    await saveContestFeed({ ...state, postedKeys: [...new Set([...state.postedKeys, key])] });
    published += 1;
  }
  if (published === 0 && duplicate === 0) throw new Error("contest_feed_not_configured");
  return { published, duplicate };
}

async function ensureDeadlineSnapshot(vote: ContestVote): Promise<ContestVote> {
  if (vote.deadlineDate || vote.initialDeadlineDays !== undefined) return vote;

  const snapshot = createDeadlineSnapshot(vote.period, new Date(vote.createdAt));
  if (!snapshot.deadlineDate && snapshot.initialDeadlineDays === undefined) return vote;

  const updated = await updateContestVote(vote.id, snapshot);
  return updated ?? vote;
}

async function findLegacyDeadlineReminderMessageId(channel: TextChannel, vote: ContestVote): Promise<string | undefined> {
  const messages = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  if (!messages) return undefined;

  const expectedTitle = normalizeTitle(vote.title);
  const reminder = messages.find((message) => {
    if (message.author.id !== channel.client.user?.id) return false;

    return message.embeds.some((embed) => {
      const title = embed.title ?? "";
      if (!title.startsWith("⏰")) return false;

      const contestTitle = title.replace(/^⏰\s*(?:D-DAY|D-\d+|마감|마감 임박)\s*·\s*/i, "");
      return normalizeTitle(contestTitle) === expectedTitle;
    });
  });

  return reminder?.id;
}

async function updateVoteFromResearch(channel: TextChannel, vote: ContestVote, contest: Contest): Promise<{ vote: ContestVote; changed: boolean }> {
  if (!contest.researchDigest || vote.researchDigest === contest.researchDigest) return { vote, changed: false };
  const fields: Partial<ContestVote> = {
    title: contest.title, sources: contest.sources, field: contest.field, target: contest.target, host: contest.host,
    sponsor: undefined, period: contest.period, deadlineAt: contest.deadlineAt, deadlineDate: contest.deadlineDate,
    totalPrize: contest.totalPrize, firstPrize: contest.firstPrize, topic: contest.topic,
    participationConditions: contest.participationConditions, submissionDetails: contest.submissionDetails,
    recommendationReason: contest.recommendationReason, homepage: contest.homepage, applicationUrl: contest.applicationUrl, attachments: contest.attachments,
    status: contest.status, researchDigest: contest.researchDigest,
  };
  const updated: ContestVote = { ...vote, ...fields };
  const message = await channel.messages.fetch(vote.messageId).catch(() => null);
  if (!message) return { vote, changed: false };
  const majority = updated.majority ?? majorityOf(updated.eligibleVoterIds?.length ?? 0);
  await message.edit({
    embeds: [contestVoteEmbed(updated, updated.voterIds.length, majority, updated.finalized, updated.planningStatus)],
    components: contestVoteComponents(updated.id, updated.applicationUrl || updated.homepage || updated.url, updated.finalized, updated.planningStatus, false, false, updated.homepage),
    allowedMentions: { parse: [] },
  });
  const persisted = await updateContestVote(vote.id, fields);
  return persisted ? { vote: persisted, changed: true } : { vote, changed: false };
}

async function refreshDeadlineCard(
  channel: TextChannel,
  vote: ContestVote,
  hasDeadlineReminder: boolean,
  forceRefresh = false,
): Promise<ContestVote> {
  let current = await ensureDeadlineSnapshot(vote);

  if (hasDeadlineReminder && !current.deadlineReminderMessageId) {
    const legacyReminderMessageId = await findLegacyDeadlineReminderMessageId(channel, current);
    if (legacyReminderMessageId) {
      const migrated = await updateContestVote(current.id, {
        deadlineReminderMessageId: legacyReminderMessageId,
      });
      current = migrated ?? current;
    }
  }

  const today = seoulDateKey();
  const refreshDeadline = forceRefresh || current.deadlineLastRenderedDate !== today;
  const message = await channel.messages.fetch(current.messageId).catch(() => null);
  const migrateButton = message ? hasLegacyContestVoteButton(message.components) : false;
  if ((!refreshDeadline || !current.deadlineDate) && !migrateButton) return current;

  const majority = current.majority ?? majorityOf(current.eligibleVoterIds?.length ?? 0);
  if (message) {
    await message.edit({
      embeds: [contestVoteEmbed(current, current.voterIds.length, majority, current.finalized, current.planningStatus)],
      components: contestVoteComponents(current.id, current.applicationUrl || current.homepage || current.url, current.finalized, current.planningStatus, false, false, current.homepage),
    });
  }

  if (current.deadlineReminderMessageId) {
    const reminderMessage = await channel.messages.fetch(current.deadlineReminderMessageId).catch(() => null);
    if (reminderMessage && (refreshDeadline || hasLegacyContestVoteButton(reminderMessage.components))) {
      await reminderMessage.edit({
        embeds: [deadlineReminderEmbed(current, majority)],
        components: contestVoteComponents(current.id, current.applicationUrl || current.homepage || current.url, current.finalized, current.planningStatus, false, false, current.homepage),
      });
    }
  }

  const updated = current.deadlineDate && refreshDeadline
    ? await updateContestVote(current.id, { deadlineLastRenderedDate: today })
    : null;
  current = updated ?? current;
  return current;
}

async function closeExpiredStoredVoteCard(channel: TextChannel, vote: ContestVote): Promise<void> {
  if (!isContestDeadlinePassed(vote)) return;
  const message = await channel.messages.fetch(vote.messageId).catch(() => null);
  if (!message) return;
  if (message.embeds[0]?.title?.startsWith("⏰ 마감 · ")) return;

  const majority = vote.majority ?? majorityOf(vote.eligibleVoterIds?.length ?? 0);
  await message.edit({
    embeds: [deadlineReminderEmbed(vote, majority)],
    components: contestVoteComponents(vote.id, vote.applicationUrl || vote.homepage || vote.url, vote.finalized, vote.planningStatus, false, true, vote.homepage),
  });
  await updateContestVote(vote.id, { deadlineLastRenderedDate: seoulDateKey() });
}

async function publishDeadlineReminder(
  channel: TextChannel,
  contest: Contest,
  eligibleVoterIds: string[],
  existingVote?: ContestVote,
): Promise<void> {
  const vote = existingVote ? await ensureDeadlineSnapshot(existingVote) : null;
  const fallbackMajority = majorityOf(eligibleVoterIds.length);

  if (!vote) {
    await publishContest(channel, contest, eligibleVoterIds);
    return;
  }

  const contestLink = vote.homepage || vote.url;
  const reminderMessage = await channel.send({
    embeds: [deadlineReminderEmbed(vote, vote.majority ?? fallbackMajority)],
    components: contestVoteComponents(vote.id, contestLink, vote.finalized, vote.planningStatus, false, false, vote.homepage),
  });

  await updateContestVote(vote.id, {
    deadlineReminderMessageId: reminderMessage.id,
    deadlineLastRenderedDate: seoulDateKey(),
  });
}

function groupVotesByContest(
  votes: ContestVote[],
  keysOf: ContestFeedListings["keysOf"] = (vote) => [contestKey(vote)],
): Map<string, ContestVote[]> {
  const grouped = new Map<string, ContestVote[]>();

  for (const vote of votes) {
    for (const key of new Set(keysOf(vote))) {
      const current = grouped.get(key) ?? [];
      current.push(vote);
      current.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      grouped.set(key, current);
    }
  }

  return grouped;
}

export async function repostContest(client: Client, guildId: string, query: string): Promise<Contest> {
  const state = await findContestFeed(guildId);
  if (!state) throw new Error("먼저 /contest setup으로 공모전 공간을 만들어주세요.");

  const guild = client.guilds.cache.get(guildId)
    ?? await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) throw new Error("Discord 서버를 찾을 수 없습니다.");

  const fetched = await guild.channels.fetch(state.channelId).catch(() => null);
  if (!(fetched instanceof TextChannel)) throw new Error("공모전 채널을 찾을 수 없습니다.");

  const { contests } = await loadContestFeedListings();
  const normalizedQuery = normalizeTitle(query);
  const exact = contests.find((contest) => normalizeTitle(contest.title) === normalizedQuery);
  const partial = contests.find((contest) => normalizeTitle(contest.title).includes(normalizedQuery));
  const contest = exact ?? partial;
  if (!contest) throw new Error(`"${query}"에 해당하는 진행 중 공모전을 찾지 못했습니다.`);

  const eligibleHumans = await getEligibleHumans(fetched);
  await publishContest(fetched, contest, [...eligibleHumans.keys()]);
  return contest;
}

export async function syncContestFeed(
  client: Client,
  state: ContestFeedState,
  listings?: ContestFeedListings,
): Promise<number> {
  return (await syncContestFeedDetailed(client, state, undefined, undefined, listings)).added;
}

async function syncContestFeedDetailed(
  client: Client,
  state: ContestFeedState,
  onCollectedCandidates?: (contests: readonly Contest[]) => void,
  resolveResearchedCandidate?: ContestResearchResolver,
  preloadedListings?: ContestFeedListings,
): Promise<{ added: number; listings: ContestFeedListings | null }> {
  const guild = client.guilds.cache.get(state.guildId)
    ?? await client.guilds.fetch(state.guildId).catch(() => null);
  if (!guild) return { added: 0, listings: null };

  const fetched = await fetchContestChannel(guild, state.channelId);
  const textChannel = fetched instanceof TextChannel ? fetched : await restoreContestFeedChannel(guild, state);

  const [listings, eligibleHumans, storedVotes] = await Promise.all([
    preloadedListings ?? loadContestFeedListings(process.env, { onCollectedCandidates, resolveResearchedCandidate }),
    getEligibleHumans(textChannel),
    listContestVotesForChannel(state.guildId, state.channelId),
  ]);
  const { contests, keysOf } = listings;
  const eligibleVoterIds = [...eligibleHumans.keys()];
  const posted = new Set(state.postedKeys);
  const reminded = new Set(state.remindedKeys ?? []);
  const votesByContest = groupVotesByContest(storedVotes, keysOf);
  const audienceFilter = state.audienceFilter ?? "all";
  let count = 0;

  for (const contest of contests) {
    const keys = keysOf(contest);
    const key = keys[0] ?? contestKey(contest);

    // The persisted vote store is the durable idempotency check. Feed state can lag after a
    // partial write/restart, so never post a candidate that already has a database record.
    const recordedKey = keys.find((candidate) => votesByContest.has(candidate));
    if (!keys.some((candidate) => posted.has(candidate)) && !recordedKey) {
      if (!matchesContestAudience(contest, audienceFilter)) continue;

      const vote = await publishContest(textChannel, contest, eligibleVoterIds);
      votesByContest.set(key, [vote]);
      posted.add(key);
      count += 1;

      state.postedKeys = [...posted];
      state.remindedKeys = [...reminded];
      state.lastSyncedAt = new Date().toISOString();
      await saveContestFeed(state);
      continue;
    }

    // Repair a stale feed-state snapshot from the persisted record before the next sync.
    for (const candidate of keys) posted.add(candidate);

    const voteKey = recordedKey ?? keys.find((candidate) => votesByContest.has(candidate)) ?? key;
    const contestVotes = votesByContest.get(voteKey) ?? [];
    const alreadyReminded = keys.some((candidate) => reminded.has(candidate));
    const refreshedVotes: ContestVote[] = [];
    for (const vote of contestVotes) {
      const researchUpdatedVote = await updateVoteFromResearch(textChannel, vote, contest);
      refreshedVotes.push(await refreshDeadlineCard(textChannel, researchUpdatedVote.vote, alreadyReminded, researchUpdatedVote.changed));
    }
    if (refreshedVotes.length > 0) votesByContest.set(voteKey, refreshedVotes);

    const latestVote = refreshedVotes[0] ?? contestVotes[0];
    const deadlineSource: ContestCardData = latestVote ?? contest;
    if (!alreadyReminded && shouldSendDeadlineReminder(deadlineSource)) {
      await publishDeadlineReminder(textChannel, contest, eligibleVoterIds, latestVote);
      reminded.add(key);
      state.remindedKeys = [...reminded];
      state.lastSyncedAt = new Date().toISOString();
      await saveContestFeed(state);
    }
  }

  // Cards stay in Discord after their source drops them at the deadline. Reconcile durable cards
  // separately so expired opportunities are no longer presented as open or actionable.
  for (const vote of storedVotes) await closeExpiredStoredVoteCard(textChannel, vote);

  state.postedKeys = [...posted];
  state.remindedKeys = [...reminded];
  state.audienceFilter = audienceFilter;
  state.lastSyncedAt = new Date().toISOString();
  await saveContestFeed(state);
  return { added: count, listings };
}

export async function syncAllContestFeeds(client: Client, onCollectedCandidates?: (contests: readonly Contest[]) => void,
  resolveResearchedCandidate?: ContestResearchResolver): Promise<void> {
  if (contestFeedSyncInProgress) { contestFeedSyncRequestedAgain = true; return; }
  contestFeedSyncInProgress = true;
  try {
    do {
      contestFeedSyncRequestedAgain = false;
      const states = await readStates();
      for (const state of states) {
        try {
          const { added, listings } = await syncContestFeedDetailed(client, state, onCollectedCandidates, resolveResearchedCandidate);
          if (!listings) throw new Error("contest_channel_unavailable");
          state.lastSyncError = undefined;
          await saveContestFeed(state);
          const message = listings ? describeContestSyncOutcome(added, listings) : null;
          if (message && listings && listings.incompleteSources.length > 0) console.warn(message);
          else if (message) console.log(message);
        } catch (error) {
          Object.assign(state, contestFeedSyncFailure(state, error));
          await saveContestFeed(state).catch(() => undefined);
          console.error("Contest feed polling failed", safeErrorType(error));
        }
      }
    } while (contestFeedSyncRequestedAgain);
  } finally {
    contestFeedSyncInProgress = false;
    contestFeedSyncRequestedAgain = false;
  }
}

export function startContestFeedPolling(client: Client, enabled = isContestAutoCollectorEnabled(),
  onCollectedCandidates?: (contests: readonly Contest[]) => void, resolveResearchedCandidate?: ContestResearchResolver): void {
  if (!enabled) {
    console.log("Automatic contest portal collection disabled · founder-submitted intake only");
    return;
  }
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await syncAllContestFeeds(client, onCollectedCandidates, resolveResearchedCandidate); }
    catch (error) { console.error("공모전 자동 수집 상태 조회 실패", error instanceof Error ? error.message : "unknown"); }
    finally { running = false; }
  };
  void run();
  setInterval(() => void run(), CONTEST_POLL_INTERVAL_MS);
  console.log("IT 공모전 자동 수집 시작: 1시간 간격");
}
