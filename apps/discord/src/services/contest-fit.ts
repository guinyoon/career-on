export type GuinyoonContestScope =
  | { kind: "planning_only"; reasonCode: "idea_plan_without_artifact" }
  | { kind: "software_deliverable"; reasonCode: "software_artifact_required" }
  | { kind: "excluded"; reasonCode: "excluded_game" | "excluded_music" | "nonsoftware_artifact_required" }
  | { kind: "needs_review"; reasonCode: "submission_requirements_unknown" | "conflicting_source_requirements" };

export type GuinyoonContestScopeInput = {
  title?: string;
  field?: string;
  submissionDetails?: string;
};

const GAME_SCOPE = /(?:게임|game\s*(?:jam|development|hackathon))/iu;
const MUSIC_SCOPE = /(?:음악|작곡|작사|음원|노래|가요|연주|밴드|music\s*(?:composition|production|contest)?|songwriting)/iu;
const SOFTWARE_SCOPE = /(?:소프트웨어|프로그래밍|코딩|개발|코드|앱|웹|모바일|정보통신|데이터|알고리즘|클라우드|오픈소스|사이버보안|컴퓨터|로봇|핀테크|블록체인|인공지능|(?:^|[^a-z0-9])(?:ai|ict|it|sw|iot)(?=$|[^a-z0-9]))/iu;
const ARTIFACT_REQUIRED = /(?:시제품\s*(?:제작|제출)?|프로토타입\s*(?:제작|제출|구현)?|실물\s*제출|제작물\s*제출|소스\s*코드\s*제출|코드\s*제출|앱\s*(?:개발|구현|제작|제출)|프로그램\s*(?:개발|구현|제작|제출)|서비스\s*(?:개발|구현|제작|시연|제출)|시스템\s*(?:개발|구현|제작|시연|제출)|영상\s*(?:제작|출품|제출)|포스터\s*(?:제작|출품|제출)|제품\s*(?:개발|제작|출품|제출)|(?:작품|결과물)\s*(?:제작|출품|제출|시연)|해커톤|코딩\s*(?:대회|챌린지))/iu;
const IDEA_PLAN = /(?:아이디어|기획|제안|정책\s*제안|개선\s*방안|사업\s*계획|서비스\s*모델|운영\s*방안|계획서|기획서|제안서)/iu;

function normalizedText(input: GuinyoonContestScopeInput): string {
  const all = [input.title, input.field, input.submissionDetails].filter(Boolean).join(" ").normalize("NFKC");
  return all;
}

/** Conservative scope gate: unclear requirements stay in research instead of being guessed into the feed. */
export function classifyGuinyoonContest(input: GuinyoonContestScopeInput): GuinyoonContestScope {
  const all = normalizedText(input);
  if (GAME_SCOPE.test(all)) return { kind: "excluded", reasonCode: "excluded_game" };
  if (MUSIC_SCOPE.test(all)) return { kind: "excluded", reasonCode: "excluded_music" };

  const submissionDetails = input.submissionDetails?.normalize("NFKC").trim();
  if (!submissionDetails) return { kind: "needs_review", reasonCode: "submission_requirements_unknown" };

  const artifactRequired = ARTIFACT_REQUIRED.test(all);
  const softwareRelated = SOFTWARE_SCOPE.test(all);
  if (artifactRequired) {
    return softwareRelated
      ? { kind: "software_deliverable", reasonCode: "software_artifact_required" }
      : { kind: "excluded", reasonCode: "nonsoftware_artifact_required" };
  }
  if (IDEA_PLAN.test(submissionDetails)) return { kind: "planning_only", reasonCode: "idea_plan_without_artifact" };
  return { kind: "needs_review", reasonCode: "submission_requirements_unknown" };
}

export function isGuinyoonContestEligible(scope: GuinyoonContestScope): boolean {
  return scope.kind === "planning_only" || scope.kind === "software_deliverable";
}
