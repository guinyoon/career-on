import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "discord.js";
import { parseCandidateLedgerExport } from "./opportunity-candidates.js";

const MAX_SNAPSHOT_AGE_MS = 3 * 60 * 60 * 1000;

// This order resolves overlapping titles, giving a named placement priority over a generic internship.
const CATEGORY_RULES = [
  ["field_practice", /현장\s*실습|\bfield (?:placement|practicum)s?\b/u],
  ["internship", /인턴(?:십|사원|직|채용|모집)?(?![\p{L}\p{N}])(?!\s*(?:경험|경력|수료|출신|우대))|\bintern(?:ship)?s?\b/u],
  ["extracurricular", /대외\s*활동|서포터즈|(?:대학생|학생)\s*(?:기자단|봉사단|홍보\s*대사)|\bextracurricular activit(?:y|ies)\b/u],
] as const;

export type JobOpportunityCategory = typeof CATEGORY_RULES[number][0];

export function classifyJobOpportunity(title: string): JobOpportunityCategory | null {
  const normalized = title.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ");
  return CATEGORY_RULES.find(([, pattern]) => pattern.test(normalized))?.[0] ?? null;
}

export function projectJobFeed(input: unknown, now = new Date()) {
  const { generatedAt, sources, candidates, incompleteSources, allSourcesComplete } = parseCandidateLedgerExport(input);
  const latestObserved = sources.reduce((latest, source) => Math.max(latest, Date.parse(source.latestObservedAt)), -Infinity);
  const snapshotTime = Date.parse(generatedAt);
  if (sources.length > 0 && !Number.isFinite(latestObserved)) throw new Error("후보 원장 내보내기 형식 오류: latestObservedAt");
  const oldest = sources.length > 0 ? Math.min(snapshotTime, latestObserved) : snapshotTime;
  if (now.getTime() - oldest > MAX_SNAPSHOT_AGE_MS) throw new Error("후보 원장 내보내기가 오래되었습니다.");

  const incomplete = new Set(incompleteSources);
  const listings = candidates.flatMap(({ producer, listingId, title, sourceUrl, lastSeenAt, seenInLatestRun }) => {
    if (!seenInLatestRun && !incomplete.has(producer)) return [];
    const category = classifyJobOpportunity(title);
    if (!category) return [];
    return [{ producer, listingId, title, sourceUrl, lastSeenAt, seenInLatestRun, category }];
  });
  return { generatedAt, allSourcesComplete: allSourcesComplete && incomplete.size === 0, incompleteSources, listings };
}

async function exportJobFeed(args: string[]): Promise<void> {
  const [path] = args;
  if (args.length !== 1 || !path) throw new Error("Usage: npm run --silent job:feed -- <candidate-ledger-export.json>");
  let input: unknown;
  try {
    const raw = await readFile(path, "utf8");
    input = JSON.parse(raw.replace(/^\uFEFF/u, ""));
  } catch {
    throw new Error("후보 원장 내보내기 파일을 읽을 수 없습니다.");
  }
  process.stdout.write(JSON.stringify(projectJobFeed(input), null, 2) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void exportJobFeed(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write((error instanceof Error ? error.message : "Job feed export failed") + "\n");
    process.exitCode = 1;
  });
}

export function startJobFeedPolling(_client: Client): void {
  // 취업 공고 수집 기능은 공식 API 연동 전까지 비활성화합니다.
}
