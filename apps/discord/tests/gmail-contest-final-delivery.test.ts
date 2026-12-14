import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createGmailContestFinalDelivery, extractApprovedFinalPlan } from "../src/services/gmail-contest-final-delivery.js";
import type { ProjectWorkflow } from "../src/services/project-workflow.js";

function workflowFixture(): ProjectWorkflow {
  const digest = "a".repeat(64);
  return {
    id: "contest-123", title: "공모전 이름", ownerId: "owner", guildId: "guild", stage: "plan_approval", status: "awaiting_owner",
    version: 4, planVersion: "plan-a", planDigest: digest, approvedPlanDigest: null,
    artifacts: [{ stage: "plan_approval", digest, text: `## 최종 통합 기획안\n\n제출할 단일 제안서\n\n## 내부 평가 대응\n\n내부 점수표\n\n## 최종 동일 버전 상호 승인\n\n- SHA-256: ${digest}\n\n양쪽 승인`, createdAt: "2026-12-14T00:00:00Z" }],
    planningQuality: { passed: true, revisionRounds: 2, rubricKind: "official", rubricVerified: true,
      consensus: { planVersion: "plan-a", planDigest: digest, blockingIssues: [], approvals: [
        { role: "iseol", decision: "approve", blockers: [], rationale: "승인" },
        { role: "guinyoon", decision: "approve", blockers: [], rationale: "승인" },
      ] }, candidates: [
        { role: "iseol", selfScore: 70, peerScore: 70, blockingIssues: 0 },
        { role: "guinyoon", selfScore: 70, peerScore: 70, blockingIssues: 0 },
      ] },
  } as unknown as ProjectWorkflow;
}

test("only the exact dual-approved final plan is eligible for mail", () => {
  const workflow = workflowFixture();
  assert.equal(extractApprovedFinalPlan(workflow)?.markdown, "제출할 단일 제안서");
  const rejected = structuredClone(workflow);
  rejected.planningQuality!.consensus.approvals[1]!.decision = "revise";
  assert.equal(extractApprovedFinalPlan(rejected), null);
  assert.equal(extractApprovedFinalPlan({ ...workflow, planDigest: "b".repeat(64) }), null);
  const legacy = { ...workflow, planningQuality: { rubricKind: "official", rubricVerified: true, passed: true } } as unknown as ProjectWorkflow;
  assert.equal(extractApprovedFinalPlan(legacy), null);
});

test("mail is addressed to the owner, clearly marked as review, and sent once per approved digest", async () => {
  const directory = mkdtempSync(join(tmpdir(), "guinyoon-gmail-final-"));
  try {
    const stateFile = join(directory, "outbox.json");
    const sent: string[] = [];
    const delivery = createGmailContestFinalDelivery({ stateFile,
      gmail: { users: { getProfile: async () => ({ data: { emailAddress: "hello.guinyoon@gmail.com" } }),
        messages: { send: async (request: { requestBody: { raw: string } }) => { sent.push(request.requestBody.raw); return { data: { id: "message-1" } }; } } } } as never,
      now: () => new Date("2026-12-14T00:00:00.000Z") });
    const workflow = workflowFixture();
    assert.equal(await delivery(workflow), "sent");
    assert.equal(await delivery(workflow), "already-sent");
    assert.equal(sent.length, 1);
    const raw = Buffer.from(sent[0]!, "base64url").toString("utf8");
    assert.match(raw, /To: hello\.guinyoon@gmail\.com/u);
    assert.match(raw, /Subject: =\?UTF-8\?B\?/u);
    const body64 = raw.split("Content-Transfer-Encoding: base64\r\n\r\n")[1]?.split("\r\n--guinyoon-")[0];
    assert.ok(body64);
    assert.match(Buffer.from(body64!, "base64").toString("utf8"), /공식 접수와 혼동하지 마세요/u);
    assert.match(raw, /filename\*=UTF-8''/u);
    const attachment64 = raw.split("Content-Disposition: attachment; filename*=UTF-8''")[1]?.split("\r\n\r\n")[1]?.split("\r\n--guinyoon-")[0];
    assert.equal(Buffer.from(attachment64!, "base64").toString("utf8"), "제출할 단일 제안서");
    const payload = JSON.parse(readFileSync(stateFile, "utf8")) as Array<{ status: string; gmailMessageId: string }>;
    assert.deepEqual(payload.map(({ status, gmailMessageId }) => [status, gmailMessageId]), [["sent", "message-1"]]);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
