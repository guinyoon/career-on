import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProjectWorkflowHandlers, type ProjectWorkflowCodexRequest } from "../src/services/project-workflow-planning.js";
import { SQLiteContestScheduleStore } from "../src/services/contest-schedule-store.js";
import { formatScheduleEntry } from "../src/services/contest-schedule-discord.js";
import { createContestWorkflowSourceSnapshot } from "../src/services/contest-workflow-source.js";
import { contestPlanningRunKey, SQLiteProjectWorkflowStore, type ProjectWorkflow } from "../src/services/project-workflow.js";
import { ProjectWorkflowWorker } from "../src/services/project-workflow-worker.js";

test("synthetic contest snapshot runs through independent planning consensus and owner-reported receipt/outcome", async () => {
  const directory = mkdtempSync(join(tmpdir(), "contest-workflow-e2e-"));
  const workflows = new SQLiteProjectWorkflowStore(join(directory, "workflows.sqlite"));
  const schedule = new SQLiteContestScheduleStore(join(directory, "schedule.sqlite"));
  try {
    const intakeRecord = {
      id: "contest-synthetic-01", guildId: "guild-synthetic", channelId: "contest-feed",
      messageId: "intake-card", title: "지역 생활문제 아이디어 공모전",
      url: "https://contest.org/notice/42", homepage: "https://contest.org/apply/42",
      field: "지역 생활 서비스", target: "참가 자격 미확인", host: "가상 주최기관",
      period: "2027-01-01 ~ 2027-02-01", deadlineDate: "2027-02-01", status: "접수중",
      submissionDetails: "아이디어 제안서", attachments: [], voterIds: [], finalized: false,
      createdAt: "2026-12-15T00:00:00.000Z",
    } as const;
    const snapshot = createContestWorkflowSourceSnapshot(intakeRecord);
    assert.equal(snapshot.revisionKind, "intake_card_snapshot");
    assert.match(snapshot.sha256, /^[a-f0-9]{64}$/u);
    assert.match(snapshot.text, /intake_recorded_at/u);
    assert.match(snapshot.text, /https:\/\/contest\.org\/notice\/42/u);

    // Source revisions are card-fact snapshots; the aggregator's original-page revision is not carried by intake today.
    const baseKey = `contest:${intakeRecord.guildId}:${intakeRecord.id}`;
    const revisionKey = contestPlanningRunKey(baseKey, null, snapshot.sha256);
    assert.notEqual(revisionKey, baseKey, "the workflow idempotency key must bind to this exact intake snapshot");
    assert.equal(contestPlanningRunKey(baseKey, null,
      createContestWorkflowSourceSnapshot(intakeRecord).sha256), revisionKey, "replaying an identical snapshot must reuse the same revision key");
    const changedSnapshot = createContestWorkflowSourceSnapshot({ ...intakeRecord, status: "접수 종료" });
    assert.notEqual(contestPlanningRunKey(baseKey, null, changedSnapshot.sha256), revisionKey,
      "a changed intake snapshot must get a distinct workflow revision key");
    const legacyPrior = { status: "awaiting_owner", stage: "plan_approval", source: { sha256: snapshot.sha256 } } as ProjectWorkflow;
    assert.equal(contestPlanningRunKey(baseKey, legacyPrior, snapshot.sha256),
      `${baseKey}:quality-v1:source-${snapshot.sha256.slice(0, 16)}`,
      "a legacy unverified approval must remain audit history while the snapshot gets a consensus-required run");

    let workflow = workflows.create({
      id: "workflow-synthetic-contest", idempotencyKey: revisionKey,
      ownerId: "founder-synthetic", guildId: intakeRecord.guildId, title: intakeRecord.title,
      source: { kind: "contest", ref: intakeRecord.url, filename: snapshot.filename, sha256: snapshot.sha256 }, now: 1_000,
    });
    workflow = workflows.attachSourceContext(workflow.id, workflow.ownerId, workflow.version, {
      filename: snapshot.filename, text: snapshot.text, sha256: snapshot.sha256,
    }, 1_001);
    workflow = workflows.setDiscordProject(workflow.id, workflow.ownerId, workflow.version, "mock-category", {
      overview: "mock-overview", research: "mock-research", debate: "mock-discussion", planning: "mock-plan",
    }, 1_002);
    workflow = workflows.setControlMessage(workflow.id, workflow.ownerId, workflow.version, "mock-control", 1_003);

    const noticeUrl = intakeRecord.url;
    const researchSource = "https://public.org/research";
    const dataSource = "https://data.org/report";
    const rubricCriteria = [
      { name: "문제 적합성", weight: 50, description: "문제와 근거가 연결되는지" },
      { name: "실현 가능성", weight: 50, description: "운영·검증이 가능한지" },
    ];
    const rubricBlock = `OFFICIAL_RUBRIC_JSON\n\`\`\`json\n${JSON.stringify({ status: "verified", sourceUrl: noticeUrl, criteria: rubricCriteria })}\n\`\`\`\nEND_OFFICIAL_RUBRIC_JSON`;
    const researchPlan = [
      "## 공식 조사 요약 · synthetic provider fixture",
      `공식 공고는 합성 fixture에서만 확인했다고 가정한다: ${noticeUrl}`,
      `독립 참고 자료: ${researchSource} · 공개 데이터: ${dataSource}`,
      rubricBlock,
    ].join("\n\n");
    const planMarkdown = [
      "# 지역 생활문제 아이디어 제안",
      "## 기본 정보",
      `공식 공고·접수 양식: 자격은 확인 필요. ${noticeUrl}`,
      "지원 대상 자격 확인 필요. 마감 일정 확인 필요. 필수 제출물 확인 필요. 분량과 파일 규격 확인 필요.",
      "## 문제와 근거",
      `가상 지역 주민의 이동 정보 공백이라는 문제를 다룬다. 공고 근거 ${noticeUrl}; 공개 연구 ${researchSource}; 데이터 ${dataSource}. 실제 규모는 미확인이다.`,
      "## 이해관계자와 현행 여정",
      "주민, 담당자, 운영기관의 현재 문의·연결 여정을 구분한다.",
      "## 대안 비교와 선택 이유",
      "현행 유지, 비AI 안내, 사람 검토를 포함한 서비스 대안을 비교한다.",
      "## 사용 시나리오",
      "주민 요청을 담당자가 검토하고 기존 절차로 연결한다.",
      "## 운영 주체와 책임",
      "운영 주체와 실제 책임기관은 미확인이다.",
      "## 데이터 권한과 위험·중단 기준",
      "최소 데이터만 쓰고 오안내가 확인되면 자동 추천을 중단한다.",
      "## 검증 계획과 측정 방법",
      "합성 자료로 누락률과 담당자 처리 시간을 측정한다.",
      "## 반론과 이견 처리",
      "독립 초안의 접근 차이를 기록하고 근거가 확인될 때까지 미확인으로 둔다.",
      "## 출처",
      `${noticeUrl} ${researchSource} ${dataSource}`,
      "## 승인 게이트",
      "G0 — HOLD: 참가 자격·실제 접수 규격은 창업자 확인 대기.",
      "G1 — HOLD: 실제 이용자 문제 크기는 미확인.",
      "G2 — PASS: 합성 대안 비교를 완료했다.",
      "G3 — HOLD: 운영기관과 실증 승인 확인 대기.",
      "G4 — HOLD: 창업자 검토와 공식 제출은 수행하지 않았다.",
    ].join("\n\n");
    const criteria = rubricCriteria.map((criterion) => ({ ...criterion, score: 78,
      evidence: `기획 본문과 합성 조사 기록의 근거 ${noticeUrl}` }));
    const planOutput = JSON.stringify({ planMarkdown, criteria });
    const reviewOutput = JSON.stringify({ criteria, feedback: ["확인하지 못한 참가 조건은 미확인으로 표시되어 있다."], blockingIssues: [] });
    const constructiveReviewOutput = JSON.stringify({ requiredRevisions: [], optionalNotes: [], blockingIssues: [], findings: [], resolvedFindings: [] });
    const codexCalls: ProjectWorkflowCodexRequest[] = [];
    const publishedStates: string[] = [];
    const handlers = createProjectWorkflowHandlers({
      planningGuide: async () => "Synthetic contest workflow integration guide.",
      codex: { request: async (request) => {
        codexCalls.push(request);
        if (request.requestKey.startsWith("research-")) {
          return { model: { slug: "mock", display_name: "Injected Mock Provider" }, text: researchPlan };
        }
        if (request.requestKey.includes("-final-approval-")) {
          const binding = /고정 버전은 (plan-[a-f0-9]{16}), SHA-256은 ([a-f0-9]{64})다/u.exec(request.text);
          assert.ok(binding, "final approval request must bind the exact synthesized plan digest");
          return { model: { slug: "mock", display_name: "Injected Mock Provider" }, text: JSON.stringify({
            planVersion: binding[1], planDigest: binding[2], decision: "approve", blockers: [], rationale: "Synthetic fixture approval for the exact digest.",
          }) };
        }
        if (request.requestKey.includes("-final-synthesis-")) {
          return { model: { slug: "mock", display_name: "Injected Mock Provider" }, text: JSON.stringify({ planMarkdown }) };
        }
        if (request.requestKey.includes("-draft-")) {
          return { model: { slug: "mock", display_name: "Injected Mock Provider" }, text: planOutput };
        }
        if (request.requestKey.includes("-revise-")) {
          return { model: { slug: "mock", display_name: "Injected Mock Provider" }, text: JSON.stringify({ planMarkdown }) };
        }
        if (/-review-[1-9]\d*-/u.test(request.requestKey)) {
          return { model: { slug: "mock", display_name: "Injected Mock Provider" }, text: constructiveReviewOutput };
        }
        if (request.requestKey.includes("-review-") || request.requestKey.includes("-final-")) {
          return { model: { slug: "mock", display_name: "Injected Mock Provider" }, text: reviewOutput };
        }
        throw new Error(`unexpected_mock_request:${request.requestKey}`);
      } },
      codeTask: async () => { throw new Error("development_must_remain_behind_owner_gate"); },
    });
    const worker = new ProjectWorkflowWorker(workflows, handlers, {
      workerId: "mock-worker", leaseMs: 10_000, stepTimeoutMs: 2_000,
      onUpdate: async (updated) => { publishedStates.push(`${updated.stage}:${updated.status}`); },
    });

    let result = await worker.processNext(2_000);
    assert.equal(result.status, "completed");
    workflow = workflows.get(workflow.id)!;
    assert.equal(workflow.stage, "debate");
    assert.ok(workflow.artifacts?.some((artifact) => artifact.ref === `upload:${snapshot.filename}`
      && artifact.digest === snapshot.sha256), "intake snapshot must be durably attached before research");
    assert.ok(workflow.artifacts?.some((artifact) => artifact.stage === "research"
      && artifact.text.includes("## 이설 독립 조사") && artifact.text.includes("## 구인윤 독립 조사")));
    assert.deepEqual(codexCalls.filter((call) => call.requestKey.startsWith("research-")).map(({ persona }) => persona).sort(), ["guinyoon", "iseol"]);

    let steps = 0;
    do {
      result = await worker.processNext(3_000 + steps++);
      assert.ok(steps < 10, "planning should reach owner review without external calls");
    } while (result.status === "completed" && workflows.get(workflow.id)?.stage === "debate");
    assert.equal(result.status, "awaiting_owner", `${result.status}:${workflows.get(workflow.id)?.lastErrorCode}`);
    workflow = workflows.get(workflow.id)!;
    assert.equal(workflow.stage, "plan_approval");
    assert.equal(workflow.status, "awaiting_owner");
    assert.equal(workflow.planningQuality?.passed, true);
    assert.deepEqual(workflow.planningQuality?.consensus.approvals.map(({ role, decision }) => [role, decision]), [
      ["iseol", "approve"], ["guinyoon", "approve"],
    ]);
    assert.deepEqual(codexCalls.filter((call) => call.requestKey.includes("-draft-")).map(({ persona }) => persona).sort(), ["guinyoon", "iseol"]);
    assert.equal(codexCalls.filter((call) => call.requestKey.includes("-final-approval-")).length, 2);
    assert.equal(workflow.approvedPlanDigest, undefined, "bot consensus must pause for owner review, not equal owner approval");
    assert.ok(publishedStates.includes("plan_approval:awaiting_owner"), "mock Discord publisher observes the owner-review pause");

    const beforeSubmission = schedule.register({ guildId: workflow.guildId, contestId: intakeRecord.id,
      ownerId: workflow.ownerId, title: workflow.title, url: intakeRecord.homepage, deadlineDate: "2027-02-01", appliedAt: 4_000 });
    assert.equal(beforeSubmission.submission?.status, "owner_reported");
    assert.match(formatScheduleEntry(beforeSubmission), /심사 결과: 아직 기록되지 않음/u);
    const withReceipt = schedule.setSubmissionReceipt({ guildId: workflow.guildId, contestId: intakeRecord.id,
      ownerId: workflow.ownerId, receiptUrl: "https://contest.org/receipt?id=application-42" }, 4_100);
    assert.equal(withReceipt.submission?.status, "receipt_linked");
    const waiting = schedule.setOutcome({ guildId: workflow.guildId, contestId: intakeRecord.id,
      ownerId: workflow.ownerId, status: "waiting" }, 4_200);
    assert.equal(waiting.outcome?.status, "waiting");
    const finalOutcome = schedule.setOutcome({ guildId: workflow.guildId, contestId: intakeRecord.id,
      ownerId: workflow.ownerId, status: "awarded", evidenceUrl: "https://contest.org/results/42" }, 4_300);
    assert.deepEqual(finalOutcome.outcome, { status: "awarded", evidenceUrl: "https://contest.org/results/42", recordedAt: 4_300 });
    assert.equal(schedule.get(workflow.guildId, intakeRecord.id, "another-owner"), null);
    assert.doesNotMatch(formatScheduleEntry(finalOutcome), /공식 확인 완료/u,
      "receipt and outcome remain owner-reported, not system-verified");
  } finally {
    workflows.close();
    schedule.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
