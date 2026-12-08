import assert from "node:assert/strict";
import test from "node:test";
import { MobileOutboundRelay } from "../src/services/mobile-outbound-relay.js";

function response(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function queuedFetch(responses: Response[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const next = responses.shift();
    if (!next) throw new Error("fake_response_exhausted");
    return next;
  };
  return { calls, fetchImpl };
}

const job = {
  commandId: "remote-command-0001", leaseToken: "lease-token-for-test-0001",
  command: "task.resume", catalogVersion: 1,
  payload: { taskId: "task-1", version: 4 }, targetId: "task-1", targetVersion: 4,
  expiresAt: 20_000, ownerConfirmed: true,
};

test("PC relay는 heartbeat→claim→result를 HTTPS outbound 요청만으로 처리한다", async () => {
  const fake = queuedFetch([response(204), response(200, job), response(204)]);
  let effects = 0;
  const relay = new MobileOutboundRelay({
    baseUrl: "https://relay.example", bearerToken: "synthetic-token", workerId: "pc-main", now: () => 10_000, fetchImpl: fake.fetchImpl,
  }, { "task.resume": () => { effects += 1; return { resumed: true }; } }, () => 4);
  const result = await relay.tick();
  assert.deepEqual(result, { state: "completed", commandId: "remote-command-0001" });
  assert.equal(effects, 1);
  assert.equal(fake.calls.length, 3);
  assert.deepEqual(fake.calls.map((call) => new URL(call.url).pathname), [
    "/v1/remote/workers/pc-main/heartbeat",
    "/v1/remote/workers/pc-main/claim",
    "/v1/remote/commands/remote-command-0001/result",
  ]);
  for (const call of fake.calls) {
    assert.equal(new URL(call.url).protocol, "https:");
    assert.equal(call.init?.method, "POST");
    assert.equal(call.init?.redirect, "error");
    assert.equal(new Headers(call.init?.headers).get("authorization"), "Bearer synthetic-token");
  }
  const resultBody = JSON.parse(String(fake.calls[2]?.init?.body)) as { leaseToken: string; state: string; result: { resumed: boolean } };
  assert.equal(resultBody.leaseToken, job.leaseToken);
  assert.equal(resultBody.state, "completed");
  assert.deepEqual(resultBody.result, { resumed: true });
});

test("오래된 대상 버전은 local handler 전에 차단하고 relay 결과로 실패를 보낸다", async () => {
  const fake = queuedFetch([response(200, {}), response(200, job), response(200, {})]);
  let effects = 0;
  const relay = new MobileOutboundRelay({
    baseUrl: "https://relay.example", bearerToken: "synthetic-token", workerId: "pc-main", now: () => 10_000, fetchImpl: fake.fetchImpl,
  }, { "task.resume": () => { effects += 1; return { resumed: true }; } }, () => 5);
  assert.deepEqual(await relay.tick(), { state: "failed", commandId: job.commandId, code: "stale_target_version" });
  assert.equal(effects, 0);
  const ack = JSON.parse(String(fake.calls[2]?.init?.body)) as { state: string; errorCode: string };
  assert.equal(ack.state, "failed");
  assert.equal(ack.errorCode, "stale_target_version");
});

test("미확인 위험 명령·만료 명령은 실행하지 않는다", async () => {
  for (const invalid of [
    { ...job, ownerConfirmed: false },
    { ...job, expiresAt: 9_999 },
  ]) {
    const fake = queuedFetch([response(204), response(200, invalid), response(204)]);
    let effects = 0;
    const relay = new MobileOutboundRelay({
      baseUrl: "https://relay.example", bearerToken: "synthetic-token", workerId: "pc-main", now: () => 10_000, fetchImpl: fake.fetchImpl,
    }, { "task.resume": () => { effects += 1; return {}; } }, () => 4);
    const result = await relay.tick();
    assert.equal(effects, 0);
    assert.equal(result.state, invalid.expiresAt <= 10_000 ? "expired" : "failed");
  }
});

test("relay URL은 HTTPS만 허용하고 응답은 크기·JSON 형식을 검사한다", async () => {
  const fake = queuedFetch([]);
  assert.throws(() => new MobileOutboundRelay({ baseUrl: "http://relay.example", bearerToken: "synthetic-token", workerId: "pc-main", fetchImpl: fake.fetchImpl }, {}, () => undefined), /relay_requires_clean_https_url/);
  const oversized = new Response("x".repeat(32_769), { status: 200 });
  const relay = new MobileOutboundRelay({
    baseUrl: "https://relay.example", bearerToken: "synthetic-token", workerId: "pc-main", fetchImpl: queuedFetch([response(204), oversized]).fetchImpl,
  }, {}, () => undefined);
  await assert.rejects(relay.tick(), /relay_response_too_large/);
});

test("아무 명령이 없으면 idle을 반환하고 로컬 listener를 열지 않는다", async () => {
  const fake = queuedFetch([response(204), response(204)]);
  const relay = new MobileOutboundRelay({
    baseUrl: "https://relay.example", bearerToken: "synthetic-token", workerId: "pc-main", fetchImpl: fake.fetchImpl,
  }, {}, () => undefined);
  assert.deepEqual(await relay.tick(), { state: "idle" });
  assert.equal(fake.calls.length, 2);
});

test("relay worker loop waits while idle and shuts down promptly on abort", async () => {
  const fake = queuedFetch([response(204), response(204)]);
  const relay = new MobileOutboundRelay({
    baseUrl: "https://relay.example", bearerToken: "synthetic-token", workerId: "pc-main", fetchImpl: fake.fetchImpl,
  }, {}, () => undefined);
  const controller = new AbortController();
  const running = relay.run({ signal: controller.signal, idleDelayMs: 30_000 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  controller.abort();
  await running;
  assert.equal(fake.calls.length, 2);
});
