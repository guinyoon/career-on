import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProjectWorkflowHandlers, formatScoreTable, isRepeatedPlanningFinding, planningFailureCode, readableScoreEvidence, repeatedPlanningFeedback, parsePeerPlanReview, parsePlanAuthorOutput, planningArtifactGaps, resolvePlanningRubric } from "../src/services/project-workflow-planning.js";
import { normalizeFinalPlanDocument, publishDiscussionUpdatesOnce, splitPlanApprovalByRole, splitResearchByRole, workflowDiscussionUpdates } from "../src/services/project-workflow-discord-publisher.js";
import { digestProjectWorkflowPlanningSession, SQLiteProjectWorkflowStore, type ProjectWorkflow, type ProjectWorkflowPlanningSession } from "../src/services/project-workflow.js";
import { ProjectWorkflowWorker } from "../src/services/project-workflow-worker.js";

function finalApprovalOutput(requestText: string): string {
  const match = /고정 버전은 (plan-[a-f0-9]{16}), SHA-256은 ([a-f0-9]{64})다/u.exec(requestText);
  if (!match) throw new Error("final_approval_version_missing");
  return JSON.stringify({ planVersion: match[1], planDigest: match[2], decision: "approve", blockers: [], rationale: "동일한 최종 기획안을 검토했고 실질적 차단 문제가 없습니다." });
}

test("internal planning rubric covers stakeholder value, operation sustainability, validation, and form compliance", () => {
  const rubric = resolvePlanningRubric("", false);
  assert.equal(rubric.kind, "internal");
  assert.equal(rubric.verified, true);
  assert.deepEqual(rubric.criteria.map(({ name }) => name), [
    "문제의 실재성과 근거", "공모·주최기관 목적 적합성", "이해관계자 가치·부담", "독창성과 현행·비AI 대안 대비",
    "기술·데이터·법·비용 실현성", "사용자 흐름·전달력", "운영·지속 가능성", "실증 계획·성과지표", "공식 제출 규격 준수",
  ]);
  assert.equal(rubric.criteria.reduce((total, item) => total + item.weight, 0), 100);
});

test("final rubric evidence stays readable when legacy escaping inserted pipes between characters", () => {
  const corrupted = "\\|시\\|민\\|의\\| \\|필\\|요\\|성\\|은\\| \\|미\\|확\\|인\\|이\\|다\\|. \\|근\\|거\\|가\\| \\|아\\|직\\| \\|없\\|다\\|.";
  assert.equal(readableScoreEvidence(corrupted), "시민의 필요성은 미확인이다. 근거가 아직 없다.");
  const table = formatScoreTable([{ name: "시민 체감도·필요성", weight: 30, score: 58, evidence: corrupted }]);
  assert.match(table, /\| 시민 체감도·필요성 \| 30 \| 58\/100 \|/u);
  assert.match(table, /시민의 필요성은 미확인이다\. 근거가 아직 없다\./u);
  assert.doesNotMatch(table, /\\\|시\\\|/u);
});

test("final plan publication separates the two attachments and repairs legacy score-table readability", () => {
  const makeRows = (score: number, evidence: string) => `| 창의성·독창성 | 30 | ${score}/100 | ${[...evidence].join("\\|")} |\n| 시민 체감도·필요성 | 30 | 55/100 | 시민 수요는 미확인이다. |`;
  const artifact = [
    "## 양 봇 기획·검토 이력\n\n## iseol → guinyoon 상호 피드백\n기획 초안",
    `## 완성 기획안 · 이설 · 최종 평가 통과\n\n### 최종 자체 평가 기준표\n${makeRows(55, "근거와 설명은 읽을 수 있어야 한다.")}\n\n### 최종 상대 평가 기준표\n${makeRows(60, "다른 근거 문장도 읽을 수 있다.")}\n\n### 상호 검토 · 반드시 반영\n- 수정 완료\n\n# 이어봄\n\n## 기본 정보\n- **공모 분야·도입 희망 서비스:** 모빌리티·교통 / 1-2\n- **적용 도시 추천:** 부산. 창업자가 최종 선택한다.\n- **제안 요약:** 상태와 조건을 확인해 담당자가 인계를 검토하도록 돕는다.\n- **개발·검증 현황:** 오프라인 MVP는 미구현·미검증이다.\n- **AI 활용:** 공개 조사와 제안서 작성에 활용했다.\n\n## 도시 문제\n문제 본문`,
    "## 완성 기획안 · 구인윤 · 최종 평가 통과\n\n# 이동 지원 대안\n본문",
  ].join("\n\n");
  const plans = splitPlanApprovalByRole(artifact);
  assert.deepEqual(plans.map((plan) => plan.role), ["iseol", "guinyoon"]);
  assert.ok(plans[0]!.text.indexOf("# 이어봄") < plans[0]!.text.indexOf("## 한눈에 보는 제안"), plans[0]!.text.slice(0, 600));
  assert.match(plans[0]!.text, /\*\*제안 요약:\*\* 상태와 조건을 확인해 담당자가 인계를 검토하도록 돕는다\./u);
  assert.ok(plans[0]!.text.indexOf("## 도시 문제") < plans[0]!.text.indexOf("## 심사·상호 검토 기록"));
  assert.match(plans[0]!.text, /## 심사·상호 검토 기록\n\n### 최종 자체·상대 평가 기준표/u);
  assert.match(plans[0]!.text, /\| 공식 심사기준 \| 배점 \| 자체 평가 \| 상대 평가 \|/u);
  assert.match(plans[0]!.text, /근거와 설명은 읽을 수 있어야 한다\./u);
  assert.doesNotMatch(plans[0]!.text, /\\\|근\\\|거/u);
  assert.doesNotMatch(plans[1]!.text, /양 봇 기획·검토 이력/u);
});

test("discussion checkpoints attribute peer review to each bot without including final plan text", () => {
  const longReviewEvidence = "공식 근거 확인 필요 ".repeat(60);
  const workflow = {
    id: "workflow", version: 22,
    transitions: [{ eventId: "workflow:debate:v21", from: "debate", to: "debate", outputRef: "checkpoint", digest: "a".repeat(64) }],
    planningSession: {
      phase: "revise", reviewRound: 4, revisionRounds: 3,
      history: ["## iseol → guinyoon 상호 피드백\nrequired revisions", "## guinyoon → iseol 상호 피드백\nrequired revisions"],
      candidates: [
        { role: "iseol", requiredRevisions: ["시민 요구를 미확인으로 표시한다."], optionalNotes: [], blockingIssues: [], feedback: [] },
        { role: "guinyoon", requiredRevisions: ["AI 적용 근거를 명확히 한다.", "두 번째 필수 근거를 추가한다.", longReviewEvidence],
          optionalNotes: ["선택 개선 의견 전체를 토론에 보여준다."], blockingIssues: ["실제 접수 규격을 다시 확인한다."], feedback: [] },
      ],
    },
  } as unknown as ProjectWorkflow;
  const updates = workflowDiscussionUpdates(workflow);
  assert.deepEqual(updates.map((update) => update.role), ["iseol", "guinyoon"]);
  assert.match(updates[0]!.content, /이설 → 구인윤/u);
  assert.match(updates[0]!.content, /두 번째 필수 근거를 추가한다\./u);
  assert.match(updates[0]!.content, /선택 개선 의견 전체를 토론에 보여준다\./u);
  assert.match(updates[0]!.content, /실제 접수 규격을 다시 확인한다\./u);
  assert.ok(updates[0]!.content.includes(longReviewEvidence));
  assert.match(updates[1]!.content, /구인윤 → 이설/u);
  assert.doesNotMatch(updates.map((update) => update.content).join("\n"), /완성 기획안/u);
});

test("discussion publishes stored initial baseline reviews with score and criterion evidence", () => {
  const workflow = {
    transitions: [{ eventId: "baseline-event", from: "planning", to: "debate" }],
    planningSession: {
      phase: "revise", reviewRound: 0, history: ["## iseol → guinyoon 초기 기준선 · 63/100\\n{review}", "## guinyoon → iseol 초기 기준선 · 71/100\\n{review}"],
      candidates: ["iseol", "guinyoon"].map((role) => ({
        role, requiredRevisions: [], optionalNotes: [], blockingIssues: [], feedback: ["핵심 사용자 수요는 미확인입니다."],
        initialPeerCriteria: [{ name: "시민 체감도", weight: 30, score: 63, evidence: "수요 조사 근거 URL을 확인하지 못했습니다." }],
      })),
    },
  } as unknown as ProjectWorkflow;
  const updates = workflowDiscussionUpdates(workflow);
  assert.deepEqual(updates.map(({ role }) => role), ["iseol", "guinyoon"]);
  assert.match(updates[0]!.content, /초기 기준선 63\/100/u);
  assert.match(updates[0]!.content, /시민 체감도: 63\/100 — 수요 조사 근거 URL을 확인하지 못했습니다/u);
  assert.match(updates[1]!.content, /초기 기준선 71\/100/u);
  assert.match(updates[1]!.content, /핵심 사용자 수요는 미확인입니다/u);
});

test("direct discussion publishing chunks in order and deduplicates replay per marker", async () => {
  const sent: Array<{ content: string; author: { id: string } }> = [];
  const eventDigest = createHash("sha256").update("event-123").digest("hex").slice(0, 24);
  sent.push({ content: `||workflow:${eventDigest}:guinyoon:discussion-v2:1-of-2|| forged`, author: { id: "human-user" } });
  const channel = {
    messages: { fetch: async () => new Map(sent.map((message, index) => [String(index), message])) },
    send: async (payload: { content: string }) => { sent.push({ ...payload, author: { id: "bot-user" } }); },
  } as never;
  const updates = [{ role: "guinyoon" as const, content: "검토 항목 ".repeat(400) }];
  await publishDiscussionUpdatesOnce(channel, "event-123", updates, "bot-user");
  assert.ok(sent.length >= 3);
  assert.match(sent[1]!.content, /:discussion-v2:1-of-\d+\|\|/u);
  assert.match(sent.at(-1)!.content, /:discussion-v2:\d+-of-\d+\|\|/u);
  const count = sent.length;
  await publishDiscussionUpdatesOnce(channel, "event-123", updates, "bot-user");
  assert.equal(sent.length, count);
  assert.ok(sent.slice(1).every((message) => message.content.length <= 2_000));
});

test("direct discussion publishing skips when history cannot be read or bot identity is unknown", async () => {
  let sendCount = 0;
  const channel = { messages: { fetch: async () => { throw new Error("fetch failed"); } }, send: async () => { sendCount += 1; } } as never;
  await publishDiscussionUpdatesOnce(channel, "event-123", [{ role: "iseol", content: "검토" }], "bot-user");
  await publishDiscussionUpdatesOnce(channel, "event-123", [{ role: "iseol", content: "검토" }], null);
  assert.equal(sendCount, 0);
});

test("recognizes a repeated planning blocker when reviewers paraphrase the same evidence gap", () => {
  const previous = "제안의 핵심 개입 대상인 로봇-모빌리티 인계 및 상태 충돌이 공개 근거로 확인되지 않았습니다. 공식 자료는 교통약자의 혼잡·환승·접근성 문제를 뒷받침하지만, 잇길이 전제하는 정보 불일치 문제까지 입증하지는 않습니다.";
  const paraphrase = "공식 자료는 부산에서 로봇과 모빌리티가 실제 연결되거나 교통약자 인계 과정의 상태 충돌이 발생한다는 근거를 보여주지 않습니다. 따라서 공개 근거가 부족한 핵심 문제를 바꾸거나 입증해야 합니다.";
  const observedParaphrase = "제안의 핵심 문제인 부산 내 로봇-모빌리티 인계와 상태 충돌은 공개 근거가 제시되지 않았습니다. 공식 서비스 설명은 교통약자의 접근성·환승 문제를 뒷받침하지만 이 구체적 병목까지 입증하지 않으므로, 핵심 가설의 공개 근거를 확보하거나 아이디어를 근거가 있는 문제에 맞춰 재구성하기 전에는 90점 통과를 뒷받침하기 어렵습니다.";
  const different = "서비스 1-2의 핵심 기능은 로봇-모빌리티 융합 자율주행과 교통 안전 제어인데, 제안은 운영자용 기록 검토만 지원하므로 목표 기술과 기능 연결을 설명해야 합니다.";
  const unrelated = "공식 제출 양식의 글자수 제한과 익명 심사 규정을 확인하고 AI 활용 내역 입력 항목을 찾으세요.";

  assert.equal(isRepeatedPlanningFinding(previous, paraphrase), true);
  assert.equal(isRepeatedPlanningFinding(previous, observedParaphrase), true);
  assert.equal(isRepeatedPlanningFinding(previous, different), false);
  assert.equal(isRepeatedPlanningFinding(previous, unrelated), false);
});

test("recognizes repeated non-blocking review feedback so a stagnant plan can change its core design", () => {
  const previous = ["AI의 역할을 핵심 작동 흐름에 더 분명히 연결하세요. 현재 AI는 자유 메모에서 체크리스트 밖 단서를 찾는 보조 기능이고, 주 흐름은 규칙 기반 이벤트 대조와 사람 확인입니다."];
  const current = ["현재 AI는 메모에서 체크 항목 외 단서를 찾는 보조에 그칩니다. 규칙 기반 대조가 핵심이므로 AI가 이 서비스의 문제를 어떻게 해결하는지 작동 흐름에 연결하세요.",
    "검토자·입력자료·중단기준을 표로 정리하세요."];
  assert.deepEqual(repeatedPlanningFeedback(previous, current), [current[0]]);
});

test("planning failure diagnostics preserve only safe error type and system code", () => {
  const networkError = Object.assign(new Error("sensitive request URL must not be exposed"), { code: "ECONNRESET" });
  assert.equal(planningFailureCode(networkError), "econnreset");
  assert.equal(planningFailureCode(new TypeError("sensitive prompt text must not be exposed")), "type_error");
  assert.equal(planningFailureCode(Object.assign(new TypeError("private message"), {
    stack: "TypeError: private message\n    at run (file:///srv/apps/discord/dist/services/role-task-codex-workflow-router.js:73:11)",
  })), "type_error:role-task-codex-workflow-router:73");
  assert.equal(planningFailureCode(new Error("unsafe arbitrary detail")), "request_failed");
});

test("workflow planning routes research, debate, code, and review entirely through Codex", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-planning-"));
  let store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-plan-1", idempotencyKey: "contest:plan-1", ownerId: "owner", guildId: "guild", title: "2026 국가시범도시 AI 아이디어·기술 공모전", source: { kind: "contest", ref: "https://smartcity-ai.kr/notice" }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const codexCalls: Array<{ purpose: string; persona: string; requestKey: string; text: string; planningGuide?: string }> = [];
    const codeCalls: string[] = [];
    let authorCitationRepairRequested = false;
    let peerCitationRepairRequested = false;
    let peerSchemaRepairRequested = false;
    let peerSchemaRepairCount = 0;
    let revisionSyntaxRepairRequested = false;
    const completePlan = (role: string) => [
      `${role} 최종 제안 요약: 시민 필요성과 공식 서비스 기준을 함께 반영한다.`,
      "공식 서비스 추천: 6-2 | AI 기반 돌봄·취약계층 맞춤형 통합 케어 서비스 | 적용 도시 추천: 세종",
      "봇 추천, 창업자 확정 대기.",
      "문제와 근거: 공식 공고의 돌봄 공백 진술은 공모 범위 FACT다. 지역별 실제 수요 크기는 미확인이다.",
      "대안 비교와 선정 이유: 현행 유지, 비AI 연락망, AI 위험신호 분류를 비교해 AI는 우선순위 보조에만 제한한다.",
      "사용 시나리오: 동의한 시민의 단말이 위험 신호를 감지하면 담당자가 확인하고 기존 복지 절차로 연결한다.",
      "이해관계자 여정과 현행 업무 흐름: 시민, 담당자, 운영기관을 구분하고 현행 전화·방문 절차와 병목을 적는다.",
      "평가 기준 창의성·시민 수요·실현 가능성·도시 적용성. 검증 계획: 합성 자료로 오탐률·누락률·담당자 처리 시간을 측정한다.",
      "접수 양식 제안 요약과 아이디어 시나리오, 실현 가능성, 영향, 참고 사례 항목에 맞춰 작성한다.",
      "기본정보, 도시 문제, AI 아이디어, 실현가능성, 기대효과, 참고자료와 AI 사용 표기 양식 각 항목을 작성한다. 글자수 제한은 접수 화면 재확인 대기다.",
      "G0 HOLD(접수 화면 글자수 확인 대기), G1 PASS(문제 근거), G2 HOLD(기존 사업 대조 추가), G3 HOLD(합성 자료 검증만 설계), G4 HOLD(오너 최종 확인 필요).",
      "운영 주체는 미확인 기관이며 실제 데이터 권한과 라이선스도 미확인이다. 위험과 중단 기준은 잘못된 경보의 사람 확인이다.",
      "반론 처리: 상대 봇의 개인정보 지적은 수용해 AI 자동판단 대신 사람 확인으로 수정한다. 해결되지 않은 이견은 기록한다.",
      "미확인: 세종 내 기존 사업 중복. 가정: 참여자 동의와 안전한 검토 절차를 확보한다.",
      "출처: https://smartcity-ai.kr/notice https://smartcity-ai.kr/guideline https://www.smartcity.go.kr/ko/pages/nationalPilotCities",
    ].join("\n");
    const rubric = [
      { name: "창의성·독창성", weight: 30, description: "새롭고 독창적인 제안인지" },
      { name: "시민 체감도·필요성", weight: 30, description: "시민이 느끼는 필요성과 개선 정도" },
      { name: "실현가능성", weight: 20, description: "실행과 운영이 가능한지" },
      { name: "국가시범도시 적용성", weight: 20, description: "국가시범도시에 적용 가능한지" },
    ];
    const officialRubric = `OFFICIAL_RUBRIC_JSON\n\`\`\`json\n${JSON.stringify({ status: "verified", sourceUrl: "https://smartcity-ai.kr/notice", criteria: [
      ...rubric,
      { name: "기술성·혁신성", weight: 30, description: "Track 02 only" },
      { name: "국가시범도시 적용성", weight: 30, description: "Track 02 only" },
      { name: "실증·사업화 가능성", weight: 25, description: "Track 02 only" },
      { name: "기대효과·확장성", weight: 15, description: "Track 02 only" },
    ] })}\n\`\`\`\nEND_OFFICIAL_RUBRIC_JSON`;
    const authorOutput = (role: string, score: number) => JSON.stringify({ planMarkdown: completePlan(role), criteria: rubric.map(({ name, weight }) => ({ name, weight, score, evidence: `공모 자료 근거 https://smartcity-ai.kr/notice (${name})` })) });
    const peerOutput = (score: number, blocked = true) => JSON.stringify({ criteria: rubric.map(({ name, weight }) => ({ name, weight, score, evidence: `문서 근거와 검토 ${name} https://smartcity-ai.kr/notice` })), feedback: ["사용자 근거의 한계를 더 명시하고 운영 주체를 확인 대기로 둔다."], blockingIssues: blocked ? ["핵심 문제를 뒷받침하는 공개 근거가 없어 차단한다."] : [] });
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "# 기획-v4.1 test guide\nG0, Double Diamond, STEP 1~8",
      codex: { request: async (request) => {
        codexCalls.push(request);
        let text = "";
        const finalApproval = /-final-approval-([a-f0-9]{64})-(iseol|guinyoon)$/u.exec(request.requestKey);
        if (finalApproval) text = JSON.stringify({ planVersion: `plan-${finalApproval[1]!.slice(0, 16)}`, planDigest: finalApproval[1], decision: "approve", blockers: [], rationale: "동일한 통합 기획안을 검토했고 실질적 차단 문제가 없습니다." });
        else if (request.requestKey.includes("-final-synthesis-")) text = JSON.stringify({ planMarkdown: completePlan(request.persona) });
        else if (request.purpose === "review") text = `${JSON.stringify({ needsChanges: false, findings: [] })}\n\nToken usage (reported by Codex for this run): input 10 · output 5.`;
        else if (request.requestKey.includes("-schema-repair") && request.requestKey.includes("-review-0-guinyoon")) {
          peerSchemaRepairRequested = true;
          peerSchemaRepairCount += 1;
          if (peerSchemaRepairCount === 1) {
            const stillInvalid = JSON.parse(peerOutput(80)) as { blockingIssues?: string[] };
            delete stillInvalid.blockingIssues;
            text = JSON.stringify(stillInvalid);
          } else text = peerOutput(80);
        }
        else if (request.requestKey.includes("-citation-repair") && request.requestKey.includes("-review-0-iseol")) { peerCitationRepairRequested = true; text = peerOutput(80); }
        else if (request.requestKey.includes("-citation-repair")) { authorCitationRepairRequested = true; text = authorOutput(request.persona, 88); }
        else if (request.requestKey.includes("-review-0-guinyoon") && !peerSchemaRepairRequested) {
          const invalid = JSON.parse(peerOutput(80)) as { blockingIssues?: string[] };
          delete invalid.blockingIssues;
          text = JSON.stringify(invalid);
        }
        else if (request.requestKey.includes("-review-0-iseol") && !peerCitationRepairRequested) {
          const invalid = JSON.parse(peerOutput(80)) as { criteria: Array<{ evidence: string }> };
          invalid.criteria[0]!.evidence = "조사에서만 확인한 링크 https://smartcity-ai.kr/score";
          text = JSON.stringify(invalid);
        }
        else if (request.requestKey.includes("-review-0-")) text = peerOutput(80);
        else if (request.requestKey.includes("-review-1-") || request.requestKey.includes("-review-2-")
          || request.requestKey.includes("-review-3-") || request.requestKey.includes("-review-4-")) {
          text = JSON.stringify({ requiredRevisions: [], optionalNotes: ["사용자 근거의 한계를 더 명시하고 운영 주체를 확인 대기로 둔다."], blockingIssues: [] });
        }
        else if (request.requestKey.includes("-review-5-")) text = JSON.stringify({ feedback: [], blockingIssues: [] });
        else if (request.requestKey.includes("-final-")) text = peerOutput(93, false);
        else if (request.requestKey.includes("-revise-1-iseol")) text = `${JSON.stringify({ planMarkdown: completePlan(request.persona) })}"}`;
        else if (request.requestKey.includes("-revise-1-guinyoon-json-repair")) {
          revisionSyntaxRepairRequested = true;
          text = JSON.stringify({ error: "원문에 포함된 큰따옴표와 줄바꿈 때문에 기존 planMarkdown 값을 내용 변경 없이 복구할 수 없습니다." });
        }
        else if (request.requestKey.includes("-revise-1-guinyoon")) text = `${JSON.stringify({ planMarkdown: completePlan(request.persona) })} }\n\nToken usage (reported by Codex for this run): input 10 · output 5.`;
        else if (request.requestKey.includes("-revise-")) text = JSON.stringify({ planMarkdown: completePlan(request.persona) });
        else if (request.purpose === "research") text = `FACT/REPORTED/HYPOTHESIS/ASSUMPTION/UNKNOWN 근거와 반대 증거. brief.md. https://smartcity-ai.kr/notice https://smartcity-ai.kr/score\n\n${"긴 조사 내용으로 응답 길이 제한을 넘긴다. ".repeat(3_000)}\n\n${officialRubric}`;
        else if (request.requestKey.includes("-draft-guinyoon") && !authorCitationRepairRequested) {
          const invalid = JSON.parse(authorOutput(request.persona, 88)) as { criteria: Array<{ evidence: string }> };
          invalid.criteria[3]!.evidence = "첨부 지침의 근거 https://unrelated.example/attachment.pdf";
          text = JSON.stringify(invalid);
        }
        else if (request.requestKey.includes("-draft-")) text = authorOutput(request.persona, 88);
        else text = authorOutput(request.persona, 94);
        return { model: { slug: "gpt-6-luna", display_name: "Codex gpt-6-luna" }, text };
      } },
      codeTask: async ({ mode }) => { codeCalls.push(mode); return { ref: `codex:${mode}`, text: `synthetic ${mode} result` }; },
    });
    let worker = new ProjectWorkflowWorker(store, handlers, { workerId: "test-worker", leaseMs: 10_000, stepTimeoutMs: 2_000 });
    assert.equal((await worker.processNext(1_000)).status, "completed");
    workflow = store.get(workflow.id)!;
    assert.equal(workflow.stage, "debate");
    assert.match(codexCalls[0]!.text, /공식 공고/u);
    assert.ok(codexCalls[0]!.text.indexOf("OFFICIAL_RUBRIC_JSON") < codexCalls[0]!.text.indexOf("다음에 공고·양식 검증"));
    const researchArtifact = workflow.artifacts?.find((artifact) => artifact.stage === "research")?.text ?? "";
    assert.equal(resolvePlanningRubric(researchArtifact, true, workflow.source.ref).verified, true);
    assert.ok(researchArtifact.length <= 52_100);
    let planningResult = await worker.processNext(2_000);
    let planningSteps = 1;
    while (planningResult.status === "completed" && store.get(workflow.id)?.stage === "debate" && planningSteps < 20) {
      workflow = store.get(workflow.id)!;
      assert.ok(workflow.planningSession, "every planning iteration must checkpoint durable session state");
      if (planningSteps === 1) {
        const savedSession = JSON.stringify(workflow.planningSession);
        store.close();
        store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
        assert.equal(JSON.stringify(store.get(workflow.id)?.planningSession), savedSession, "checkpoint survives process/store restart");
        worker = new ProjectWorkflowWorker(store, handlers, { workerId: "restarted-test-worker", leaseMs: 10_000, stepTimeoutMs: 2_000 });
      }
      planningResult = await worker.processNext(2_000 + planningSteps);
      planningSteps += 1;
    }
    assert.equal(planningResult.status, "awaiting_owner", `${planningResult.status}:${store.get(workflow.id)?.lastErrorCode}`);
    workflow = store.get(workflow.id)!;
    assert.deepEqual(codexCalls.slice(0, 2).map((call) => call.purpose), ["research", "research"]);
    assert.equal(codexCalls.filter((call) => call.requestKey.includes("-review-") && !call.requestKey.includes("-citation-repair")
      && !call.requestKey.includes("-schema-repair") && call.purpose === "research").length, 4);
    const revisions = codexCalls.filter((call) => call.requestKey.includes("-revise-") && !call.requestKey.includes("-json-repair"));
    assert.equal(revisions.length, 2);
    assert.ok(revisions.every((call) => call.purpose === "research" && call.text.includes("공식 원문과 공개 근거를 검색해 반영")));
    const officialCriteria = ["창의성·독창성", "시민 체감도·필요성", "실현가능성", "국가시범도시 적용성"];
    assert.ok(revisions.every((call) => call.text.includes("공식 심사기준별 대응")
      && officialCriteria.every((criterion) => call.text.includes(criterion))
      && call.text.includes("점수를 넣지 않는다")));
    assert.ok(revisions.every((call) => call.text.includes("1-1 | 심야·취약시간대 대응 AI 기반 맞춤형 모빌리티")
      && call.text.includes("공식 서비스 추천: <번호> | <정식 이름> | 적용 도시 추천")));
    assert.deepEqual(codexCalls.slice(0, 2).map((call) => call.persona).sort(), ["guinyoon", "iseol"]);
    assert.deepEqual(codexCalls.filter((call) => call.requestKey.includes("-draft-") && !call.requestKey.includes("-citation-repair")).map((call) => call.persona).sort(), ["guinyoon", "iseol"]);
    assert.ok(codexCalls.slice(0, 2).every((call) => call.text.includes("동등하다")));
    assert.ok(codexCalls.slice(0, 2).every((call) => call.planningGuide?.includes("G0")));
    assert.ok(codexCalls.slice(0, 2).every((call) => call.text.includes("FACT/REPORTED/HYPOTHESIS/ASSUMPTION/UNKNOWN")));
    const draftCalls = codexCalls.filter((call) => call.requestKey.includes("-draft-"));
    assert.equal(draftCalls.length, 3);
    assert.equal(authorCitationRepairRequested, true);
    assert.equal(peerCitationRepairRequested, false, "a peer may cite a public source it actually researched even if the draft omitted it");
    assert.equal(peerSchemaRepairRequested, true, "a review missing blockingIssues must be repaired explicitly instead of treated as zero blockers or stopping the workflow");
    assert.equal(revisionSyntaxRepairRequested, false, "a complete revision object followed by an extra spaced brace must be recovered without a model repair");
    assert.equal(codexCalls.some((call) => call.requestKey.includes("-revise-1-iseol-json-repair")), false,
      "a complete revision object with only the observed stray wrapper suffix must be recovered without another model call");
    assert.equal(peerSchemaRepairCount, 2, "a malformed first repair must allow a distinct second repair request");
    assert.equal(new Set(codexCalls.filter((call) => call.requestKey.includes("-schema-repair")).map((call) => call.requestKey)).size, 2);
    assert.match(codexCalls.find((call) => call.requestKey.includes("-schema-repair"))?.text ?? "", /blockingIssues.*빈 배열 \[\]/u);
    assert.equal(codexCalls.filter((call) => call.requestKey.includes("-citation-repair")).length, 1,
      "author evidence must still be tied to its draft while peer reviews can cite researched public sources");
    assert.ok(codexCalls.filter((call) => call.requestKey.includes("-citation-repair")).every((call) => /실제|그대로 복사/u.test(call.text)));
    const citationRepairCalls = codexCalls.filter((call) => call.requestKey.includes("-citation-repair"));
    const authorCitationRepairCall = citationRepairCalls.find((call) => !call.requestKey.includes("-review-"));
    assert.ok(authorCitationRepairCall?.text.includes("최소 한쪽") && authorCitationRepairCall.text.includes("https://smartcity-ai.kr/notice"));
    const scoredReviews = codexCalls.filter((call) => call.requestKey.includes("-review-0-") && !call.requestKey.includes("-citation-repair"));
    const constructiveReviews = codexCalls.filter((call) => /-review-[1-9]/u.test(call.requestKey) && !call.requestKey.includes("-schema-repair"));
    assert.ok(scoredReviews.every((call) => call.text.includes("최초 기준선") || call.text.includes("초기 기준선 평가")));
    assert.ok(constructiveReviews.every((call) => {
      const outputContract = call.text.slice(call.text.lastIndexOf("JSON 객체만 반환"));
      return outputContract.includes("requiredRevisions") && outputContract.includes("optionalNotes")
        && !/"criteria"\s*:/u.test(outputContract) && !/"score"\s*:/u.test(outputContract);
    }), "middle rounds separate required fixes from optional notes, without a rubric or score schema");
    assert.ok(constructiveReviews.every((call) => call.text.includes("제출 전 창업자 확인")
      && call.text.includes("이번 회차에 다시 열지 못했다는 이유로 필수 수정을 반복하지 않는다")),
    "owner-only submission checks and dated source evidence must not create an endless review loop");
    assert.ok(scoredReviews.every((call) => call.text.includes("HTTP 200으로 직접 조회한 공식 페이지 스크립트")));
    assert.ok(codexCalls.filter((call) => call.requestKey.includes("-draft-") || call.requestKey.includes("-review-") || call.requestKey.includes("-revise-"))
      .every((call) => call.text.includes("저녁·심야·주말 등 취약시간대 버스·택시 등 대중교통 수단 부족")),
    "planning, peer review, and revision prompts must include official service problem evidence, not only service names");
    assert.ok(revisions.every((call) => call.text.includes("사용자/요청 제공 스냅샷")), "revision must identify the stale snapshot caveat");
    assert.ok(revisions.every((call) => call.text.includes("공식 출처로 인용")), "revision must cite the verified official source");
    assert.ok(revisions.every((call) => call.text.includes("오래된 미확인 표기를 삭제")), "revision must remove stale unverified caveats");
    assert.ok(revisions.every((call) => call.text.includes("종료점은 창업자 승인 대기")
      && call.text.includes("제출 전 창업자 확인") && call.text.includes("2026-12-12 HTTP 200")),
    "revision must keep external applicant checks pending and preserve dated official-source provenance");
    assert.ok(revisions.every((call) => call.text.includes("기본 정보") && call.text.includes("도시 문제")
      && call.text.includes("첫 비어 있지 않은 줄") && call.text.includes("G4 — PASS/HOLD")),
    "revision must explicitly satisfy the exact form and approval-gate completeness checks");
    assert.ok(revisions.every((call) => !call.text.includes("초기 평가: 자체") && !call.text.includes("점수는 실제 개선 뒤에만 높인다.")),
      "revision must not carry numerical scores into the middle improvement rounds");
    assert.ok(revisions.slice(2).every((call) => call.text.includes("반복되는 핵심 개선 피드백")),
      "the second and later revisions must respond with a new core design when independent reviewers repeat the same critique");
    assert.ok(draftCalls.every((call) => call.text.includes("독립 작성") && !call.text.includes("상대 기획서")));
    assert.ok(draftCalls.every((call) => call.text.includes("17개 서비스를 전부") && call.text.includes("4-4 | AI 기반 소각시설 유해물질 확산 예측 및 대기환경 영향 관리 서비스 | 적용 가능 도시: 부산")));
    assert.ok(draftCalls.every((call) => call.text.includes("공식 서비스의 필요기술을 실제 제안 기능으로 구현")
      && call.text.includes("안내·요약 기능만으로 축소하지 않는다") && call.text.includes("오프라인 시뮬레이션")),
    "drafts must address the official service's core technology while keeping execution approval-gated");
    assert.ok(scoredReviews
      .every((call) => call.text.includes("공식 서비스의 필요기술을 실제 제안 기능으로 구현")
        && call.text.includes("안내·안전 문구만으로 기술 적합성을 통과 처리하지 않는다")),
    "peer review must check real technical fit instead of over-rewarding safe but generic ideas");
    assert.ok(revisions.every((call) => call.text.includes("선택 서비스의 공식 필요기술에 직접 연결")
      && call.text.includes("실제 운영·배차·제어를 실행하지 않는다")),
    "revisions must restore core technology fit without enabling real operations");
    assert.ok(draftCalls.every((call) => call.text.includes("1-1은 마이크로모빌리티 운영 대안 비교")
      && call.text.includes("1-2는 로봇-모빌리티 간 이동·인계 시나리오")),
    "the proposal should concretely instantiate each selected service's official technology");
    assert.ok(revisions.every((call) => call.text.includes("자체·상대 점수표, 채점표를 기획서 본문에서 삭제")),
      "internal evaluation scores must stay out of the published proposal");
    assert.ok(draftCalls.every((call) => call.text.includes("조사 메모나 조사 계획만 내지 않는다") && call.text.includes("실패 시 수동 경로")));
    assert.ok(draftCalls.every((call) => call.text.includes("## 이설 독립 조사") && call.text.includes("## 구인윤 독립 조사")));
    assert.ok(draftCalls.every((call) => call.text.length < 36_000 && (call.planningGuide?.length ?? 0) <= 12_000));
    assert.equal(codexCalls.filter((call) => call.requestKey.includes("-review-0-") && !call.requestKey.includes("-citation-repair")).length, 4);
    assert.equal(codexCalls.filter((call) => call.requestKey.includes("-revise-1-") && !call.requestKey.includes("-json-repair")).length, 2);
    assert.ok(codexCalls.filter((call) => call.requestKey.includes("-revise-")).every((call) => call.text.includes("제출 가능한 아이디어 제안서")));
    assert.equal(codexCalls.filter((call) => call.requestKey.includes("-review-1-")).length, 2);
    assert.equal(codexCalls.filter((call) => call.requestKey.includes("-final-")).length, 7, "final evaluation, synthesis, and same-version approvals are recorded");
    assert.ok(revisions.every((call) => !call.text.includes("\"criteria\"") && !call.text.includes("\"score\"")),
      `revision requests do not ask for another score: ${revisions.filter((call) => call.text.includes("\"criteria\"") || call.text.includes("\"score\"")).map((call) => `${call.requestKey} criteria=${call.text.includes("\"criteria\"")} score=${call.text.includes("\"score\"")}`).join(",")}`);
    assert.ok(codexCalls.filter((call) => call.purpose !== "review" && call.requestKey.includes("-plan-")).every((call) => call.planningGuide?.includes("G0")));
    assert.equal(workflow.artifacts?.filter((artifact) => artifact.stage === "debate").length, 1);
    assert.ok(workflow.planDigest);
    assert.equal(workflow.planningQuality?.passed, true);
    assert.equal(workflow.planningQuality?.revisionRounds, 1);
    assert.equal(workflow.planningQuality?.rubricKind, "official");
    assert.equal(workflow.planningQuality?.rubricVerified, true);
    assert.equal(workflow.planningSession, undefined);
    assert.deepEqual(workflow.planningQuality?.candidates.map((item) => item.role), ["iseol", "guinyoon"]);
    assert.ok(workflow.artifacts?.at(-1)?.text.includes("## 최종 통합 기획안"));
    assert.ok(workflow.artifacts?.at(-1)?.text.includes("## 최종 동일 버전 상호 승인"));
    const sharedApprovalDocuments = splitPlanApprovalByRole(workflow.artifacts?.at(-1)?.text ?? "");
    assert.equal(sharedApprovalDocuments.length, 2);
    assert.equal(sharedApprovalDocuments[0]?.text, sharedApprovalDocuments[1]?.text);

    workflow = store.approvePlan("owner", workflow.id, workflow.version, workflow.planVersion!, workflow.planDigest!, 2_100);
    workflow = store.startDevelopment("owner", workflow.id, workflow.version, workflow.approvedPlanDigest!, 2_200);
    assert.equal((await worker.processNext(3_000)).status, "completed");
    assert.equal((await worker.processNext(4_000)).status, "completed");
    assert.equal((await worker.processNext(5_000)).status, "completed");
    workflow = store.get(workflow.id)!;
    assert.equal(workflow.stage, "done");
    assert.deepEqual(codeCalls, ["implement", "security-review", "code-review"]);
    assert.deepEqual(codexCalls.slice(-2).map((call) => call.persona), ["iseol", "guinyoon"]);
    assert.deepEqual(codexCalls.slice(-2).map((call) => call.purpose), ["review", "review"]);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("peer review stops after three malformed schema repairs with distinct idempotency keys", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-peer-schema-exhaustion-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    const initial = store.create({ id: "wf-peer-schema-exhaustion", idempotencyKey: "brief:peer-schema-exhaustion", ownerId: "owner", guildId: "guild",
      title: "명함 교환 PWA", source: { kind: "brief", ref: "brief.md" }, now: 100 });
    const project = store.setDiscordProject(initial.id, "owner", initial.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    const ready = store.setControlMessage(project.id, "owner", project.version, "control-message-1", 102);
    const sourceUrl = "https://smartcity-ai.kr/notice";
    const rubricCriteria = [
      { name: "필요성", weight: 50, description: "사용자 필요" },
      { name: "실현성", weight: 50, description: "실행 가능성" },
    ];
    const criteria = rubricCriteria.map((item) => ({ ...item, score: 70, evidence: `기획서 근거 ${sourceUrl}` }));
    const markdown = `${"사용자 문제와 해결 흐름을 검증한다. ".repeat(15)}\n${sourceUrl}`;
    const research = `## 이설 독립 조사\n현장 근거 ${sourceUrl}\n---\n## 구인윤 독립 조사\n운영 근거 ${sourceUrl}`;
    const planningSession = {
      phase: "review" as const,
      rubric: { kind: "internal" as const, verified: true, sourceUrls: [sourceUrl], criteria: rubricCriteria },
      candidates: (["iseol", "guinyoon"] as const).map((role) => ({ role, markdown, criteria, selfScore: 70, peerScore: 0,
        feedback: [], blockingIssues: [], repeatedBlockingIssues: [], repeatedFeedback: [] })),
      revisionRounds: 0, reviewRound: 0, history: [],
    };
    const workflow = { ...ready, stage: "debate" as const, planningSession,
      artifacts: [{ stage: "research" as const, ref: "research", digest: "research-digest", text: research, createdAt: 103 }] } as ProjectWorkflow;
    const repairKeys: string[] = [];
    const validReview = JSON.stringify({ criteria, feedback: ["문제의 표본 가정을 명시한다."], blockingIssues: [] });
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "보정 검사 가이드",
      codex: { request: async (request) => {
        if (request.requestKey.includes("-review-0-guinyoon")) {
        if (request.requestKey.includes("-schema-repair-")) {
          repairKeys.push(request.requestKey);
        }
          const missingBlockers = JSON.stringify({ criteria, feedback: ["문제의 표본 가정을 명시한다."] });
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: missingBlockers };
        }
        return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: validReview };
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });

    await assert.rejects(handlers.debate(workflow, new AbortController().signal), /planning_peer_review_failed:planning_peer_review_invalid/u);
    assert.equal(repairKeys.length, 3);
    assert.deepEqual(repairKeys, [
      "plan-run-1-review-0-guinyoon-schema-repair-1",
      "plan-run-1-review-0-guinyoon-schema-repair-2",
      "plan-run-1-review-0-guinyoon-schema-repair-3",
    ]);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("score-free intermediate reviews repair malformed JSON without requesting or retaining a rubric", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-score-free-review-repair-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-score-free-review-repair", idempotencyKey: "brief:score-free-review-repair",
      ownerId: "owner", guildId: "guild", title: "명함 교환 PWA", source: { kind: "brief", ref: "brief.md" }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const sourceUrl = "https://www.w3.org/TR/WCAG22/";
    const rubric = resolvePlanningRubric("", false);
    const criteria = rubric.criteria.map((item) => ({ ...item, score: 68, evidence: `현재 기획서에 적힌 근거 ${sourceUrl}` }));
    const markdown = `명함을 등록하고 검색해 QR로 교환하는 오프라인 PWA다. ${"개인정보는 브라우저에서만 보관하고 접근성과 복원 흐름을 검증한다. ".repeat(5)}${sourceUrl}`;
    const calls: Array<{ key: string; text: string }> = [];
    const scoreFreeReview = JSON.stringify({ feedback: ["오프라인 복원 실패 시 사용자가 이해할 수 있는 복구 경로를 적는다."], blockingIssues: [] });
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "합성 기획 가이드",
      codex: { request: async (request) => {
        calls.push({ key: request.requestKey, text: request.text });
        if (request.requestKey.includes("-schema-repair-") || request.requestKey.includes("-json-repair")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: scoreFreeReview };
        }
        if (request.requestKey.endsWith("-review-1-guinyoon")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: JSON.stringify({ feedback: ["오프라인 복원 실패 시 사용자가 이해할 수 있는 복구 경로를 적는다."], blockingIssues: [], criteria }) };
        }
        return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: '{"feedback":["오류 복구 방법을 구체적으로 적는다."],"blockingIssues":[]' };
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });
    const planningSession = {
      phase: "review" as const, rubric, candidates: (["iseol", "guinyoon"] as const).map((role) => ({
        role, markdown, criteria, selfScore: 68, peerScore: 67, initialSelfScore: 68, initialPeerScore: 67,
        initialPeerCriteria: criteria, feedback: [], blockingIssues: [], repeatedBlockingIssues: [], repeatedFeedback: [],
      })), revisionRounds: 1, reviewRound: 1, history: [],
    };
    const withSession = { ...workflow, stage: "debate" as const, planningSession,
      artifacts: [{ stage: "research" as const, ref: "research", digest: "research-digest",
        text: "## 이설 독립 조사\n사용자 관점 자료를 확인했다.\n\n---\n\n## 구인윤 독립 조사\n운영 관점 자료를 확인했다.", createdAt: 103 }] } as ProjectWorkflow;
    const checkpoint = await handlers.debate(withSession, new AbortController().signal);
    assert.equal(checkpoint.planningSession.phase, "revise");
    assert.ok(checkpoint.planningSession.candidates.every((candidate) => candidate.selfScore === 68 && candidate.initialPeerScore === 67));
    assert.ok(checkpoint.planningSession.candidates.every((candidate) => candidate.feedback.length === 1));
    assert.equal(calls.length, 4);
    const originalReviewPrompts = calls.filter(({ key }) => key.endsWith("-review-1-guinyoon") || key.endsWith("-review-1-iseol"));
    assert.ok(originalReviewPrompts.every(({ text }) => !text.includes('"score":0') && !text.includes('"criteria":[')),
      "mid-round prompts never request a score table");
    assert.ok(calls.some(({ key }) => key.endsWith("-review-1-guinyoon-schema-repair-1")));
    assert.ok(calls.some(({ key }) => key.endsWith("-review-1-iseol-format-1-json-repair")));
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("optional review notes do not block final evaluation and remain on the final plan", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-optional-review-notes-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-optional-review-notes", idempotencyKey: "brief:optional-review-notes",
      ownerId: "owner", guildId: "guild", title: "명함 교환 PWA", source: { kind: "brief", ref: "brief.md" }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const rubric = resolvePlanningRubric("", false);
    const source = "https://www.w3.org/TR/WCAG22/";
    const criteria = rubric.criteria.map((item) => ({ ...item, score: 68, evidence: `명시한 근거 ${source}` }));
    const markdown = [
      "명함 관리 PWA는 사용자가 동의해 연락처를 등록하고 검색·QR/vCard로 교환한다. 데이터는 브라우저 로컬에 보관한다.",
      "사용자 문제와 근거를 설명하고, 이해관계자 여정과 현재 흐름, 대안 비교와 선택 이유를 기록한다.",
      "작동 시나리오에는 사용 흐름, 운영 주체와 책임, 검증 계획과 측정 방법, 데이터 권한, 위험 및 중단 기준을 포함한다.",
      "미확인 사항은 가정으로 둔다. 상대 반론과 해결하지 않은 이견을 정리하고 참고 출처를 적는다.",
      "G0 PASS, G1 PASS, G2 PASS, G3 PASS, G4 PASS. 검증 전 효과는 가설이며 사업 방향과 보완 관계다. 참고자료 https://www.w3.org/TR/WCAG22/ https://developer.mozilla.org/ https://web.dev/",
    ].join("\n\n");
    assert.deepEqual(planningArtifactGaps(markdown, false), []);
    const optional = "검색 화면의 빈 상태 문구를 더 구체화하면 사용성이 좋아질 수 있다.";
    const workflowWithSession = { ...workflow, stage: "debate" as const, planningSession: {
      phase: "review" as const, rubric, candidates: (["iseol", "guinyoon"] as const).map((role) => ({
        role, markdown, criteria, selfScore: 68, peerScore: 67, initialSelfScore: 68, initialPeerScore: 67,
        feedback: [], blockingIssues: [], repeatedBlockingIssues: [], repeatedFeedback: [],
      })), revisionRounds: 1, reviewRound: 1, history: [],
    }, artifacts: [{ stage: "research" as const, ref: "research", digest: "research-digest",
      text: "## 이설 독립 조사\n사용자 근거를 검토했다.\n\n---\n\n## 구인윤 독립 조사\n제품 근거를 검토했다.", createdAt: 103 }] } as ProjectWorkflow;
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "기획 가이드",
      codex: { request: async (request) => {
        let text: string;
        const approval = /-final-approval-([a-f0-9]{64})-(iseol|guinyoon)$/u.exec(request.requestKey);
        if (approval) text = JSON.stringify({ planVersion: `plan-${approval[1]!.slice(0, 16)}`, planDigest: approval[1], decision: "approve", blockers: [], rationale: "확인" });
        else if (request.requestKey.includes("-final-synthesis-")) text = JSON.stringify({ planMarkdown: markdown });
        else if (request.requestKey.includes("-final-")) text = JSON.stringify({ criteria: rubric.criteria.map(({ name, weight }) => ({ name, weight, score: 68, evidence: `계획 근거 ${source}` })), feedback: [optional], blockingIssues: [] });
        else text = JSON.stringify({ requiredRevisions: [], optionalNotes: [optional], blockingIssues: [] });
        return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text };
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });
    const checkpoint = await handlers.debate(workflowWithSession, new AbortController().signal);
    assert.equal(checkpoint.planningSession?.phase, "final_evaluation");
    assert.ok(checkpoint.planningSession?.candidates.every((candidate) => candidate.optionalNotes.includes(optional)));
    assert.ok(checkpoint.planningSession?.candidates.every((candidate) => candidate.requiredRevisions.length === 0));
    const finalized = await handlers.debate({ ...workflowWithSession, planningSession: checkpoint.planningSession }, new AbortController().signal);
    assert.equal(finalized.nextStage, "plan_approval");
    assert.ok(finalized.outputText?.includes("## 최종 통합 기획안"), "the owner receives one synthesized final plan");
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("revision only rewrites candidates with required feedback, blockers, or structural gaps", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-selective-revision-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-selective-revision", idempotencyKey: "brief:selective-revision",
      ownerId: "owner", guildId: "guild", title: "명함 교환 PWA", source: { kind: "brief", ref: "brief.md" }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const rubric = resolvePlanningRubric("", false);
    const source = "https://www.w3.org/TR/WCAG22/";
    const criteria = rubric.criteria.map((item) => ({ ...item, score: 68, evidence: `명시한 근거 ${source}` }));
    const markdown = [
      "명함 관리 PWA는 사용자가 동의해 연락처를 등록하고 검색·QR/vCard로 교환한다. 데이터는 브라우저 로컬에 보관한다.",
      "사용자 문제와 근거, 이해관계자 여정, 현재 흐름, 대안 비교와 선택 이유를 구체적으로 적는다.",
      "작동 시나리오에는 운영 주체와 책임, 검증 계획과 측정 방법, 데이터 권한, 위험 및 중단 기준을 포함한다.",
      "미확인 사항은 가정으로 둔다. 상대 반론과 해결하지 않은 이견을 정리하고 참고 출처를 적는다.",
      "G0 PASS, G1 PASS, G2 PASS, G3 PASS, G4 PASS. 검증 전 효과는 가설이다. 참고자료 https://www.w3.org/TR/WCAG22/ https://developer.mozilla.org/ https://web.dev/",
    ].join("\n\n");
    const revision = "필수 수정: 실패 시 사용자가 직접 복구할 단계를 명시한다.";
    const calls: string[] = [];
    const revisedMarkdown = `${markdown}\n\n실패 시 복구: 사용자가 로컬 백업을 선택해 복원하고 결과를 확인한다.`;
    const planningSession = {
      phase: "revise" as const, rubric,
      candidates: (["iseol", "guinyoon"] as const).map((role) => ({ role, markdown, criteria, selfScore: 68, peerScore: 67,
        initialSelfScore: 68, initialPeerScore: 67, feedback: role === "iseol" ? [revision] : [],
        requiredRevisions: role === "iseol" ? [revision] : [], optionalNotes: role === "guinyoon" ? ["선택 개선 메모"] : [],
        blockingIssues: [], repeatedBlockingIssues: [], repeatedFeedback: [] })),
      revisionRounds: 4, reviewRound: 5, history: [],
    };
    const withSession = { ...workflow, stage: "debate" as const, planningSession,
      artifacts: [{ stage: "research" as const, ref: "research", digest: "research-digest",
        text: "## 이설 독립 조사\n사용자 자료를 확인했다.\n\n---\n\n## 구인윤 독립 조사\n운영 자료를 확인했다.", createdAt: 103 }] } as ProjectWorkflow;
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "기획 가이드",
      codex: { request: async (request) => {
        calls.push(request.requestKey);
        return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: JSON.stringify({ planMarkdown: revisedMarkdown }) };
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });

    const checkpoint = await handlers.debate(withSession, new AbortController().signal);
    assert.deepEqual(calls, ["plan-run-1-revise-5-iseol"]);
    assert.equal(checkpoint.planningSession?.phase, "review");
    assert.equal(checkpoint.planningSession?.revisionRounds, 5);
    assert.equal(checkpoint.planningSession?.candidates.find((candidate) => candidate.role === "iseol")?.markdown, revisedMarkdown);
    assert.equal(checkpoint.planningSession?.candidates.find((candidate) => candidate.role === "guinyoon")?.markdown, markdown);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("planner repairs an invalid author schema and checkpoints both bot drafts", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-schema-repair-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-schema-repair", idempotencyKey: "brief:schema-repair", ownerId: "owner", guildId: "guild", title: "명함 교환 PWA", source: { kind: "brief", ref: "brief.md" }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const calls: string[] = [];
    const rubric = resolvePlanningRubric("", false).criteria;
    const planMarkdown = `사용자 문제, 카드 등록·검색·QR/vCard 교환, 개인정보의 브라우저 로컬 보관, 백업·복원, 오프라인 동작, 접근성 기준, 오류 복구와 검증 절차를 구체적으로 설명한다. ${"사용자 흐름과 실패 대안을 분리한다. ".repeat(8)} https://www.w3.org/TR/WCAG22/`;
    const authorOutput = (role: string) => JSON.stringify({ planMarkdown: `${role} 독립 기획안\n${planMarkdown}`, criteria: rubric.map(({ name, weight }) => ({ name, weight, score: 92, evidence: `사용 흐름과 수용 기준 https://www.w3.org/TR/WCAG22/ (${name})` })) });
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "# brief\n실제 명함 관리의 주요 작업, 개인정보, 접근성, 복원 테스트를 포함한다.",
      codex: { request: async (request) => {
        calls.push(request.requestKey);
        if (request.purpose === "research") return { model: { slug: "gpt-6-luna", display_name: "Codex gpt-6-luna" }, text: `## ${request.persona === "iseol" ? "이설" : "구인윤"} 독립 조사\n브리프와 사용자 관점 ${"명함 저장·찾기·공유의 실패 조건. ".repeat(20)} https://www.w3.org/TR/WCAG22/` };
        if (request.requestKey.includes("-final-approval-")) return { model: { slug: "gpt-6-luna", display_name: "Codex gpt-6-luna" }, text: finalApprovalOutput(request.text) };
        if (request.requestKey.endsWith("-draft-iseol")) return { model: { slug: "gpt-6-luna", display_name: "Codex gpt-6-luna" }, text: JSON.stringify({ planMarkdown: "짧음", criteria: [] }) };
        if (request.requestKey.endsWith("-schema-repair")) return { model: { slug: "gpt-6-luna", display_name: "Codex gpt-6-luna" }, text: authorOutput("이설") };
        if (request.requestKey.endsWith("-draft-guinyoon")) return { model: { slug: "gpt-6-luna", display_name: "Codex gpt-6-luna" }, text: authorOutput("구인윤") };
        throw new Error(`unexpected_codex_request:${request.requestKey}`);
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });
    const worker = new ProjectWorkflowWorker(store, handlers, { workerId: "test-worker", leaseMs: 10_000, stepTimeoutMs: 2_000 });
    assert.equal((await worker.processNext(1_000)).status, "completed");
    const result = await worker.processNext(2_000);
    assert.equal(result.status, "completed");
    const current = store.get(workflow.id)!;
    assert.equal(current.stage, "debate");
    assert.equal(current.planningSession?.phase, "review");
    assert.deepEqual(current.planningSession?.candidates.map((candidate) => candidate.role), ["iseol", "guinyoon"]);
    assert.ok(calls.some((key) => key === "plan-run-1-draft-iseol-schema-repair"));
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("planning artifact completeness rejects a placeholder and accepts a sourced contest plan", () => {
  assert.ok(planningArtifactGaps("후보 선정은 나중에 하고 자료가 필요하다.", true).length > 0);
  const serviceCatalog = [["6-2", "AI 기반 돌봄·취약계층 맞춤형 통합 케어 서비스", "세종·부산"]] as const;
  const complete = [
    "문제 근거와 선정 이유, 이해관계자 여정과 현행 업무 흐름, 대안 비교, 사용 시나리오, 검증 방법, 미확인 항목, 출처.",
    "공식 서비스 추천: 6-2 | AI 기반 돌봄·취약계층 맞춤형 통합 케어 서비스 | 적용 도시 추천: 세종",
    "봇 추천, 창업자 서비스·도시 최종 선택 대기.",
    "운영 주체와 책임은 미확인이다. 데이터 권한과 위험·중단 기준도 미확인으로 남긴다.",
    "창의성 시민 필요성 실현 가능성 도시 적용성, 접수 양식의 제안 요약. 두 독립 초안의 반론과 남은 이견을 기록한다.",
    "기본정보, 도시 문제, AI 아이디어, 실현가능성, 기대효과, 참고자료·AI 사용 표기.",
    "G0 HOLD, G1 PASS, G2 HOLD, G3 HOLD, G4 HOLD.",
    "https://smartcity-ai.kr/notice https://smartcity-ai.kr/guideline https://www.smartcity.go.kr/ko/pages/nationalPilotCities",
  ].join("\n");
  assert.deepEqual(planningArtifactGaps(complete, true, serviceCatalog), []);
  const genericContestDraft = [
    "문제 근거와 이해관계자 여정, 대안 비교와 사용자 시나리오, 검증 방법, 운영 주체, 데이터 권한과 위험·중단 기준, 가정·미확인, 반론을 기록한다.",
    "공식 공고·양식 대응: 자격과 마감은 원문 확인, 필수 제출물은 확인 필요, 분량·파일 규격은 확인 필요. G0 HOLD, G1 PASS, G2 PASS, G3 HOLD, G4 HOLD.",
    "출처 목록: https://contest.example.org/notice https://contest.example.org/form https://research.example.org/study",
  ].join("\n");
  const genericGaps = planningArtifactGaps(genericContestDraft, true);
  assert.equal(genericGaps.includes("공모전 자격 확인 또는 확인 필요"), false);
  assert.equal(genericGaps.includes("공모전 일정 확인 또는 확인 필요"), false);
  assert.equal(genericGaps.includes("필수 제출물 확인 또는 확인 필요"), false);
  assert.ok(planningArtifactGaps(genericContestDraft.replace("자격과 마감은 원문 확인", "마감은 원문 확인"), true)
    .includes("공모전 자격 확인 또는 확인 필요"));
  assert.equal(genericGaps.some((gap) => gap.includes("공식 서비스") || gap.includes("국가시범도시")), false);
  for (const dash of ["–", "—"]) {
    const typographicDashGates = complete.replace(/G([0-4]) (PASS|HOLD)/gu, `G$1 ${dash} $2`);
    assert.deepEqual(planningArtifactGaps(typographicDashGates, true, serviceCatalog), []);
  }
  const compactRubricSection = complete.replace("실현 가능성", "실현가능성");
  assert.deepEqual(planningArtifactGaps(compactRubricSection, true, serviceCatalog), []);
  const missingNamedRubricItems = complete.replace("창의성 ", "").replace("도시 적용성", "");
  assert.deepEqual(planningArtifactGaps(missingNamedRubricItems, true, serviceCatalog), [
    "공식 평가기준 대응: 창의성·독창성",
    "공식 평가기준 대응: 국가시범도시 적용성",
  ]);
  const genericRubricWords = complete.replace("창의성 ", "")
    .replace("시민 필요성", "사업 필요성")
    .replace("도시 적용성", "기존 서비스 적용성");
  assert.deepEqual(planningArtifactGaps(genericRubricWords, true, serviceCatalog), [
    "공식 평가기준 대응: 창의성·독창성",
    "공식 평가기준 대응: 시민 체감도·필요성",
    "공식 평가기준 대응: 국가시범도시 적용성",
  ]);
  const otherServiceCatalog = [["4-4", "AI 기반 소각시설 유해물질 확산 예측 및 대기환경 영향 관리 서비스", "부산"]] as const;
  assert.ok(planningArtifactGaps(complete, true, otherServiceCatalog).includes("공식 17개 서비스 중 정확한 번호·정식 명칭·허용 도시 추천"));
  const exactService = complete.replace("공식 서비스 추천: 6-2 | AI 기반 돌봄·취약계층 맞춤형 통합 케어 서비스 | 적용 도시 추천: 세종\n봇 추천, 창업자 서비스·도시 최종 선택 대기.",
    "공식 서비스 추천: 4-4 | AI 기반 소각시설 유해물질 확산 예측 및 대기환경 영향 관리 서비스 | 적용 도시 추천: 부산\n봇 추천, 창업자 확정 대기.");
  assert.deepEqual(planningArtifactGaps(exactService, true, otherServiceCatalog), []);
  assert.ok(planningArtifactGaps(`${exactService}\n자체 점수: 90점`, true, otherServiceCatalog).includes("기획서 본문에서 내부 점수표 삭제"));
  assert.ok(planningArtifactGaps(exactService.replace("적용 도시 추천: 부산", "적용 도시 추천: 세종"), true, otherServiceCatalog).includes("공식 17개 서비스 중 정확한 번호·정식 명칭·허용 도시 추천"));
});

test("planning fails closed when citation repair still has no research-backed public source", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-citation-fail-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-citation-fail", idempotencyKey: "contest:citation-fail", ownerId: "owner", guildId: "guild", title: "공모전", source: { kind: "contest", ref: "https://smartcity-ai.kr/notice" }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const criteria = [
      { name: "창의성·독창성", weight: 30, description: "새롭고 독창적인 제안인지" },
      { name: "시민 체감도·필요성", weight: 30, description: "시민이 느끼는 필요성과 개선 정도" },
      { name: "실현가능성", weight: 20, description: "실행과 운영이 가능한지" },
      { name: "국가시범도시 적용성", weight: 20, description: "국가시범도시에 적용 가능한지" },
    ];
    const block = `\`\`\`json\n${JSON.stringify({ status: "verified", sourceUrl: "https://smartcity-ai.kr/notice", criteria })}\n\`\`\``;
    const research = "## 이설 독립 조사\nhttps://smartcity-ai.kr/notice\nOFFICIAL_RUBRIC_JSON\n" + block
      + "\nEND_OFFICIAL_RUBRIC_JSON\n\n---\n\n## 구인윤 독립 조사\nhttps://smartcity-ai.kr/notice\nOFFICIAL_RUBRIC_JSON\n" + block + "\nEND_OFFICIAL_RUBRIC_JSON";
    assert.equal(resolvePlanningRubric(research, true, "https://smartcity-ai.kr/notice").verified, true);
    const invalidMarkdown = ("미확인 근거와 계획 내용입니다. ".repeat(20)) + "\nhttps://example.invalid/source";
    const invalidOutput = JSON.stringify({ planMarkdown: invalidMarkdown, criteria: criteria.map((item) => ({
      ...item, score: 95, evidence: "근거 확인 https://example.invalid/source",
    })) });
    const calls: string[] = [];
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "# planning guide",
      codex: { request: async (request) => {
        calls.push(request.requestKey);
        return { model: { slug: "gpt-6-luna", display_name: "test" },
          text: request.purpose === "research"
            ? (request.persona === "iseol" ? "## 이설 독립 조사\n" + research.split("\n\n---\n\n")[0] : "## 구인윤 독립 조사\n" + research.split("\n\n---\n\n")[1])
            : invalidOutput };
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });
    const worker = new ProjectWorkflowWorker(store, handlers, { workerId: "test-worker", leaseMs: 10_000, stepTimeoutMs: 2_000 });
    assert.equal((await worker.processNext(1_000)).status, "completed");
    const result = await worker.processNext(2_000);
    assert.equal(result.status, "paused");
    workflow = store.get(workflow.id)!;
    assert.equal(workflow.status, "paused");
    assert.equal(workflow.stage, "debate");
    assert.equal(workflow.lastErrorCode, "planning_draft_failed:planning_rubric_source_missing");
    assert.equal(workflow.planDigest, undefined);
    assert.equal(workflow.planningQuality, undefined);
    assert.equal(workflow.artifacts?.some((artifact) => artifact.stage === "debate"), false);
    assert.equal(calls.filter((key) => key.includes("-citation-repair")).length, 6,
      "each author gets three independently keyed citation-repair attempts before the step fails closed");
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("generic contest with an unverified official rubric still checkpoints both independent drafts", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-unverified-contest-rubric-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    const sourceUrl = "https://bageljam-campus.bagelcode.ai/snu-2027";
    let workflow = store.create({ id: "wf-unverified-contest", idempotencyKey: "contest:unverified-rubric", ownerId: "owner", guildId: "guild", title: "BAGELJAM : CAMPUS", source: { kind: "contest", ref: sourceUrl }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const rubric = resolvePlanningRubric("", true, sourceUrl);
    assert.equal(rubric.verified, false);
    const draftCalls: string[] = [];
    const planMarkdown = `사용자 문제와 근거 가설, 현재 흐름과 대안 비교, 게임 사용 시나리오와 검증 계획을 설명한다. 운영 주체와 데이터 권한, 위험과 중단 기준, 가정·미확인, 독립 초안의 반론을 기록한다. 공식 공고·양식 대응에서 자격·일정·필수 제출물·분량·파일 규격을 확인 또는 확인 필요로 구분한다. G0 HOLD G1 HOLD G2 PASS G3 HOLD G4 HOLD. ${"주장과 가설을 구분한다. ".repeat(8)}`;
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "# planning guide",
      codex: { request: async (request) => {
        if (request.purpose === "research") return { model: { slug: "gpt-6-luna", display_name: "test" }, text: `## ${request.persona === "iseol" ? "이설" : "구인윤"} 독립 조사\n공식 심사표는 확인되지 않았다. 공고와 신청 양식을 조사한다.` };
        if (request.requestKey.includes("-draft-")) {
          draftCalls.push(request.requestKey);
          return { model: { slug: "gpt-6-luna", display_name: "test" }, text: JSON.stringify({
            planMarkdown: `${request.persona} 독립안\n${planMarkdown}`,
            criteria: rubric.criteria.map(({ name, weight }) => ({ name, weight, score: 60, evidence: `초안의 실제 문장에 근거한 내부 보조 판단: ${name}` })),
          }) };
        }
        throw new Error(`unexpected_codex_request:${request.requestKey}`);
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });
    const worker = new ProjectWorkflowWorker(store, handlers, { workerId: "test-worker", leaseMs: 10_000, stepTimeoutMs: 2_000 });
    assert.equal((await worker.processNext(1_000)).status, "completed");
    assert.equal((await worker.processNext(2_000)).status, "completed");
    const current = store.get(workflow.id)!;
    assert.equal(current.status, "running");
    assert.equal(current.lastErrorCode, undefined);
    assert.equal(current.planningSession?.rubric.verified, false);
    assert.equal(current.planningSession?.phase, "review");
    assert.deepEqual(current.planningSession?.candidates.map((candidate) => candidate.role), ["iseol", "guinyoon"]);
    assert.equal(draftCalls.length, 2);
    assert.equal(current.planningSession?.candidates.every((candidate) => candidate.markdown.includes("미확인")), true);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("planning retries a malformed citation response and checkpoints both authors when the retry is valid", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-citation-retry-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-citation-retry", idempotencyKey: "contest:citation-retry", ownerId: "owner", guildId: "guild", title: "공모전", source: { kind: "contest", ref: "https://smartcity-ai.kr/notice" }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const criteria = [
      { name: "창의성·독창성", weight: 30, description: "새롭고 독창적인 제안인지" },
      { name: "시민 체감도·필요성", weight: 30, description: "시민이 느끼는 필요성과 개선 정도" },
      { name: "실현가능성", weight: 20, description: "실행과 운영이 가능한지" },
      { name: "국가시범도시 적용성", weight: 20, description: "국가시범도시에 적용 가능한지" },
    ];
    const rubric = `\`\`\`json\n${JSON.stringify({ status: "verified", sourceUrl: "https://smartcity-ai.kr/notice", criteria })}\n\`\`\``;
    const research = `## 이설 독립 조사\nhttps://smartcity-ai.kr/notice\nOFFICIAL_RUBRIC_JSON\n${rubric}\nEND_OFFICIAL_RUBRIC_JSON\n\n---\n\n## 구인윤 독립 조사\nhttps://smartcity-ai.kr/notice\nOFFICIAL_RUBRIC_JSON\n${rubric}\nEND_OFFICIAL_RUBRIC_JSON`;
    const invalidMarkdown = ("출처 연결을 보정해야 하는 제안서 초안입니다. ".repeat(12)) + "\nhttps://example.invalid/source";
    const invalidOutput = JSON.stringify({ planMarkdown: invalidMarkdown, criteria: criteria.map((item) => ({ ...item, score: 40, evidence: "근거 확인 https://example.invalid/source" })) });
    const validMarkdown = ("공식 자료에 근거한 오프라인 검증 제안서입니다. ".repeat(12)) + "\n참고자료: https://smartcity-ai.kr/notice";
    const validOutput = JSON.stringify({ planMarkdown: validMarkdown, criteria: criteria.map((item) => ({ ...item, score: 70, evidence: "공식 공고 심사 기준 https://smartcity-ai.kr/notice" })) });
    const calls: string[] = [];
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "# planning guide",
      codex: { request: async (request) => {
        calls.push(request.requestKey);
        const text = request.purpose === "research"
          ? (request.persona === "iseol" ? "## 이설 독립 조사\n" + research.split("\n\n---\n\n")[0] : "## 구인윤 독립 조사\n" + research.split("\n\n---\n\n")[1])
          : request.requestKey.endsWith("-citation-repair-2") ? validOutput : invalidOutput;
        return { model: { slug: "gpt-6-luna", display_name: "test" }, text };
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });
    const worker = new ProjectWorkflowWorker(store, handlers, { workerId: "test-worker", leaseMs: 10_000, stepTimeoutMs: 2_000 });
    assert.equal((await worker.processNext(1_000)).status, "completed");
    assert.equal((await worker.processNext(2_000)).status, "completed");
    workflow = store.get(workflow.id)!;
    assert.equal(workflow.status, "running");
    assert.equal(workflow.stage, "debate");
    assert.equal(workflow.planningSession?.phase, "review");
    assert.equal(workflow.planningSession?.candidates.length, 2);
    assert.equal(calls.filter((key) => key.endsWith("-citation-repair-1")).length, 2);
    assert.equal(calls.filter((key) => key.endsWith("-citation-repair-2")).length, 2);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("planning repairs model criteria that substitute an unverified official rubric", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-rubric-repair-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    const created = store.create({ id: "wf-rubric-repair", idempotencyKey: "brief:rubric-repair", ownerId: "owner", guildId: "guild", title: "합성 기획", source: { kind: "brief", ref: "brief.md" }, now: 100 });
    const research = [
      "## 이설 독립 조사\n사용자 관점 자료 https://smartcity-ai.kr/notice https://www.smartcity.go.kr/ko/pages/nationalPilotCities https://smartcity-ai.kr/guideline",
      "## 구인윤 독립 조사\n운영 관점 자료 https://smartcity-ai.kr/notice https://www.smartcity.go.kr/ko/pages/nationalPilotCities https://smartcity-ai.kr/guideline",
    ].join("\n\n---\n\n");
    let workflow = { ...created, stage: "debate" as const,
      artifacts: [{ stage: "research" as const, ref: "research:test", digest: "test", text: research, createdAt: 101 }] };
    const expected = resolvePlanningRubric("", false).criteria;
    const substitute = [
      { name: "창의성·독창성", weight: 30 }, { name: "시민 체감도·필요성", weight: 30 },
      { name: "실현가능성", weight: 20 }, { name: "국가시범도시 적용성", weight: 20 },
    ];
    const markdown = [
      "독립 초안. 문제와 근거: 현재 업무의 불편은 확인이 필요하며 이용자별 차이를 검증한다.",
      "이해관계자 여정과 현행 업무 흐름을 기록하고, 현행·비AI·자동화 대안을 비교해 선택 이유를 제시한다.",
      "사용 시나리오와 작동 흐름, 검증 실험, 평가 지표를 작성한다. 운영 주체와 운영기관 책임은 확인 대기다.",
      "데이터 권한, 위험과 중단 기준을 분리한다. 미확인 사실과 가정을 표시한다.",
      "상대의 반론과 이견 처리, 출처 목록과 참고자료를 포함한다.",
      "https://smartcity-ai.kr/notice https://www.smartcity.go.kr/ko/pages/nationalPilotCities https://smartcity-ai.kr/guideline",
    ].join("\n\n");
    const calls: Array<{ key: string; persona: string }> = [];
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "합성 기획 가이드",
      codex: { request: async (request) => {
        calls.push({ key: request.requestKey, persona: request.persona });
        const scores = expected.map((item) => ({ ...item, score: 95, evidence: `근거 확인 ${item.name} https://smartcity-ai.kr/notice` }));
        if (request.requestKey.includes("-final-synthesis-")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: JSON.stringify({ planMarkdown: markdown, criteria: scores }) };
        }
        if (request.requestKey.includes("-final-approval-")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: finalApprovalOutput(request.text) };
        }
        if (request.requestKey.endsWith("-json-repair")) {
          const repaired = request.requestKey.includes("-review-")
            ? JSON.stringify({ criteria: scores, feedback: ["근거와 책임 조건을 유지한다."], blockingIssues: [] })
            : JSON.stringify({ planMarkdown: markdown, criteria: scores });
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: repaired };
        }
        if (request.requestKey.includes("-rubric-repair")) {
          const repaired = request.requestKey.includes("-review-")
            ? JSON.stringify({ criteria: scores, feedback: ["근거와 책임 조건을 유지한다."], blockingIssues: [] })
            : JSON.stringify({ planMarkdown: markdown, criteria: scores });
          const malformed = (request.persona === "guinyoon" && !request.requestKey.includes("-review-"))
            || (request.persona === "iseol" && request.requestKey.includes("-review-"));
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: malformed ? `${repaired}\"}` : repaired };
        }
        if (request.requestKey.includes("-revise-")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: JSON.stringify({ planMarkdown: markdown }) };
        }
        if (request.requestKey.includes("-draft-")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: JSON.stringify({ planMarkdown: markdown,
            criteria: substitute.map((item) => ({ ...item, score: 90, evidence: `공식 평가 ${item.name} https://smartcity-ai.kr/notice` })) }) };
        }
        if (request.requestKey.includes("-final-")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: JSON.stringify({
            criteria: scores, feedback: ["최종 근거 기준 확인"], blockingIssues: [],
          }) };
        }
        if (request.requestKey.includes("-review-") && !request.requestKey.includes("-review-0-")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: JSON.stringify({ feedback: [], blockingIssues: [] }) };
        }
        if (request.requestKey.includes("-review-0-")) {
          return { model: { slug: "gpt-6-luna", display_name: "fixture" }, text: JSON.stringify({
            criteria: substitute.map((item) => ({ ...item, score: 90, evidence: `상대 기획 검토 ${item.name} https://smartcity-ai.kr/notice` })),
            feedback: ["내부 기준을 사용해 검토한다."], blockingIssues: [],
          }) };
        }
        throw new Error(`unexpected_codex_request:${request.requestKey}`);
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });

    let result = await handlers.debate(workflow, new AbortController().signal);
    let steps = 1;
    while (result.nextStage === "debate" && steps < 10) {
      assert.ok(result.planningSession, "planning state is checkpointed between model phases");
      workflow = { ...workflow, planningSession: result.planningSession, version: workflow.version + 1 };
      result = await handlers.debate(workflow, new AbortController().signal);
      steps += 1;
    }
    assert.equal(result.nextStage, "plan_approval");
    assert.equal(result.planningQuality?.passed, true);
    assert.equal(result.planningQuality?.rubricKind, "internal");
    assert.equal(result.planningQuality?.rubricVerified, true);
    assert.equal(calls.filter((call) => /-rubric-repair(?:-\d+)?$/u.test(call.key)).length, 4);
    assert.equal(calls.filter((call) => call.key.endsWith("-json-repair")).length, 0,
      "a complete object with the observed wrapper tail is recovered without a syntax-repair call");
    assert.ok(result.outputText?.includes("창의성·독창성") === false);
    assert.ok(result.outputText?.includes("## 최종 통합 기획안"));
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("research output is published under each independently authenticated bot role", () => {
  const contributions = splitResearchByRole([
    "## 이설 독립 조사 · Codex gpt-6-luna\n\n사용자 여정 자료와 가설",
    "## 구인윤 독립 조사 · Codex gpt-6-luna\n\n기관 운영 자료와 가설",
  ].join("\n\n---\n\n"));
  assert.deepEqual(contributions, [
    { role: "iseol", text: "사용자 여정 자료와 가설" },
    { role: "guinyoon", text: "기관 운영 자료와 가설" },
  ]);
});

test("author and peer scores preserve the official contest weights and link scores to document citations", () => {
  const criteria = [
    { name: "창의성·독창성", weight: 30, description: "새롭고 독창적인 제안인지" },
    { name: "시민 체감도·필요성", weight: 30, description: "시민이 느끼는 필요성과 개선 정도" },
    { name: "실현가능성", weight: 20, description: "실행과 운영이 가능한지" },
    { name: "국가시범도시 적용성", weight: 20, description: "국가시범도시에 적용 가능한지" },
  ];
  const officialBlock = `\`\`\`json\n${JSON.stringify({ status: "verified", sourceUrl: "https://smartcity-ai.kr/notice", criteria })}\n\`\`\``;
  const research = `## 이설 독립 조사\nhttps://smartcity-ai.kr/notice\nOFFICIAL_RUBRIC_JSON\n${officialBlock}\nEND_OFFICIAL_RUBRIC_JSON\n\n---\n\n## 구인윤 독립 조사\nhttps://smartcity-ai.kr/notice\nOFFICIAL_RUBRIC_JSON\n${officialBlock}\nEND_OFFICIAL_RUBRIC_JSON`;
  const rubric = resolvePlanningRubric(research, true, "https://smartcity-ai.kr/notice");
  assert.equal(rubric.verified, true);
  assert.equal(rubric.criteria.reduce((sum, item) => sum + item.weight, 0), 100);
  const scored = criteria.map((item) => ({ ...item, score: 90, evidence: `원문 근거와 대응 ${item.name} https://smartcity-ai.kr/evidence` }));
  const planMarkdown = `완결 계획서\nhttps://smartcity-ai.kr/evidence\n`.repeat(10);
  const researchWithEvidence = research.replaceAll("END_OFFICIAL_RUBRIC_JSON", "END_OFFICIAL_RUBRIC_JSON\nhttps://smartcity-ai.kr/evidence");
  const author = parsePlanAuthorOutput(JSON.stringify({ planMarkdown, criteria: scored }), rubric.criteria, researchWithEvidence);
  assert.equal(author.criteria.length, 4);
  const naturalLongSlug = "https://publications.ri.cmu.edu/person-transfers-between-multiple-service-robots";
  const longSlugEvidence = criteria.map((item) => ({ ...item, score: 80,
    evidence: `${item.name} 근거 ${naturalLongSlug}` }));
  assert.equal(parsePlanAuthorOutput(JSON.stringify({ planMarkdown: `${planMarkdown}\n${naturalLongSlug}`, criteria: longSlugEvidence }),
    rubric.criteria, `${researchWithEvidence}\n${naturalLongSlug}`).criteria.length, 4);
  const peer = parsePeerPlanReview(JSON.stringify({ criteria: scored, feedback: ["현장 자료의 표본 범위를 본문에 더 명확히 밝혀라."], blockingIssues: [] }), rubric.criteria, planMarkdown, researchWithEvidence);
  assert.equal(peer.criteria.reduce((sum, item) => sum + item.score * item.weight, 0) / 100, 90);
  const nineFeedbackItems = Array.from({ length: 9 }, (_, index) => `검토 피드백 ${index + 1}`);
  const peerWithNineFeedbackItems = parsePeerPlanReview(JSON.stringify({ criteria: scored, feedback: nineFeedbackItems, blockingIssues: [] }),
    rubric.criteria, planMarkdown, researchWithEvidence);
  assert.equal(peerWithNineFeedbackItems.feedback.length, 9);
  const sourceWithEmptyTrackingParameter = "https://pf.sjwf.or.kr/board.es?act=view&bid=0002&list_no=1036&mid=a10301000000";
  const querySourceDocument = `${planMarkdown}\n${sourceWithEmptyTrackingParameter}`;
  const querySourceEvidence = criteria.map((item) => ({ ...item, score: 80,
    evidence: `${item.name} 기준에서 확인한 내용 ${sourceWithEmptyTrackingParameter}&tag=` }));
  const querySourceResearch = `${researchWithEvidence}\n${sourceWithEmptyTrackingParameter}`;
  assert.equal(parsePeerPlanReview(JSON.stringify({ criteria: querySourceEvidence, feedback: ["동일 출처 확인"], blockingIssues: [] }),
    rubric.criteria, querySourceDocument, querySourceResearch).criteria.length, 4);
  const busanSourceWithEmptySearchFields = "https://www.busan.go.kr/nbtnewsBU/1721444?curPage=&srchBeginDt=&srchEndDt=&srchKey=&srchText=";
  const busanSourceEvidence = criteria.map((item) => ({ ...item, score: 80,
    evidence: `${item.name} 기준에서 확인한 내용 ${busanSourceWithEmptySearchFields}` }));
  assert.equal(parsePeerPlanReview(JSON.stringify({ criteria: busanSourceEvidence, feedback: ["공식 부산 자료 확인"], blockingIssues: [] }),
    rubric.criteria, `${planMarkdown}\n${busanSourceWithEmptySearchFields}`, `${researchWithEvidence}\n${busanSourceWithEmptySearchFields}`).criteria.length, 4);
  const busanSourceWithPrivateSearchKey = busanSourceWithEmptySearchFields.replace("srchKey=", "srchKey=privatevalue");
  const privateBusanEvidence = busanSourceEvidence.map((item) => ({ ...item,
    evidence: item.evidence.replace(busanSourceWithEmptySearchFields, busanSourceWithPrivateSearchKey) }));
  assert.throws(() => parsePeerPlanReview(JSON.stringify({ criteria: privateBusanEvidence, feedback: ["민감 검색값 차단"], blockingIssues: [] }),
    rubric.criteria, `${planMarkdown}\n${busanSourceWithPrivateSearchKey}`, `${researchWithEvidence}\n${busanSourceWithPrivateSearchKey}`, false, true),
  /planning_rubric_source_missing/u);
  const unsupported = scored.map((item) => ({ ...item, evidence: "근거는 충분함 https://unrelated.test/source" }));
  assert.throws(() => parsePlanAuthorOutput(JSON.stringify({ planMarkdown, criteria: unsupported }), rubric.criteria, researchWithEvidence), /planning_rubric_source_missing/u);
  const iseolOnlyResearch = research.replace("END_OFFICIAL_RUBRIC_JSON", "END_OFFICIAL_RUBRIC_JSON\nhttps://smartcity-ai.kr/evidence");
  assert.equal(parsePlanAuthorOutput(JSON.stringify({ planMarkdown, criteria: scored }), rubric.criteria, iseolOnlyResearch).criteria.length, 4);
  assert.equal(parsePeerPlanReview(JSON.stringify({ criteria: scored, feedback: ["근거를 검토함"], blockingIssues: [] }), rubric.criteria, planMarkdown, iseolOnlyResearch).criteria.length, 4);
  const external = scored.map((item) => ({ ...item, evidence: "출처 표기 https://research.org/source" }));
  assert.throws(() => parsePlanAuthorOutput(JSON.stringify({ planMarkdown: planMarkdown + "\nhttps://research.org/source", criteria: external }), rubric.criteria, researchWithEvidence), /planning_rubric_source_missing/u);
  assert.equal(parsePlanAuthorOutput(JSON.stringify({ planMarkdown: planMarkdown + "\nhttps://research.org/source", criteria: external }), rubric.criteria, researchWithEvidence, true).criteria.length, 4);
  assert.equal(parsePeerPlanReview(JSON.stringify({ criteria: external, feedback: ["새로 확인한 자료"], blockingIssues: [] }), rubric.criteria,
    planMarkdown + "\nhttps://research.org/source", researchWithEvidence, true).criteria.length, 4);
  const peerOnlyExternal = scored.map((item) => ({ ...item, evidence: "상대 검토 중 새로 확인한 공개 근거 https://public-source.kr/report" }));
  assert.throws(() => parsePeerPlanReview(JSON.stringify({ criteria: peerOnlyExternal, feedback: ["새 근거"], blockingIssues: [] }),
    rubric.criteria, planMarkdown, researchWithEvidence), /planning_rubric_source_missing/u);
  assert.equal(parsePeerPlanReview(JSON.stringify({ criteria: peerOnlyExternal, feedback: ["새 근거"], blockingIssues: [] }),
    rubric.criteria, planMarkdown, researchWithEvidence, false, true).criteria.length, 4);
  const unsafePeerSource = peerOnlyExternal.map((item) => ({ ...item, evidence: "내부 URL https://127.0.0.1/private" }));
  assert.throws(() => parsePeerPlanReview(JSON.stringify({ criteria: unsafePeerSource, feedback: ["불가"], blockingIssues: [] }),
    rubric.criteria, planMarkdown, researchWithEvidence, false, true), /planning_rubric_source_missing/u);
  const privateSource = scored.map((item) => ({ ...item, evidence: "외부 확인 https://127.0.0.1/private" }));
  assert.throws(() => parsePlanAuthorOutput(JSON.stringify({ planMarkdown: planMarkdown + "\nhttps://127.0.0.1/private", criteria: privateSource }), rubric.criteria, researchWithEvidence + "\nhttps://127.0.0.1/private"), /planning_rubric_source_missing/u);
  for (const unsafeUrl of ["https://foo..com/source", "https://.foo.com/source", "https://foo_bar.com/source",
    "https://smartcity-ai.kr/reference?credential=hidden", "https://smartcity-ai.kr/#access_token=hidden",
    "https://smartcity-ai.kr/reference?apiKey=hidden", "https://smartcity-ai.kr/reference?sessionId=hidden",
    "https://smartcity-ai.kr/reference?x=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature",
    "https://smartcity-ai.kr/#x=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature",
    "https://smartcity-ai.kr/reference?x=ghp_123456789012345678901234567890123456",
    "https://smartcity-ai.kr/#x=ghp_123456789012345678901234567890123456",
    "https://smartcity-ai.kr/0123456789abcdef0123456789abcdef01234567"]) {
    const unsafe = scored.map((item) => ({ ...item, evidence: "공개 링크 " + unsafeUrl }));
    assert.throws(() => parsePlanAuthorOutput(JSON.stringify({ planMarkdown: planMarkdown + "\n" + unsafeUrl, criteria: unsafe }),
      rubric.criteria, researchWithEvidence + "\n" + unsafeUrl), /planning_rubric_source_missing/u, unsafeUrl);
  }
  assert.throws(() => parsePeerPlanReview(JSON.stringify({ criteria: scored.map((item) => ({ ...item, weight: 100 })), feedback: ["반례"], blockingIssues: [] }), rubric.criteria, planMarkdown), /planning_rubric_invalid|planning_score_rubric_mismatch/u);
  assert.throws(() => parsePlanAuthorOutput(JSON.stringify({ planMarkdown: "짧음", criteria: scored }), rubric.criteria), /planning_author_result_invalid/u);
  assert.equal(resolvePlanningRubric(research, true).verified, false);
  assert.equal(resolvePlanningRubric(research, true, "https://another-public-domain.kr/notice").verified, false);
  assert.equal(resolvePlanningRubric(research, true, "https://smartcity-ai.kr/untrusted-page").verified, false);
  const unsafeRubric = research.replaceAll("https://smartcity-ai.kr/notice", "https://foo..com/notice");
  assert.equal(resolvePlanningRubric(unsafeRubric, true, "https://foo..com/notice").verified, false);
});

test("official rubric URL inside its JSON block alone does not count as an independent citation", () => {
  const sourceUrl = "https://bageljam-campus.bagelcode.ai/snu-2027";
  const criteria = [
    { name: "문제 적합성", weight: 60, description: "공고가 제시한 문제와 제안의 적합성" },
    { name: "실현 가능성", weight: 40, description: "제안 범위의 구현 가능성" },
  ];
  const block = `OFFICIAL_RUBRIC_JSON\n${JSON.stringify({ status: "verified", sourceUrl, criteria })}\nEND_OFFICIAL_RUBRIC_JSON`;
  const jsonOnlyCitation = `## 이설 독립 조사\n${block}\n\n---\n\n## 구인윤 독립 조사\n${block}`;
  assert.equal(resolvePlanningRubric(jsonOnlyCitation, true, sourceUrl).verified, false);
  const narrativeCitations = jsonOnlyCitation.replaceAll(block, `${block}\n공식 원문 확인: ${sourceUrl}`);
  assert.equal(resolvePlanningRubric(narrativeCitations, true, sourceUrl).verified, true);
});

test("unverified internal rubric accepts explicit text evidence without pretending it is an official citation", () => {
  const criteria = [
    { name: "문제 적합성", weight: 50, description: "문제와 해결의 적합성" },
    { name: "실현 가능성", weight: 50, description: "제안된 범위의 현실성" },
  ];
  const planMarkdown = `가설로 표시한 문제와 검증 계획입니다.\n${"미확인 사실은 창작하지 않고 실험으로 확인합니다. ".repeat(8)}`;
  const scored = criteria.map((item) => ({ ...item, score: 60, evidence: "본문의 제안과 미확인 가정을 비교한 내부 보조 평가 근거" }));

  assert.equal(parsePlanAuthorOutput(JSON.stringify({ planMarkdown, criteria: scored }), criteria, "", false, false).criteria.length, 2);
  assert.equal(parsePeerPlanReview(JSON.stringify({ criteria: scored, feedback: ["실험 표본 기준을 명시함"], blockingIssues: [] }),
    criteria, planMarkdown, "", false, true, false).criteria.length, 2);
  const unsafeUrl = scored.map((item) => ({ ...item, evidence: "내부 근거 https://127.0.0.1/private" }));
  assert.throws(() => parsePlanAuthorOutput(JSON.stringify({ planMarkdown, criteria: unsafeUrl }), criteria, "", false, false),
    /planning_rubric_source_missing/u);
});

test("the same integrated final plan is presented to both bots for approval", () => {
  const integrated = "## 최종 통합 기획안\n\n하나의 제출안\n\n## 최종 동일 버전 상호 승인\n\n승인 요약";
  const contributions = splitPlanApprovalByRole(integrated);
  assert.deepEqual(contributions.map((item) => item.role), ["iseol", "guinyoon"]);
  assert.equal(contributions[0]!.text, contributions[1]!.text);
  assert.match(contributions[0]!.text, /하나의 제출안/u);
  assert.doesNotMatch(contributions[0]!.text, /최종 동일 버전 상호 승인/u);
});

test("recovers literal line breaks inside a Codex planMarkdown JSON string", () => {
  const criteria = [
    { name: "창의성·독창성", weight: 30, score: 80, evidence: "공식 원문 https://smartcity-ai.kr/notice" },
    { name: "시민 체감도·필요성", weight: 30, score: 80, evidence: "공식 원문 https://smartcity-ai.kr/notice" },
    { name: "실현가능성", weight: 20, score: 80, evidence: "공식 원문 https://smartcity-ai.kr/notice" },
    { name: "국가시범도시 적용성", weight: 20, score: 80, evidence: "공식 원문 https://smartcity-ai.kr/notice" },
  ];
  const expected = [
    "# 제출 초안",
    "표 행 | 실제 원문 줄바꿈",
    '문구에 "인용"과 \\경로도 포함',
    "공식 출처 https://smartcity-ai.kr/notice",
    "시민 여정과 검증 범위를 분리하고 모든 미확인 사항을 제출 전 점검한다. ".repeat(6),
  ].join("\n").trimEnd();
  const rawMarkdown = JSON.stringify(expected).slice(1, -1).replaceAll("\\\"", '"').replaceAll("\\n", "\n");
  const malformedJson = `{"planMarkdown":"${rawMarkdown}","criteria":${JSON.stringify(criteria)}} }\n\nToken usage (reported by Codex for this run): input 100 · output 50.`;

  assert.equal(parsePlanAuthorOutput(malformedJson, criteria.map(({ name, weight }) => ({ name, weight })),
    "## 이설 독립 조사\nhttps://smartcity-ai.kr/notice").planMarkdown, expected);
});

test("recovers raw Codex Markdown with the stray quote-brace suffix", () => {
  const expected = [
    "# 제출 초안",
    '사용자 문구에 "인용"이 있고 줄바꿈도 있습니다.',
    "공식 근거 https://smartcity-ai.kr/notice",
    "문제·대안·검증 계획을 구분한다. ".repeat(8),
  ].join("\n").trimEnd();
  const rawMarkdown = JSON.stringify(expected).slice(1, -1).replaceAll("\\\"", '"').replaceAll("\\n", "\n");
  const malformedJson = `{"planMarkdown":"${rawMarkdown}","criteria":[]}"}\n\nToken usage (reported by Codex for this run): input 100 · output 50.`;

  assert.equal(parsePlanAuthorOutput(malformedJson, [], "공식 자료 https://smartcity-ai.kr/notice").planMarkdown, expected);
});

test("an incomplete synthesis is sent back for targeted revision instead of stranding the workflow", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-synthesis-revision-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-synthesis-revision", idempotencyKey: "brief:synthesis-revision", ownerId: "owner", guildId: "guild", title: "완성도 보완", source: { kind: "brief", ref: "brief.md" }, now: 100 });
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 101);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 102);
    const rubric = resolvePlanningRubric("", false);
    const urls = ["https://smartcity-ai.kr/notice", "https://smartcity-ai.kr/apply", "https://smartcity-ai.kr/"];
    const plan = `${"사용자 문제와 대안, 실행 검증 범위를 기록한다. ".repeat(8)}${urls.join(" ")}`;
    const candidates = (["iseol", "guinyoon"] as const).map((role) => ({
      role, markdown: `${role} 독립안\n${plan}`,
      criteria: rubric.criteria.map(({ name, weight, description }) => ({ name, weight, description, score: 60, evidence: `근거 ${urls[0]}` })),
      selfScore: 60, peerScore: 60, feedback: [], requiredRevisions: [], optionalNotes: [], blockingIssues: [],
      repeatedBlockingIssues: [], repeatedFeedback: [],
    }));
    const session: ProjectWorkflowPlanningSession = { phase: "final_evaluation", rubric, candidates, revisionRounds: 0, reviewRound: 1, history: [] };
    const claim = store.claimNext("synthesis-test-worker", 103, 10_000)!;
    assert.equal(store.completeStep(workflow.id, claim.claimToken, claim.workflow.version, {
      nextStage: "debate", eventId: "wf-synthesis-revision:research:v1", outputRef: "research-checkpoint",
      outputDigest: digestProjectWorkflowPlanningSession(session), planningSession: session, now: 104,
    }), true);
    workflow = store.get(workflow.id)!;
    const researchText = `## 이설 독립 조사\n근거 ${urls.join(" ")}\n\n---\n\n## 구인윤 독립 조사\n독립 확인 ${urls.join(" ")}`;
    workflow = store.attachResearchEvidence(workflow.id, "owner", workflow.version, {
      ref: "research:dual", text: researchText, sha256: createHash("sha256").update(researchText).digest("hex"),
    }, 105);
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "# brief\n필요성과 실행 조건을 검토한다.",
      codex: { request: async (request) => {
        if (request.requestKey.includes("-final-synthesis-")) {
          return { model: { slug: "test", display_name: "test" }, text: JSON.stringify({ planMarkdown: "미완성 통합안. ".repeat(30) }) };
        }
        if (request.requestKey.includes("-final-")) {
          return { model: { slug: "test", display_name: "test" }, text: JSON.stringify({
            criteria: rubric.criteria.map(({ name, weight }) => ({ name, weight, score: 60, evidence: `근거 ${urls[0]}` })),
            feedback: ["검토 완료"], blockingIssues: [],
          }) };
        }
        throw new Error("unexpected_planning_request");
      } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
    });
    const worker = new ProjectWorkflowWorker(store, handlers, { workerId: "synthesis-revision-worker", leaseMs: 10_000, stepTimeoutMs: 2_000 });

    assert.deepEqual(await worker.processNext(106), { status: "completed", workflowId: workflow.id, stage: "debate" });
    const after = store.get(workflow.id)!;
    assert.equal(after.status, "running");
    assert.equal(after.stage, "debate");
    assert.equal(after.planningSession?.phase, "revise");
    assert.ok(after.planningSession?.candidates.find((candidate) => candidate.role === "iseol")?.requiredRevisions.length);
    assert.equal(after.lastErrorCode, undefined);

    const repeatedSession = structuredClone(after.planningSession!);
    repeatedSession.phase = "final_evaluation";
    const repeatedClaim = store.claimNext("synthesis-repeat-worker", 107, 10_000)!;
    assert.equal(store.completeStep(after.id, repeatedClaim.claimToken, repeatedClaim.workflow.version, {
      nextStage: "debate", eventId: "wf-synthesis-revision:repeat-final-evaluation:v1", outputRef: "repeat-checkpoint",
      outputDigest: digestProjectWorkflowPlanningSession(repeatedSession), planningSession: repeatedSession, now: 108,
    }), true);
    assert.equal((await worker.processNext(109)).status, "paused");
    const paused = store.get(workflow.id)!;
    assert.equal(paused.lastErrorCode, "planning_synthesis_gaps_repeated");
    assert.equal(paused.autoMode, false);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
