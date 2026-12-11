import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProjectWorkflowHandlers, planningArtifactGaps } from "../src/services/project-workflow-planning.js";
import { splitResearchByRole } from "../src/services/project-workflow-discord-publisher.js";
import { SQLiteProjectWorkflowStore } from "../src/services/project-workflow.js";
import { ProjectWorkflowWorker } from "../src/services/project-workflow-worker.js";

test("workflow planning routes research, debate, code, and review entirely through Codex", async () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-planning-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    let workflow = store.create({ id: "wf-plan-1", idempotencyKey: "brief:plan-1", ownerId: "owner", guildId: "guild", title: "합성 해커톤", source: { kind: "brief", ref: "discord:file" }, now: 100 });
    const brief = "사용자 문제와 기능 범위";
    workflow = store.attachBrief(workflow.id, "owner", workflow.version, { filename: "brief.md", text: brief, sha256: createHash("sha256").update(brief).digest("hex") }, 101);
    workflow = store.setDiscordProject(workflow.id, "owner", workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, 102);
    workflow = store.setControlMessage(workflow.id, "owner", workflow.version, "control-message-1", 103);
    const codexCalls: Array<{ purpose: string; persona: string; requestKey: string; text: string }> = [];
    const codeCalls: string[] = [];
    const completePlan = [
      "최종 제안 요약: 시민 필요성과 공식 서비스 기준을 함께 반영한다.",
      "도입 희망 서비스 6-2 AI 기반 돌봄·취약계층 맞춤형 통합 케어 서비스, 적용 도시 세종.",
      "문제와 근거: 공식 공고의 돌봄 공백 진술은 공모 범위 FACT다. 지역별 실제 수요 크기는 미확인이다.",
      "대안 비교와 선정 이유: 현행 유지, 비AI 연락망, AI 위험신호 분류를 비교해 AI는 우선순위 보조에만 제한한다.",
      "사용 시나리오: 동의한 시민의 단말이 위험 신호를 감지하면 담당자가 확인하고 기존 복지 절차로 연결한다.",
      "이해관계자 여정과 현행 업무 흐름: 시민, 담당자, 운영기관을 구분하고 현행 전화·방문 절차와 병목을 적는다.",
      "평가 기준 창의성·시민 수요·실현 가능성·도시 적용성. 검증 계획: 합성 자료로 오탐률·누락률·담당자 처리 시간을 측정한다.",
      "접수 양식 제안 요약과 아이디어 시나리오, 실현 가능성, 영향, 참고 사례 항목에 맞춰 작성한다.",
      "기본정보, 도시 문제, AI 아이디어, 실현가능성, 기대효과, 참고자료와 AI 사용 표기 양식 각 항목을 작성한다. 글자수 제한은 접수 화면 재확인 대기다.",
      "G0 HOLD(접수 화면 글자수 확인 대기), G1 PASS(문제 근거), G2 HOLD(기존 사업 대조 추가), G3 HOLD(합성 자료 검증만 설계), G4 HOLD(오너 최종 확인 필요).",
      "운영 주체는 미확인 기관이며 실제 데이터 권한과 라이선스도 미확인이다. 위험과 중단 기준은 잘못된 경보의 사람 확인이다.",
      "반론 처리: 이설의 개인정보 지적은 수용해 AI 자동판단 대신 사람 확인으로 수정한다. 해결되지 않은 이견은 기록한다.",
      "미확인: 세종 내 기존 사업 중복. 가정: 참여자 동의와 안전한 검토 절차를 확보한다.",
      "출처: https://smartcity-ai.kr/notice https://smartcity-ai.kr/guideline https://www.smartcity.go.kr/ko/pages/nationalPilotCities",
    ].join("\n");
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "# 기획-v4.1 test guide\nG0, Double Diamond, STEP 1~8",
      codex: { request: async (request) => {
        codexCalls.push(request);
        return { model: { slug: "gpt-6-luna", display_name: "Codex gpt-6-luna" }, text: request.purpose === "review"
          ? `${JSON.stringify({ needsChanges: false, findings: [] })}\n\nToken usage (reported by Codex for this run): input 10 · output 5.`
          : request.requestKey === "debate-final-revision" ? completePlan
            : request.requestKey === "debate-4" ? "후보를 나중에 고른다."
              : `synthetic-${request.persona}-${codexCalls.length}` };
      } },
      codeTask: async ({ mode }) => { codeCalls.push(mode); return { ref: `codex:${mode}`, text: `synthetic ${mode} result` }; },
    });
    const worker = new ProjectWorkflowWorker(store, handlers, { workerId: "test-worker", leaseMs: 10_000, stepTimeoutMs: 2_000 });
    assert.equal((await worker.processNext(1_000)).status, "completed");
    workflow = store.get(workflow.id)!;
    assert.equal(workflow.stage, "debate");
    assert.match(codexCalls[0]!.text, /brief\.md/u);
    assert.equal((await worker.processNext(2_000)).status, "awaiting_owner");
    workflow = store.get(workflow.id)!;
    assert.deepEqual(codexCalls.map((call) => call.purpose), ["research", "research", "plan", "plan", "plan", "plan", "plan"]);
    assert.deepEqual(codexCalls.slice(0, 2).map((call) => call.persona).sort(), ["guinyoon", "iseol"]);
    assert.deepEqual(codexCalls.slice(2, 6).map((call) => call.persona), ["iseol", "guinyoon", "iseol", "guinyoon"]);
    assert.ok(codexCalls.slice(0, 2).every((call) => call.text.includes("동등하다")));
    assert.ok(codexCalls.slice(0, 2).every((call) => call.planningGuide?.includes("G0")));
    assert.ok(codexCalls[2]!.text.includes("첫 번째 동등 기획자"));
    assert.ok(codexCalls[3]!.text.includes("두 번째 동등 기획자"));
    assert.ok(!codexCalls[2]!.text.includes("## 1차 · 이설"));
    assert.ok(codexCalls[4]!.text.includes("양쪽 독립 초안"));
    assert.ok(codexCalls[5]!.text.includes("이설의 교차검토·재설계"));
    assert.ok(codexCalls[5]!.text.includes("반론별 수용/부분수용/기각"));
    assert.ok(codexCalls[0]!.text.includes("FACT/REPORTED/HYPOTHESIS/ASSUMPTION/UNKNOWN"));
    assert.equal(codexCalls[2]?.requestKey, "debate-1");
    assert.equal(codexCalls[3]?.requestKey, "debate-2");
    assert.equal(codexCalls[4]?.requestKey, "debate-3");
    assert.equal(codexCalls[5]?.requestKey, "debate-4");
    assert.equal(codexCalls.at(-1)?.requestKey, "debate-final-revision");
    assert.match(codexCalls.at(-1)!.text, /선택한 공식 서비스 번호·이름/u);
    assert.equal(workflow.artifacts?.filter((artifact) => artifact.stage === "debate").length, 1);
    assert.ok(workflow.planDigest);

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

test("planning artifact completeness rejects a placeholder and accepts a sourced contest plan", () => {
  assert.ok(planningArtifactGaps("후보 선정은 나중에 하고 자료가 필요하다.", true).length > 0);
  const complete = [
    "문제 근거와 선정 이유, 이해관계자 여정과 현행 업무 흐름, 대안 비교, 사용 시나리오, 검증 방법, 미확인 항목, 출처.",
    "공식 서비스 6-2 AI 기반 돌봄·취약계층 맞춤형 통합 케어 서비스, 세종.",
    "운영 주체와 책임은 미확인이다. 데이터 권한과 위험·중단 기준도 미확인으로 남긴다.",
    "창의성 시민 필요성 실현 가능성 도시 적용성, 접수 양식의 제안 요약. 두 독립 초안의 반론과 남은 이견을 기록한다.",
    "기본정보, 도시 문제, AI 아이디어, 실현가능성, 기대효과, 참고자료·AI 사용 표기.",
    "G0 HOLD, G1 PASS, G2 HOLD, G3 HOLD, G4 HOLD.",
    "https://smartcity-ai.kr/notice https://smartcity-ai.kr/guideline https://www.smartcity.go.kr/ko/pages/nationalPilotCities",
  ].join("\n");
  assert.deepEqual(planningArtifactGaps(complete, true), []);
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
