import { z } from "zod";
import { resolveContestFeedSource, type LedgerFetch } from "./contest-feed.js";

const stagePattern = /^([A-Za-z0-9_-]{1,32}):([1-9][0-9]{0,5})(?::([A-Za-z0-9_-]{1,32}(?:,[A-Za-z0-9_-]{1,32}){0,7}))?$/u;
const pathId = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/u;
const preview = z.object({
  embeds: z.array(z.object({
    title: z.string().min(1).max(256),
    description: z.string().min(1).max(512),
    fields: z.array(z.object({
      name: z.string().min(1).max(32),
      value: z.string().min(1).max(128),
    })).min(1).max(24),
  })).length(1),
});

type PreparationInput = {
  opportunityId: string;
  revision: number;
  deadlineId: string;
  stages: string;
  bufferMinutes: number;
};

function parseStages(raw: string) {
  const lines = raw.trim().split(/[\n;]+/u);
  if (lines.length > 24) throw new Error("준비 단계는 최대 24개까지 입력할 수 있어요.");
  return lines.map((line) => {
    const match = stagePattern.exec(line.trim());
    if (!match || Number(match[2]) > 525600) {
      throw new Error("단계 형식은 research:45;draft:90:research처럼 입력해 주세요.");
    }
    return { id: match[1], durationMinutes: Number(match[2]), predecessors: match[3]?.split(",") ?? [] };
  });
}

export async function fetchPreparationPreview(
  input: PreparationInput,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: LedgerFetch = fetch,
) {
  if (!pathId.test(input.opportunityId) || !pathId.test(input.deadlineId) ||
    !Number.isSafeInteger(input.revision) || input.revision < 1 ||
    !Number.isSafeInteger(input.bufferMinutes) || input.bufferMinutes < 0) {
    throw new Error("공고 ID, 리비전, 마감 ID와 여유 시간을 확인해 주세요.");
  }
  const tasks = parseStages(input.stages);
  let source: ReturnType<typeof resolveContestFeedSource>;
  try {
    source = resolveContestFeedSource({ ...env, CONTEST_FEED_SOURCE: "ledger" });
  } catch {
    throw new Error("준비 일정에는 올바른 127.0.0.1 원장 API 설정이 필요해요.");
  }
  if (source.mode !== "ledger" || source.transport !== "http") {
    throw new Error("준비 일정은 공고 원장 HTTP 연결이 필요해요.");
  }
  const query = new URLSearchParams({
    revision: String(input.revision), deadlineId: input.deadlineId,
    tasks: JSON.stringify(tasks), bufferMinutes: String(input.bufferMinutes), format: "discord",
  });
  let response: Awaited<ReturnType<LedgerFetch>>;
  try {
    response = await fetchImpl(source.baseUrl + "/v1/opportunities/" + input.opportunityId + "/preparation-plan?" + query, {
      method: "GET",
      headers: { Authorization: "Bearer " + source.token, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
  } catch {
    throw new Error("준비 일정 API에 연결할 수 없어요.");
  }

  if (response.status === 404) throw new Error("공고를 찾을 수 없어요.");
  if (response.status === 409) throw new Error("공고가 수정됐어요. 최신 리비전과 마감 ID로 다시 시도해 주세요.");
  if (response.status === 400 || response.status === 422) {
    throw new Error("확정 마감과 단계 ID, 예상 시간, 선행 단계를 확인해 주세요.");
  }
  if (response.status !== 200) throw new Error("준비 일정을 불러올 수 없어요.");

  try {
    const raw = await response.text();
    if (raw.length > 16_384) throw new Error();
    const result = preview.parse(JSON.parse(raw));
    return { embeds: result.embeds, allowedMentions: { parse: [] as [] } };
  } catch {
    throw new Error("준비 일정 응답 형식을 확인할 수 없어요.");
  }
}
