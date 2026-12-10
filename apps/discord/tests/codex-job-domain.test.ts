import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  CodexJobError,
  CodexJobService,
  InMemoryCodexJobStore,
  SQLiteCodexJobStore,
  createCodexJobCommandAdapter,
  type CodexExecutor,
  type CodexJobPrincipal,
} from "../src/services/codex-executor/domain.js";

const owner: CodexJobPrincipal = { subject: "owner:1", scopes: ["codex:run", "codex:read", "codex:cancel"] };
const request = { idempotencyKey: "request-0001", workspaceId: "career-on", action: "review", task: "Review the current change." };
const allowlist = { "career-on": ["review", "implement", "test"] as const, "portfolio-studio": ["review"] as const };

function service(executor?: CodexExecutor, store = new InMemoryCodexJobStore()) {
  let next = 0;
  return new CodexJobService({
    store, allowlist, executor,
    now: () => 1_000 + next++, createId: () => "codex-job-" + (++next),
  });
}

test("submission is scoped, validates allowlisted workspace/action, and is idempotent", () => {
  const jobs = service();
  const first = jobs.submit(owner, request);
  const replay = jobs.submit(owner, request);
  assert.equal(first.job.status, "queued");
  assert.equal(first.duplicate, false);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.job.id, first.job.id);
  assert.throws(() => jobs.submit(owner, { ...request, task: "different payload" }), (error: unknown) =>
    error instanceof CodexJobError && error.code === "idempotency_conflict");
  assert.throws(() => jobs.submit(owner, { ...request, idempotencyKey: "request-0002", workspaceId: "unlisted-workspace" }), /workspace_not_allowed/u);
  assert.throws(() => jobs.submit(owner, { ...request, idempotencyKey: "request-0003", action: "deploy" }));
  assert.throws(() => jobs.submit({ subject: "viewer", scopes: ["codex:read"] }, request), /insufficient_scope/u);
});

test("SQLite ledger persists state and deduplicates the same owner/key across connections", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-job-store-"));
  const databasePath = join(directory, "jobs.sqlite");
  context.after(() => rmSync(directory, { recursive: true, force: true }));

  const firstStore = new SQLiteCodexJobStore(databasePath);
  const firstService = service({
    execute: async ({ log }) => {
      log("fake execution persisted");
      return { outcome: "fake-only" };
    },
  }, firstStore);
  const created = firstService.submit(owner, request);
  assert.equal(created.duplicate, false);

  const secondStore = new SQLiteCodexJobStore(databasePath);
  const secondService = service(undefined, secondStore);
  const replay = secondService.submit(owner, request);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.job.id, created.job.id);
  assert.equal((await firstService.run(created.job.id)).status, "succeeded");
  assert.throws(() => secondService.submit(owner, { ...request, task: "different payload" }),
    (error: unknown) => error instanceof CodexJobError && error.code === "idempotency_conflict");

  firstStore.close();
  secondStore.close();
  const reopenedStore = new SQLiteCodexJobStore(databasePath);
  try {
    const reopenedService = service(undefined, reopenedStore);
    const restored = reopenedService.get(owner, created.job.id);
    assert.equal(restored.status, "succeeded");
    assert.equal(restored.task, request.task);
    assert.deepEqual(restored.result, { outcome: "fake-only" });
    assert.equal(restored.logs[0]?.text, "fake execution persisted");
    assert.equal(reopenedService.submit(owner, request).duplicate, true);
  } finally {
    reopenedStore.close();
  }
});

test("startup recovery closes persisted queued, running and cancelling jobs without replay", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-job-recovery-"));
  const databasePath = join(directory, "jobs.sqlite");
  context.after(() => rmSync(directory, { recursive: true, force: true }));

  const firstStore = new SQLiteCodexJobStore(databasePath);
  const firstService = service(undefined, firstStore);
  const running = firstService.submit(owner, request).job;
  const cancelling = firstService.submit(owner, { ...request, idempotencyKey: "request-0002" }).job;
  const queued = firstService.submit(owner, { ...request, idempotencyKey: "request-0003" }).job;
  running.status = "running";
  running.result = { partial: true };
  cancelling.status = "cancelling";
  firstStore.put(running);
  firstStore.put(cancelling);
  firstStore.close();

  const reopenedStore = new SQLiteCodexJobStore(databasePath);
  try {
    const reopenedService = service(undefined, reopenedStore);
    assert.equal(reopenedService.recoverInterruptedJobs(), 3);
    assert.equal(reopenedService.recoverInterruptedJobs(), 0);
    const recoveredRunning = reopenedService.get(owner, running.id);
    assert.equal(recoveredRunning.status, "failed");
    assert.equal(recoveredRunning.errorCode, "worker_interrupted_after_restart");
    assert.equal(recoveredRunning.result, undefined);
    const recoveredCancelling = reopenedService.get(owner, cancelling.id);
    assert.equal(recoveredCancelling.status, "cancelled");
    assert.equal(recoveredCancelling.errorCode, "cancelled_after_restart");
    const recoveredQueued = reopenedService.get(owner, queued.id);
    assert.equal(recoveredQueued.status, "cancelled");
    assert.equal(recoveredQueued.errorCode, "queued_not_resumed_after_restart");
  } finally {
    reopenedStore.close();
  }
});

test("atomic claim lets concurrent worker services execute one queued job at most once", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-job-claim-"));
  const databasePath = join(directory, "jobs.sqlite");
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  const fake: CodexExecutor = {
    execute: async () => {
      calls += 1;
      await gate;
      return { onlyOneRun: true };
    },
  };
  const firstStore = new SQLiteCodexJobStore(databasePath);
  const secondStore = new SQLiteCodexJobStore(databasePath);
  try {
    const firstService = service(fake, firstStore);
    const secondService = service(fake, secondStore);
    const queued = firstService.submit(owner, { ...request, idempotencyKey: "request-0004" }).job;
    const firstRun = firstService.run(queued.id);
    await assert.rejects(secondService.run(queued.id), /job_not_runnable/u);
    assert.equal(calls, 1);
    release();
    assert.equal((await firstRun).status, "succeeded");
    assert.equal(calls, 1);
  } finally {
    release();
    firstStore.close();
    secondStore.close();
  }
});

test("unconfigured executor fails closed and queued jobs can be cancelled by owner only", async () => {
  const jobs = service();
  const queued = jobs.submit(owner, request).job;
  await assert.rejects(jobs.run(queued.id), (error: unknown) => error instanceof CodexJobError && error.code === "job_not_runnable");
  assert.equal(jobs.get(owner, queued.id).status, "queued");
  assert.throws(() => jobs.get({ subject: "other", scopes: ["codex:read"] }, queued.id), /job_not_found/u);
  assert.throws(() => jobs.cancel({ subject: "other", scopes: ["codex:cancel"] }, queued.id), /job_not_found/u);
  assert.equal(jobs.cancel(owner, queued.id).status, "cancelled");
  await assert.rejects(jobs.run(queued.id), /job_not_runnable/u);
});

test("injected fake executor records a bounded result and bounded logs", async () => {
  const fake: CodexExecutor = {
    execute: async ({ log }) => {
      log("started");
      for (let index = 0; index < 120; index += 1) log("progress-" + index);
      log("x".repeat(10_000));
      return { summary: "fake result", files: ["src/example.ts"] };
    },
  };
  const jobs = service(fake);
  const queued = jobs.submit(owner, request).job;
  const completed = await jobs.run(queued.id);
  assert.equal(completed.status, "succeeded");
  assert.deepEqual(completed.result, { summary: "fake result", files: ["src/example.ts"] });
  assert.ok(completed.logs.length <= 100);
  assert.ok(completed.logs.some((entry) => entry.text === "[로그 생략: 저장 한도 초과]"));
  assert.ok(completed.logs.every((entry) => Buffer.byteLength(entry.text, "utf8") <= 2_000));
  await assert.rejects(jobs.run(queued.id), /job_not_runnable/u);
});

test("oversized result and executor errors become safe terminal states", async () => {
  const huge = service({ execute: async () => "x".repeat(40_000) });
  const hugeJob = huge.submit(owner, request).job;
  const tooLarge = await huge.run(hugeJob.id);
  assert.equal(tooLarge.status, "failed");
  assert.equal(tooLarge.errorCode, "result_too_large_or_invalid");
  assert.equal(tooLarge.result, undefined);

  const failed = service({ execute: async () => { throw new Error("sensitive stack or path"); } });
  const failedJob = failed.submit(owner, { ...request, idempotencyKey: "request-0002" }).job;
  const result = await failed.run(failedJob.id);
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "executor_failed");
  assert.equal(JSON.stringify(result).includes("sensitive stack"), false);
});

test("cancellation aborts the injected worker and prevents its result from being stored", async () => {
  let announceStarted!: () => void;
  const started = new Promise<void>((resolve) => { announceStarted = resolve; });
  const fake: CodexExecutor = {
    execute: async ({ signal }) => {
      announceStarted();
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) { reject(new Error("aborted")); return; }
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
      return { shouldNotStore: true };
    },
  };
  const jobs = service(fake);
  const queued = jobs.submit(owner, { ...request, idempotencyKey: "request-0003" }).job;
  const running = jobs.run(queued.id);
  await started;
  assert.equal(jobs.cancel(owner, queued.id).status, "cancelling");
  const completed = await running;
  assert.equal(completed.status, "cancelled");
  assert.equal(completed.result, undefined);
});

test("reads require owner scope and request fields reject arbitrary command/path inputs", () => {
  const jobs = service();
  const queued = jobs.submit(owner, request).job;
  assert.throws(() => jobs.get({ subject: owner.subject, scopes: [] }, queued.id), /insufficient_scope/u);
  assert.throws(() => jobs.submit(owner, { ...request, command: "arbitrary-process", directory: "private-folder" }), /Unrecognized key/u);
});

test("typed command adapter resolves caller identity and requires explicit workspace/action", () => {
  const jobs = service();
  const adapter = createCodexJobCommandAdapter(jobs, (userId) => userId === "discord-owner" ? owner : undefined);
  const submitted = adapter.submit({
    userId: "discord-owner", requestId: "discord-request-1", workspaceId: "career-on",
    action: "implement", task: "Update the selected feature.",
  });
  assert.equal(submitted.job.status, "queued");
  assert.equal(adapter.get({ userId: "discord-owner", jobId: submitted.job.id }).id, submitted.job.id);
  assert.throws(() => adapter.submit({
    userId: "unknown-user", requestId: "discord-request-2", workspaceId: "career-on",
    action: "review", task: "Review.",
  }), /invalid_principal/u);
  assert.throws(() => adapter.submit({
    userId: "discord-owner", requestId: "discord-request-3", workspaceId: "portfolio-studio",
    action: "implement", task: "Out of allowlist.",
  }), /action_not_allowed/u);
});
