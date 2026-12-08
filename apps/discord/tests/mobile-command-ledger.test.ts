import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MobileCommandError, MobileCommandLedger, MobileCommandWorker, mobileCommandCatalog, type CommandPrincipal } from "../src/services/mobile-command-ledger.js";

const sharedCatalog = JSON.parse(readFileSync(new URL("../../../contracts/v1/commands/catalog.json", import.meta.url), "utf8")) as {
  commands: Array<{ name: string; scopes: string[]; confirmation: "none" | "required" }>;
};

const founder: CommandPrincipal = {
  subject: "owner-1", source: "discord",
  scopes: ["work:read", "team:read", "task:control", "command:approve", "factory:read", "factory:control", "opportunity:read", "review:read"],
};
const ledger = () => new MobileCommandLedger(":memory:", undefined, (() => { let id = 0; return () => `test-id-${++id}`; })());

test("모바일 실행 allowlist는 W-3 공통 명령 카탈로그의 scope·승인 정책을 그대로 따른다", () => {
  for (const definition of Object.values(mobileCommandCatalog)) {
    const shared = sharedCatalog.commands.find((command) => command.name === definition.name);
    assert.ok(shared, `${definition.name} is missing from shared command catalog`);
    assert.equal(shared.scopes[0], definition.scope, `${definition.name} scope drift`);
    assert.equal(shared.confirmation === "required", definition.requiresConfirmation, `${definition.name} confirmation drift`);
  }
});

test("Discord·포털 등 여러 입구에서 같은 멱등 키로 요청하면 한 작업을 공유한다", () => {
  const store = ledger();
  try {
    const first = store.submit(founder, { idempotencyKey: "same-intent-001", command: "company.status", payload: {} }, 1000);
    const fromPortal = store.submit({ ...founder, source: "portal" }, { idempotencyKey: "same-intent-001", command: "company.status", payload: {} }, 1100);
    assert.equal(first.id, fromPortal.id);
    assert.equal(fromPortal.createdAt, 1000);
    assert.throws(() => store.submit(founder, { idempotencyKey: "same-intent-001", command: "team.tasks", payload: { projectId: "project-1" } }, 1200), (error) => error instanceof MobileCommandError && error.code === "idempotency_key_reused");
  } finally { store.close(); }
});

test("공통 카탈로그 scope과 payload를 강제하고 공개 서버 연결 없이 명령을 큐에 넣는다", () => {
  const store = ledger();
  try {
    assert.throws(() => store.submit({ ...founder, scopes: ["work:read"] }, { idempotencyKey: "task-list-001", command: "team.tasks", payload: { projectId: "project-1" } }), /insufficient_scope/);
    assert.throws(() => store.submit(founder, { idempotencyKey: "bad-payload-001", command: "opportunity.search", payload: { state: "arbitrary" } }), /invalid_command_payload/);
    const entry = store.submit(founder, { idempotencyKey: "task-resume-001", command: "task.resume", payload: { taskId: "task-8", version: 4 } }, 5000);
    assert.equal(entry.status, "awaiting_confirmation");
    assert.equal(entry.targetId, "task-8");
    assert.equal(entry.targetVersion, 4);
  } finally { store.close(); }
});

test("위험 버튼은 정확한 카탈로그 버전의 오너 확인 전에는 배차되지 않는다", () => {
  const store = ledger();
  try {
    const pending = store.submit(founder, { idempotencyKey: "stop-task-0001", command: "task.stop", payload: { taskId: "task-9", version: 7 } }, 1000);
    assert.equal(pending.status, "awaiting_confirmation");
    assert.equal(store.claim("factory-worker", 1100), undefined);
    assert.throws(() => store.confirm(pending.id, founder, 2, 1200), /stale_command_version/);
    assert.throws(() => store.confirm(pending.id, { ...founder, subject: "other-user" }, 1, 1200), /owner_approval_required/);
    assert.equal(store.confirm(pending.id, { ...founder, source: "mcp" }, 1, 1200).status, "queued");
    const claimed = store.claim("factory-worker", 1300)!;
    assert.equal(claimed.status, "leased");
    assert.equal(claimed.targetVersion, 7);
    assert.equal(store.complete(claimed.id, "factory-worker", claimed.leaseToken!, { stopped: true }, 1400).status, "completed");
  } finally { store.close(); }
});

test("만료된 명령은 재접속 후에도 실행되지 않고 유효한 명령만 claim된다", () => {
  const store = ledger();
  try {
    const expired = store.submit(founder, { idempotencyKey: "expired-task-001", command: "task.resume", payload: { taskId: "task-1", version: 1 }, ttlMs: 1000 }, 1000);
    const fresh = store.submit(founder, { idempotencyKey: "fresh-task-0001", command: "task.resume", payload: { taskId: "task-2", version: 2 }, ttlMs: 10_000 }, 1000);
    store.confirm(fresh.id, founder, 1, 1100);
    const claim = store.claim("pc-1", 2000)!;
    assert.equal(claim.id, fresh.id);
    assert.equal(store.get(expired.id, founder)?.status, "expired");
  } finally { store.close(); }
});

test("lease 만료 시 재배차되고 이전 작업자의 늦은 완료는 거절한다", () => {
  const store = ledger();
  try {
    const command = store.submit(founder, { idempotencyKey: "lease-retry-0001", command: "task.resume", payload: { taskId: "task-3", version: 3 }, ttlMs: 10_000 }, 1000);
    assert.throws(() => store.get(command.id, { ...founder, subject: "other-user" }), /command_owner_mismatch/);
    store.confirm(command.id, founder, 1, 1050);
    const first = store.claim("pc-old", 1100, 1000)!;
    const second = store.claim("pc-new", 2100, 1000)!;
    assert.equal(second.id, command.id);
    assert.equal(second.attempts, 2);
    assert.notEqual(second.leaseToken, first.leaseToken);
    assert.throws(() => store.complete(command.id, "pc-old", first.leaseToken!, {}, 2200), /lease_mismatch/);
    assert.equal(store.fail(command.id, "pc-new", second.leaseToken!, "worker_error", 2200).status, "failed");
  } finally { store.close(); }
});

test("heartbeat로 PC online/offline을 표시하고 상태 정보를 제한한다", () => {
  const store = ledger();
  try {
    assert.equal(store.workerStatus("pc-main", 1000).online, false);
    store.heartbeat("pc-main", 1000, { activeWindows: 5, phase: "idle" });
    assert.equal(store.workerStatus("pc-main", 2000).online, true);
    assert.equal(store.workerStatus("pc-main", 40_000).online, false);
    assert.throws(() => store.heartbeat("pc-main", 1000, { dump: "x".repeat(3000) }), /worker_details_too_large/);
  } finally { store.close(); }
});

test("PC worker는 대상 버전을 다시 확인하고 오래된 버튼 작업을 실행하지 않는다", async () => {
  const store = ledger();
  try {
    const now = Date.now();
    const command = store.submit(founder, {
      idempotencyKey: "stale-target-001", command: "task.resume", payload: { taskId: "task-old", version: 6 },
    }, now);
    store.confirm(command.id, founder, 1, now + 1);
    let effects = 0;
    const worker = new MobileCommandWorker(store, { "task.resume": () => { effects += 1; return { resumed: true }; } }, () => 7);
    const result = await worker.processOne("pc-local");
    assert.deepEqual(result, { commandId: command.id, status: "failed" });
    assert.equal(effects, 0);
  } finally { store.close(); }
});

test("현재 대상 버전인 허용 명령만 PC worker handler에 전달된다", async () => {
  const store = ledger();
  try {
    const now = Date.now();
    const command = store.submit(founder, {
      idempotencyKey: "current-target-001", command: "task.resume", payload: { taskId: "task-current", version: 8 },
    }, now);
    store.confirm(command.id, founder, 1, now + 1);
    let effects = 0;
    const worker = new MobileCommandWorker(store, { "task.resume": (input) => { effects += 1; return { taskId: input.targetId, resumed: true }; } }, () => 8);
    const result = await worker.processOne("pc-local");
    assert.deepEqual(result, { commandId: command.id, status: "completed" });
    assert.equal(effects, 1);
  } finally { store.close(); }
});
