export type ContestPlanningStatus = "in_progress" | "complete" | "failed";

export interface ContestPlanningContest {
  id: string;
  title: string;
  url: string;
  homepage?: string;
  field?: string;
  target?: string;
  host?: string;
  sponsor?: string;
  period?: string;
  status?: string;
  totalPrize?: string;
  firstPrize?: string;
  attachments?: Array<{ name?: string; url?: string; [key: string]: unknown }>;
  planningStatus?: ContestPlanningStatus;
  planningStartedAt?: string;
}

export interface ContestPlanningDependencies {
  actorId: string;
  now?: Date;
  save: (updates: Record<string, unknown>) => Promise<void>;
  ensureRoom: () => Promise<{ categoryId: string; ideaChannelId: string }>;
  generate: (prompt: string) => Promise<{ modelName: string; text: string }>;
  publish: (room: { categoryId: string; ideaChannelId: string }, text: string) => Promise<string>;
}

export type ContestPlanningResult =
  | { status: "in_progress" }
  | { status: "complete"; messageId?: string };

export function buildContestPlanningRequest(contest: ContestPlanningContest): string {
  const facts = {
    title: contest.title,
    official_notice_url: contest.url,
    official_application_url: contest.homepage,
    field: contest.field,
    eligibility: contest.target,
    host: contest.host,
    sponsor: contest.sponsor,
    period_and_deadline: contest.period,
    collection_status: contest.status,
    total_prize: contest.totalPrize,
    first_prize: contest.firstPrize,
    attachments: contest.attachments,
  };
  return [
    "이 공모전을 처음 기획한다. 동봉된 기획-v4.1 절차를 적용하고 공식 공고, 연결된 접수 페이지, 첨부 요강과 양식을 먼저 확인해 G0부터 진행해.",
    "모르는 조건은 미확인으로 표시하고 공식 근거로 확인되지 않은 자격·마감·평가·제출 형식은 추정하지 마. 공고의 실제 제출 양식과 평가 기준에 맞춘 초안을 만들되, 근거 링크와 가정·위험·다음 행동을 구분해.",
    "산출물은 초안이다. 외부 연락·계정 생성·제출·게시·비용 지출은 하지 마. 공식 자료 접근이 안 되거나 필수 조건에 모순이 있으면 PASS를 주장하지 말고 HOLD와 필요한 확인을 적어.",
    "수집 단계에서 확인한 후보 정보:",
    JSON.stringify(facts, null, 2),
  ].join("\n\n");
}

export async function executeContestPlanning(
  contest: ContestPlanningContest,
  dependencies: ContestPlanningDependencies,
): Promise<ContestPlanningResult> {
  const now = dependencies.now ?? new Date();
  if (contest.planningStatus === "in_progress") {
    const startedAt = contest.planningStartedAt ? Date.parse(contest.planningStartedAt) : Number.NaN;
    if (!Number.isFinite(startedAt) || now.getTime() - startedAt < 15 * 60_000) return { status: "in_progress" };
  }
  if (contest.planningStatus === "complete") return { status: "complete" };

  await dependencies.save({ planningStatus: "in_progress", planningStartedAt: now.toISOString(), planningStartedBy: dependencies.actorId });
  try {
    const room = await dependencies.ensureRoom();
    await dependencies.save({ prepCategoryId: room.categoryId, prepIdeaChannelId: room.ideaChannelId });
    const result = await dependencies.generate(buildContestPlanningRequest(contest));
    const messageId = await dependencies.publish(room, `**공모전 기획 초안 · ${result.modelName}**\n\n${result.text}`);
    await dependencies.save({ planningStatus: "complete", planningMessageId: messageId });
    return { status: "complete", messageId };
  } catch (error) {
    await dependencies.save({ planningStatus: "failed" });
    throw error;
  }
}
