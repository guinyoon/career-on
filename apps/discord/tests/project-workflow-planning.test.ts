import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProjectWorkflowHandlers, planningArtifactGaps } from "../src/services/project-workflow-planning.js";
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
      "평가 기준 창의성·시민 수요·실현 가능성·도시 적용성. 검증 계획: 합성 자료로 오탐률·누락률·담당자 처리 시간을 측정한다.",
      "접수 양식 제안 요약과 아이디어 시나리오, 실현 가능성, 영향, 참고 사례 항목에 맞춰 작성한다.",
      "미확인: 실제 데이터 접근 권한, 기관 운영 주체, 세종 내 기존 사업 중복. 가정: 참여자 동의와 안전한 검토 절차를 확보한다.",
      "출처: https://smartcity-ai.kr/notice https://smartcity-ai.kr/guideline https://www.smartcity.go.kr/ko/pages/nationalPilotCities",
    ].join("\n");
    const handlers = createProjectWorkflowHandlers({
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
    assert.deepEqual(codexCalls.map((call) => call.purpose), ["research", "plan", "plan", "plan", "plan", "plan"]);
    assert.deepEqual(codexCalls.slice(1, 5).map((call) => call.persona), ["iseol", "guinyoon", "iseol", "guinyoon"]);
    assert.ok(codexCalls[0]!.text.includes("FACT/REPORTED/HYPOTHESIS/ASSUMPTION/UNKNOWN"));
    assert.equal(codexCalls.at(-2)?.requestKey, "debate-4");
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
    "문제 근거와 선정 이유, 대안 비교, 사용 시나리오, 검증 방법, 미확인 항목, 출처.",
    "공식 서비스 6-2 AI 기반 돌봄·취약계층 맞춤형 통합 케어 서비스, 세종.",
    "창의성 시민 필요성 실현 가능성 도시 적용성, 접수 양식의 제안 요약.",
    "https://smartcity-ai.kr/notice https://smartcity-ai.kr/guideline https://www.smartcity.go.kr/ko/pages/nationalPilotCities",
  ].join("\n");
  assert.deepEqual(planningArtifactGaps(complete, true), []);
});
