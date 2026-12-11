import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProjectWorkflowHandlers } from "../src/services/project-workflow-planning.js";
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
    const codexCalls: Array<{ purpose: string; persona: string; text: string }> = [];
    const codeCalls: string[] = [];
    const handlers = createProjectWorkflowHandlers({
      codex: { request: async (request) => {
        codexCalls.push(request);
        return { model: { slug: "gpt-6-luna", display_name: "Codex gpt-6-luna" }, text: request.purpose === "review"
          ? `${JSON.stringify({ needsChanges: false, findings: [] })}\n\nToken usage (reported by Codex for this run): input 10 · output 5.`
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
    assert.deepEqual(codexCalls.map((call) => call.purpose), ["research", "plan", "plan", "plan", "plan"]);
    assert.deepEqual(codexCalls.slice(1, 5).map((call) => call.persona), ["iseol", "guinyoon", "iseol", "guinyoon"]);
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
