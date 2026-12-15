import {
  buildOpportunityCandidateBatch,
  CANDIDATE_PRODUCER_PREFIX,
  COLLECTOR_SOURCE_SLUGS,
  type CandidateSourceHealth,
  type OpportunityResearchLead,
} from "./opportunity-candidates.js";
import { safeErrorType } from "./safe-error.js";
import { classifyGuinyoonContest, type GuinyoonContestScope } from "./contest-fit.js";

const REQUEST_TIMEOUT_MS = 15_000;
const DETAIL_CONCURRENCY = 6;

export type ContestSource = "위비티" | "씽굿" | "콘테스트코리아" | "올콘" | "링커리어" | "대티즌" | "스펙토리";
export type ContestOrigin = ContestSource | "이메일";

export function formatContestDetailFailureSummary(
  source: ContestSource,
  failuresByType: ReadonlyMap<string, number>,
): string {
  const entries = [...failuresByType]
    .filter(([type, count]) => /^[A-Za-z][A-Za-z0-9_-]{0,79}$/u.test(type) && Number.isSafeInteger(count) && count > 0)
    .sort(([left], [right]) => left.localeCompare(right));
  const count = entries.reduce((total, [, value]) => total + value, 0);
  return `Contest detail lookup failed · source=${source} · count=${count} · types=${entries.map(([type, value]) => `${type}:${value}`).join(",")}`;
}

/** Include only stable transport codes; never serialize an error message, URL, headers, or response body. */
function safeContestFetchErrorType(error: unknown): string {
  if (error instanceof Error) {
    const status = error.message.match(/^HTTP ([1-5]\d{2})$/u)?.[1];
    if (status) return `HTTP_${status}`;
    if (error.name === "TimeoutError" || error.name === "AbortError") return error.name;
    if (/^contest_[a-z0-9_]{1,64}$/u.test(error.message)) return error.message;
  }
  return safeErrorType(error);
}

function shouldOpenContestDetailCircuit(errorType: string): boolean {
  return errorType === "TypeError" || errorType === "TimeoutError" || errorType === "AbortError" || /^HTTP_(?:403|429|5\d{2})$/u.test(errorType);
}

export type ContestAttachment = {
  name: string;
  url?: string;
};

export type Contest = {
  title: string;
  url: string;
  sources: ContestOrigin[];
  field: string;
  target?: string;
  host?: string;
  sponsor?: string;
  period?: string;
  deadlineDate?: string;
  deadlineAt?: string;
  totalPrize?: string;
  firstPrize?: string;
  topic?: string;
  participationConditions?: string;
  submissionDetails?: string;
  recommendationReason?: string;
  homepage?: string;
  applicationUrl?: string;
  attachments: ContestAttachment[];
  status?: string;
  researchDigest?: string;
  opportunityTopic?: "software" | "needs_review";
  detailStatus?: "available" | "unavailable";
  scopeDecision?: GuinyoonContestScope;
};

type Candidate = {
  title: string;
  url: string;
  source: ContestSource;
  trustItCategory?: boolean;
};

type SourceDefinition = {
  source: ContestSource;
  baseUrl: string;
  maxPages: number;
  buildListUrl: (page: number) => string;
  detailUrlPattern: RegExp;
  trustItCategory?: boolean;
};

const SOURCES: SourceDefinition[] = [
  {
    source: "위비티",
    baseUrl: "https://www.wevity.com",
    maxPages: 50,
    // Collect across categories; the common scope gate below decides fit so non-IT idea contests survive.
    buildListUrl: (page) => `https://www.wevity.com/?c=find&gub=1&mode=ing&gp=${page}`,
    detailUrlPattern: /[?&]ix=\d+/i,
    trustItCategory: true,
  },
  {
    source: "씽굿",
    baseUrl: "https://www.thinkcontest.com",
    maxPages: 30,
    buildListUrl: (page) => `https://www.thinkcontest.com/thinkgood/user/contest/index.do?pageIndex=${page}`,
    detailUrlPattern: /\/thinkgood\/user\/contest\/view\.do\?/i,
  },
  {
    source: "콘테스트코리아",
    baseUrl: "https://www.contestkorea.com",
    maxPages: 30,
    // Omitting category code requests the platform-wide contest list; scope is filtered after detail extraction.
    buildListUrl: (page) => `https://www.contestkorea.com/sub/list.php?int_gbn=1&page=${page}`,
    detailUrlPattern: /\/sub\/view\.php\?.*str_no=/i,
  },
  {
    source: "올콘",
    baseUrl: "https://www.all-con.co.kr",
    maxPages: 50,
    buildListUrl: (page) => `https://www.all-con.co.kr/list/contest/1/${page}?device=pc&sc=2`,
    detailUrlPattern: /\/view\/contest\/\d+/i,
  },
  {
    source: "링커리어",
    baseUrl: "https://linkareer.com",
    maxPages: 50,
    buildListUrl: (page) => `https://linkareer.com/list/contest?page=${page}`,
    detailUrlPattern: /\/activity\/\d+(?:[/?#]|$)/i,
  },
  {
    source: "대티즌",
    baseUrl: "https://www.detizen.com",
    maxPages: 1,
    buildListUrl: () => "https://www.detizen.com/",
    detailUrlPattern: /\/contests\/[^/?#]+(?:[/?#]|$)/i,
  },
  {
    source: "스펙토리",
    baseUrl: "https://www.spectory.net",
    maxPages: 50,
    // Platform-wide collection; game/music and non-software deliverables are excluded by the shared classifier.
    buildListUrl: (page) => `https://www.spectory.net/contest/lists?filter=all&prefix=info-category&page=${page}&searchDate=all`,
    detailUrlPattern: /\/contest\/(?:share|detail)\?.*(?:uid|pid)=\d+/i,
    trustItCategory: true,
  },
];

const KOREAN_IT_KEYWORDS = [
  "인공지능",
  "데이터",
  "빅데이터",
  "소프트웨어",
  "웹",
  "앱",
  "모바일",
  "개발",
  "코딩",
  "프로그래밍",
  "해커톤",
  "디지털",
  "클라우드",
  "오픈소스",
  "보안",
  "정보통신",
  "알고리즘",
  "반도체",
  "로봇",
  "핀테크",
  "블록체인",
  "컴퓨터",
  "전산",
  "공학",
  "기술",
];

const ASCII_IT_PATTERN = /(?:^|[^a-z0-9])(?:it|ict|ai|sw|iot|api)(?=$|[^a-z0-9])/i;

function decodeHtml(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
  };

  return value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name: string) => named[name.toLowerCase()] ?? match);
}

function stripTags(value: string): string {
  return decodeHtml(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function htmlToLines(html: string): string[] {
  const text = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<(?:br|\/p|\/li|\/tr|\/td|\/th|\/dd|\/dt|\/div|\/section|\/h\d)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");

  return decodeHtml(text)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function normalizeUrl(href: string, baseUrl: string): string | null {
  try {
    const url = new URL(decodeHtml(href), baseUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeTitle(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/제\s*\d+\s*회/g, "")
    .replace(/\b20\d{2}\b/g, "")
    .replace(/[\[\](){}<>「」『』【】'"“”‘’·•,:.!?~_\-–—/\\|]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function isItCategory(value: string): boolean {
  const normalized = value.normalize("NFKC").toLowerCase();
  return KOREAN_IT_KEYWORDS.some((keyword) => normalized.includes(keyword))
    || ASCII_IT_PATTERN.test(normalized);
}

function extractCandidates(html: string, source: SourceDefinition, discovery: boolean): Candidate[] {
  const candidates: Candidate[] = [];
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(anchorPattern)) {
    const href = match[1];
    const body = match[2];
    if (!href || !body) continue;

    const url = normalizeUrl(href, source.baseUrl);
    if (!url || !source.detailUrlPattern.test(url)) continue;
    if (discovery && new URL(url).origin !== new URL(source.baseUrl).origin) continue;

    const title = stripTags(body);
    if (!title || title.length < 2) continue;

    candidates.push({
      title,
      url,
      source: source.source,
      trustItCategory: source.trustItCategory,
    });
  }

  return candidates;
}

async function fetchHtml(url: string, discovery: boolean): Promise<string> {
  const initial = new URL(url);
  const headers = {
    Accept: "text/html,application/xhtml+xml",
    "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.7",
    "User-Agent": "Mozilla/5.0 (compatible; IseolBot/1.0; +Discord contest aggregator)",
  };
  const visited = new Set<string>();
  let current = url;
  for (let redirects = 0; ; redirects += 1) {
    if (visited.has(current)) throw new Error("contest_redirect_loop");
    visited.add(current);
    const response = await fetch(current, {
      headers,
      redirect: discovery ? "manual" : "follow",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (discovery && response.status >= 300 && response.status < 400) {
      if (redirects >= 5) throw new Error("contest_redirect_limit");
      const location = response.headers.get("location");
      if (!location) throw new Error("contest_redirect_missing_location");
      const target = new URL(location, current);
      // Keep untrusted aggregator links on the exact source origin while still following
      // canonical same-site redirects needed by real listing/detail pages.
      if (target.protocol !== "https:" || target.origin !== initial.origin || target.username || target.password) {
        throw new Error("contest_redirect_outside_source");
      }
      current = target.href;
      continue;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  }
}

async function collectSourceCandidates(source: SourceDefinition, discovery: boolean) {
  const all = new Map<string, Candidate>();
  // P1-E: list pages actually fetched (HTTP 2xx), reported per source as `pagesFetched`.
  let pagesFetched = 0;

  for (let page = 1; page <= source.maxPages; page += 1) {
    let html: string;
    try {
      html = await fetchHtml(source.buildListUrl(page), discovery);
    } catch (error) {
      if (page === 1) throw error;
      console.warn(`Contest list pagination incomplete · source=${source.source} · page=${page} · error=${safeContestFetchErrorType(error)}`);
      return { candidates: [...all.values()], listComplete: false, pagesFetched };
    }
    pagesFetched += 1;

    const candidates = extractCandidates(html, source, discovery);
    if (candidates.length === 0) return { candidates: [...all.values()], listComplete: true, pagesFetched };

    const before = all.size;
    for (const candidate of candidates) all.set(candidate.url, candidate);
    if (all.size === before) return { candidates: [...all.values()], listComplete: true, pagesFetched };
  }

  return { candidates: [...all.values()], listComplete: false, pagesFetched };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findValue(lines: string[], labels: string[]): string | undefined {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) continue;

    for (const label of labels) {
      if (line.toLowerCase() === label.toLowerCase()) {
        return lines[index + 1]?.trim() || undefined;
      }

      const pattern = new RegExp(`^${escapeRegex(label)}\\s*[.:：|·-]*\\s*(.+)$`, "i");
      const value = line.match(pattern)?.[1]?.trim();
      if (value) return value;
    }
  }

  return undefined;
}

function findValueNear(lines: string[], labels: string[], take = 3): string | undefined {
  const normalized = labels.map((label) => label.toLowerCase());
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]?.toLowerCase();
    if (!line || !normalized.some((label) => line === label || line.startsWith(label))) continue;
    const values = lines.slice(index + 1, index + 1 + take).filter(Boolean);
    if (values.length > 0) return values.join(" ");
  }
  return undefined;
}

function extractField(lines: string[]): string | undefined {
  const labels = ["공모분야", "응모분야", "모집분야", "분야", "카테고리", "분류"];
  const stopLabels = /^(?:추가혜택|활동혜택|접수기간|공모기간|응모기간|모집기간|참여대상|응모대상|참가대상|참가자격|지원자격|공모자격|시상규모|총\s*상금|홈페이지|주최|주관|후원|협찬|공유하기|첨부파일|상태|진행상태)$/i;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) continue;

    for (const label of labels) {
      const inlinePattern = new RegExp(`^${escapeRegex(label)}\\s*[.:：|·-]+\\s*(.+)$`, "i");
      const inline = line.match(inlinePattern)?.[1]?.trim();
      if (inline) return inline;

      if (line.toLowerCase() !== label.toLowerCase()) continue;

      const values: string[] = [];
      for (let offset = 1; offset <= 4; offset += 1) {
        const value = lines[index + offset]?.trim();
        if (!value || stopLabels.test(value)) break;
        values.push(value);
      }

      if (values.length > 0) return values.join(" · ");
    }
  }

  return undefined;
}

function findLabeledLink(html: string, labels: string[], baseUrl: string): string | undefined {
  let baseOrigin: string;
  try { baseOrigin = new URL(baseUrl).origin; }
  catch { return undefined; }
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
  for (const label of labels) {
    const index = html.indexOf(label);
    if (index < 0) continue;
    const segment = html.slice(index, index + 3000);
    for (const match of segment.matchAll(anchorPattern)) {
      const href = match[1];
      if (!href) continue;
      const url = normalizeUrl(href, baseUrl);
      if (!url) continue;
      try {
        if (new URL(url).origin === baseOrigin) continue;
      } catch { continue; }
      return url;
    }
  }
  return undefined;
}

function extractAttachments(html: string, baseUrl: string): ContestAttachment[] {
  const attachments = new Map<string, ContestAttachment>();
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(anchorPattern)) {
    const href = match[1];
    const body = match[2];
    if (!href || !body) continue;

    const name = stripTags(body);
    const decodedHref = decodeHtml(href);
    const looksLikeFile = /\.(?:pdf|hwp|hwpx|docx?|xlsx?|pptx?|zip|jpg|jpeg|png)(?:$|[?#])/i.test(decodedHref)
      || /첨부|다운로드|파일/i.test(name);
    if (!looksLikeFile) continue;

    const url = normalizeUrl(decodedHref, baseUrl) ?? undefined;
    attachments.set(`${name}|${url ?? ""}`, {
      name: name || "첨부파일",
      url,
    });
    if (attachments.size >= 5) break;
  }

  return [...attachments.values()];
}

function extractPrize(text: string, type: "total" | "first"): string | undefined {
  if (type === "total") {
    return text.match(/(?:총\s*상금|시상규모)\s*[:：]?\s*([^/|\n]{1,60})/i)?.[1]?.trim();
  }

  return text.match(/(?:1등\s*상금|1등시상금|1등|1위|대상|최우수상)\s*[:：-]?\s*([^|\n]{1,60})/i)?.[1]?.trim();
}

function formatPeriodWithDday(period?: string): string | undefined {
  if (!period) return undefined;
  if (/\bD-\d+\b|D-DAY/i.test(period)) return period;

  const matches = [...period.matchAll(/(?:(20)?(\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2}))/g)];
  const last = matches.at(-1);
  if (!last) return period;

  const year = Number(last[1] ? `${last[1]}${last[2]}` : `20${last[2]}`);
  const month = Number(last[3]);
  const day = Number(last[4]);
  if (!year || !month || !day) return period;

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const todayParts = formatter.format(new Date()).split("-").map(Number);
  const today = Date.UTC(todayParts[0] ?? year, (todayParts[1] ?? 1) - 1, todayParts[2] ?? 1);
  const end = Date.UTC(year, month - 1, day);
  const diff = Math.ceil((end - today) / 86_400_000);

  if (diff < 0) return `${period} **마감**`;
  if (diff === 0) return `${period} **D-DAY**`;
  return `${period} **D-${diff}**`;
}

function isOpenContest(period?: string, status?: string): boolean {
  if (status && /마감|종료|D\+\d+/i.test(status) && !/마감임박/i.test(status)) return false;
  if (!period) return true;
  return !formatPeriodWithDday(period)?.includes("**마감**");
}

function extractPeriod(lines: string[]): string | undefined {
  const direct = findValue(lines, ["접수기간", "공모기간", "응모기간", "모집기간"]);
  const near = findValueNear(lines, ["접수기간", "공모기간", "응모기간", "모집기간"], 4);
  const candidate = near && /시작일|마감일/.test(near) ? near : direct;
  return candidate?.replace(/\s+/g, " ").trim();
}

function parseDetail(candidate: Candidate, html: string, discovery: boolean): Contest | null {
  const lines = htmlToLines(html);
  const text = lines.join("\n");

  const h1 = stripTags(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  const pageTitle = stripTags(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const title = (h1 || pageTitle || candidate.title)
    .replace(/\s*[|｜].*$/, "")
    .replace(/\s*-\s*(?:링커리어|대티즌|스펙토리).*$/i, "")
    .trim();

  const field = extractField(lines);
  const software = field ? isItCategory(field) : Boolean(candidate.trustItCategory);
  if (!discovery && !software) return null;

  const hostCombined = findValue(lines, ["주최 . 주관", "주최·주관", "주최/주관", "주최기관"]);
  const organizers = [
    findValue(lines, ["주최", "주최기관"]),
    findValue(lines, ["주관", "주관기관"]),
  ].filter((value, index, values): value is string => Boolean(value) && values.indexOf(value) === index);
  const host = hostCombined ?? (organizers.length > 0 ? organizers.join(" / ") : undefined);

  const target = findValue(lines, ["응모대상", "참가대상", "참가자격", "지원자격", "참여대상", "공모자격"]);
  const sponsor = findValue(lines, ["후원/협찬", "후원·협찬", "주관/후원", "후원", "협찬"]);
  const periodRaw = extractPeriod(lines);
  const period = formatPeriodWithDday(periodRaw);
  const status = findValue(lines, ["진행상황", "진행사항", "진행상태", "상태"]);
  const submissionDetails = findValue(lines, ["제출내용", "제출물", "제출서류", "제출작", "결과물", "제출방법", "작품제출"])
    ?? findValueNear(lines, ["제출내용", "제출물", "제출서류", "제출작", "결과물", "제출방법", "작품제출"], 5);

  if (!isOpenContest(periodRaw, status)) return null;

  const totalPrize = findValue(lines, ["총 상금", "총상금", "시상규모"])
    ?? extractPrize(text, "total");
  const firstPrize = findValue(lines, ["1등 상금", "시상금(1등)", "1위 상금", "1등시상금"])
    ?? extractPrize(text, "first");
  const homepage = findLabeledLink(html, ["홈페이지", "주최사 홈페이지", "공식 홈페이지", "접수처", "홈페이지 지원"], candidate.url);
  const attachments = extractAttachments(html, candidate.url);

  return {
    title,
    url: candidate.url,
    sources: [candidate.source],
    field: field ?? (software ? "웹/모바일/IT" : ""),
    target,
    host,
    sponsor,
    period,
    totalPrize,
    firstPrize,
    homepage,
    ...(field ? { scopeDecision: classifyGuinyoonContest({ title, field, submissionDetails }) } : {}),
    ...(submissionDetails ? { submissionDetails } : {}),
    attachments,
    status,
    ...(discovery ? { opportunityTopic: software ? "software" : "needs_review", detailStatus: "available" } : {}),
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined) continue;
      results[index] = await mapper(item);
    }
  });

  await Promise.all(workers);
  return results;
}

async function loadSource(source: SourceDefinition, discovery: boolean) {
  const { candidates, listComplete, pagesFetched } = await collectSourceCandidates(source, discovery);
  const unique = [...new Map(candidates.map((candidate) => [candidate.url, candidate])).values()];
  const detailFailureTypes = new Map<string, number>();
  const detailCircuit = { open: false, reason: "" };
  let detailSkipped = 0;

  const details = await mapWithConcurrency(unique, DETAIL_CONCURRENCY, async (candidate) => {
    if (detailCircuit.open) {
      detailSkipped += 1;
      return { title: candidate.title, url: candidate.url, sources: [candidate.source], field: "",
        attachments: [], detailStatus: "unavailable" } satisfies Contest;
    }
    try {
      return parseDetail(candidate, await fetchHtml(candidate.url, discovery), discovery);
    } catch (error) {
      const type = safeContestFetchErrorType(error);
      detailFailureTypes.set(type, (detailFailureTypes.get(type) ?? 0) + 1);
      if (shouldOpenContestDetailCircuit(type)) {
        detailCircuit.open = true;
        detailCircuit.reason = type;
      }
      if (!discovery) return null;
      return { title: candidate.title, url: candidate.url, sources: [candidate.source], field: "",
        attachments: [], detailStatus: "unavailable" } satisfies Contest;
    }
  });

  const detailFailures = [...detailFailureTypes.values()].reduce((total, value) => total + value, 0);
  if (detailFailures > 0) console.warn(formatContestDetailFailureSummary(source.source, detailFailureTypes));
  if (detailSkipped > 0) console.warn(`Contest detail circuit open · source=${source.source} · skipped=${detailSkipped} · reason=${detailCircuit.reason}`);

  return {
    listings: details.filter((contest): contest is Contest => contest !== null), listComplete, detailFailures,
    pagesFetched, listingsFound: unique.length,
  };
}

function richerValue(current?: string, incoming?: string): string | undefined {
  if (!current) return incoming;
  if (!incoming) return current;
  return incoming.length > current.length ? incoming : current;
}

function mergeEvidenceText(current?: string, incoming?: string): string | undefined {
  const values = [current, incoming].filter((value): value is string => Boolean(value?.trim()));
  const unique = [...new Map(values.map((value) => [value.normalize("NFKC").replace(/\s+/g, " ").trim(), value.trim()])).values()];
  return unique.length > 0 ? unique.join("\n") : undefined;
}

export function mergeContest(current: Contest, incoming: Contest): Contest {
  const attachmentMap = new Map<string, ContestAttachment>();
  for (const attachment of [...current.attachments, ...incoming.attachments]) {
    attachmentMap.set(`${attachment.name}|${attachment.url ?? ""}`, attachment);
  }

  const merged = {
    ...current,
    title: richerValue(current.title, incoming.title) ?? current.title,
    sources: [...new Set([...current.sources, ...incoming.sources])],
    // Preserve conflicting source evidence: a shorter explicit game/music requirement
    // must not be erased by a longer software description from another aggregator.
    field: mergeEvidenceText(current.field, incoming.field) ?? current.field,
    target: richerValue(current.target, incoming.target),
    host: richerValue(current.host, incoming.host),
    sponsor: richerValue(current.sponsor, incoming.sponsor),
    period: richerValue(current.period, incoming.period),
    totalPrize: richerValue(current.totalPrize, incoming.totalPrize),
    firstPrize: richerValue(current.firstPrize, incoming.firstPrize),
    submissionDetails: mergeEvidenceText(current.submissionDetails, incoming.submissionDetails),
    homepage: current.homepage ?? incoming.homepage,
    attachments: [...attachmentMap.values()].slice(0, 5),
    status: richerValue(current.status, incoming.status),
  };
  const currentScope = classifyGuinyoonContest(current);
  const incomingScope = classifyGuinyoonContest(incoming);
  const sourceScopes = [currentScope, incomingScope];
  const hasSoftwareEvidence = sourceScopes.some((scope) => scope.kind === "software_deliverable");
  const hasNonSoftwareArtifactEvidence = sourceScopes.some((scope) => scope.kind === "excluded" && scope.reasonCode === "nonsoftware_artifact_required");
  const mergedScope = classifyGuinyoonContest(merged);
  const scopeDecision = mergedScope.reasonCode === "excluded_game" || mergedScope.reasonCode === "excluded_music"
    ? mergedScope
    : hasSoftwareEvidence && hasNonSoftwareArtifactEvidence
      ? { kind: "needs_review" as const, reasonCode: "conflicting_source_requirements" as const }
      : mergedScope;
  return { ...merged, scopeDecision };
}

/** P1-E: per-source run metrics (REQ-OPP-005), keyed by the same producer id as the v1 candidate batches. */
export type CollectorSourceStats = {
  source: ContestSource;
  producer: string;
  sourceHealth: CandidateSourceHealth;
  pagesFetched: number;
  listingsFound: number;
  detailFailures: number;
};

function sourceStat(
  source: ContestSource, sourceHealth: CandidateSourceHealth, pagesFetched: number, listingsFound: number, detailFailures: number,
): CollectorSourceStats {
  return { source, producer: CANDIDATE_PRODUCER_PREFIX + COLLECTOR_SOURCE_SLUGS[source], sourceHealth, pagesFetched, listingsFound, detailFailures };
}

async function collectActiveItContestListings(discovery: boolean) {
  const settled = await Promise.allSettled(SOURCES.map((source) => loadSource(source, discovery)));
  const listings: Contest[] = [];
  const failedSources: ContestSource[] = [];
  const partialSources: { source: ContestSource; listComplete: boolean; detailFailures: number }[] = [];
  const sourceStats: CollectorSourceStats[] = [];

  settled.forEach((result, index) => {
    const source = SOURCES[index];
    if (result.status === "rejected") {
      console.warn(`공모전 출처 조회 실패 (${source?.source ?? "알 수 없음"})`, result.reason);
      if (source) {
        failedSources.push(source.source);
        sourceStats.push(sourceStat(source.source, "failed", 0, 0, 0));
      }
      return;
    }
    const { listings: sourceListings, listComplete, detailFailures, pagesFetched, listingsFound } = result.value;
    const partial = !listComplete || detailFailures > 0;
    if (source && partial) partialSources.push({ source: source.source, listComplete, detailFailures });
    if (source) sourceStats.push(sourceStat(source.source, partial ? "partial" : "complete", pagesFetched, listingsFound, detailFailures));
    listings.push(...sourceListings);
  });
  return { listings, failedSources, partialSources, sourceStats };
}

export async function collectOpportunityCandidateBatch(researchLeads: readonly OpportunityResearchLead[] = []) {
  const { listings, failedSources, partialSources, sourceStats } = await collectActiveItContestListings(true);
  return { ...buildOpportunityCandidateBatch(listings, new Date(), researchLeads), failedSources, partialSources, sourceStats };
}

export async function listActiveItContests(): Promise<Contest[]> {
  return (await listActiveItContestsWithHealth()).contests;
}

/** Active listings plus collector completeness for user-facing sync reports. */
export async function listActiveItContestsWithHealth(): Promise<{ contests: Contest[]; incompleteSources: string[] }> {
  // The source pages can contain non-IT idea competitions too; retain them for the common scope gate.
  const { listings, failedSources, partialSources } = await collectActiveItContestListings(true);
  const merged = new Map<string, Contest>();
  for (const contest of listings) {
    const key = normalizeTitle(contest.title);
    if (!key) continue;
    const current = merged.get(key);
    merged.set(key, current ? mergeContest(current, contest) : contest);
  }
  const contests = [...merged.values()].map((contest) => ({
    ...contest,
    scopeDecision: contest.scopeDecision ?? classifyGuinyoonContest(contest),
  })).sort((a, b) => a.title.localeCompare(b.title, "ko"));
  const incompleteSources = [...new Set([
    ...failedSources,
    ...partialSources.map(({ source }) => source),
  ])];
  return { contests, incompleteSources };
}
