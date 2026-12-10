import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DualBotDebate, DualBotDebateRunner, InMemoryDebateStore, SQLiteDebateStore } from "../src/services/dual-bot-debate.js";
import { DualBotDebateOwnerController } from "../src/services/dual-bot-debate-owner-controller.js";

function fixture() {
  let next = 0;
  const store = new InMemoryDebateStore();
  const service = new DualBotDebate(store, () => `debate-${++next}`);
  const session = service.start({
    subject: "모바일 작업 명령 검토",
    taskId: "task-1", ownerId: "owner-1", guildId: "guild-1", channelId: "channel-1",
    sourceMessageId: "owner-message-1", sourceRevision: "brief-v3",
    botUserIds: { iseol: "iseol-bot-1", guinyoon: "guinyoon-bot-1" }, maxRounds: 2,
  });
  let pendingEventId = session.pendingEventId;
  let messageNumber = 0;
  const turn = (overrides: Record<string, unknown> = {}) => ({
    eventId: pendingEventId, taskId: "task-1", guildId: "guild-1", channelId: "channel-1", sourceRevision: "brief-v3",
    messageId: `message-${++messageNumber}`, replyToMessageId: "owner-message-1", actor: "iseol",
    actorUserId: "iseol-bot-1", body: "근거가 있는 조사 제안입니다.", kind: "proposal", evidence: ["source:public-1"],
    ...overrides,
  });
  const append = (overrides: Record<string, unknown> = {}) => {
    const result = service.append(session.id, turn(overrides));
    if (result.accepted) pendingEventId = result.session.pendingEventId;
    return result;
  };
  return { service, store, session, turn, append };
}

test("두 봇은 지정된 계정·작업·채널·요청 메시지 문맥에서만 교대로 발언한다", () => {
  const { session, append } = fixture();
  assert.equal(append().accepted, true);
  const wrongSpeaker = append({ actor: "guinyoon", actorUserId: "someone-else" });
  assert.equal(wrongSpeaker.accepted, false);
  assert.equal(wrongSpeaker.reason, "bot_identity_mismatch");
  const wrongThread = append({ replyToMessageId: "other-message" });
  assert.equal(wrongThread.reason, "context_mismatch");
  const staleBrief = append({ sourceRevision: "brief-v2" });
  assert.equal(staleBrief.reason, "context_mismatch");
  const unissued = append({ eventId: "invented-event" });
  assert.equal(unissued.reason, "unissued_event");
  const guinyoon = append({ actor: "guinyoon", actorUserId: "guinyoon-bot-1", kind: "challenge", body: "MVP 범위가 큽니다." });
  assert.equal(guinyoon.accepted, true);
  assert.equal(guinyoon.session.nextActor, "iseol");
});

test("재전송은 한 번만 기록되고 작업 ID가 다른 이벤트는 거절한다", () => {
  const { service, session, turn } = fixture();
  const first = turn();
  const accepted = service.append(session.id, first);
  assert.equal(accepted.session.turns.length, 1);
  const retry = service.append(session.id, first);
  assert.equal(retry.accepted, true);
  assert.equal(retry.duplicate, true);
  assert.equal(retry.session.turns.length, 1);
  assert.equal(service.append(session.id, { ...first, body: "바뀐 내용" }).reason, "event_id_reused");
  assert.equal(service.append(session.id, { ...first, eventId: accepted.session.pendingEventId, taskId: "task-2" }).reason, "context_mismatch");
});

test("한 쪽이 반박하면 상대가 답하고, 반복 상한에서 오너 결정을 기다린다", () => {
  const { service, session, append } = fixture();
  append();
  append({ actor: "guinyoon", actorUserId: "guinyoon-bot-1", kind: "challenge", body: "범위가 큽니다." });
  append({ kind: "revision", body: "핵심 기능은 유지하고 부가 기능을 제외합니다." });
  const result = append({ actor: "guinyoon", actorUserId: "guinyoon-bot-1", kind: "review", body: "수정안은 현실적입니다." });
  assert.equal(result.session.status, "owner_decision");
  assert.equal(result.session.report?.ownerDecisionRequired, true);
  assert.throws(() => service.decide(session.id, "not-owner", "accept"), /owner_only/);
  const accepted = service.decide(session.id, "owner-1", "accept");
  assert.equal(accepted.status, "cancelled");
  assert.equal(accepted.decision?.value, "accept");
});

test("반복 논점은 자동 승인이 아니라 창업자 검토로 종료한다", () => {
  const { service, session, append } = fixture();
  append({ body: "같은 제안" });
  append({ actor: "guinyoon", actorUserId: "guinyoon-bot-1", kind: "challenge", body: "다른 의견" });
  append({ body: "같은 제안" });
  const end = append({ actor: "guinyoon", actorUserId: "guinyoon-bot-1", kind: "challenge", body: "다른 의견" });
  assert.equal(end.session.status, "owner_decision");
  assert.match(end.session.report?.conclusion ?? "", /반복/);
});

test("오너는 수정을 요청해 다시 토론할 수 있다", () => {
  const { service, session, append } = fixture();
  append();
  append({ actor: "guinyoon", actorUserId: "guinyoon-bot-1", kind: "challenge" });
  append({ kind: "revision" });
  const ready = append({ actor: "guinyoon", actorUserId: "guinyoon-bot-1", kind: "review" });
  const revised = service.decide(session.id, "owner-1", "revise", "비용 근거도 추가");
  assert.equal(ready.session.status, "owner_decision");
  assert.equal(revised.status, "active");
  assert.equal(revised.round, 0);
  assert.equal(revised.decision?.note, "비용 근거도 추가");
});

test("SQLite 저장소는 프로세스 재시작 뒤에도 토론 상태를 복구한다", () => {
  const dir = mkdtempSync(join(tmpdir(), "dual-bot-debate-"));
  const path = join(dir, "state.sqlite");
  try {
    const firstStore = new SQLiteDebateStore(path);
    const service = new DualBotDebate(firstStore, () => "persisted-id");
    const created = service.start({
      subject: "재시작 복구 검사",
      taskId: "task-persisted", ownerId: "owner-1", guildId: "guild-1", channelId: "channel-1",
      sourceMessageId: "message-root", sourceRevision: "brief-1",
      botUserIds: { iseol: "iseol-bot-1", guinyoon: "guinyoon-bot-1" },
    });
    const firstTurn = {
      eventId: created.pendingEventId, taskId: created.taskId, guildId: created.guildId,
      channelId: created.channelId, sourceRevision: created.sourceRevision,
      messageId: "message-first", replyToMessageId: created.sourceMessageId,
      actor: "iseol", actorUserId: "iseol-bot-1", kind: "proposal", body: "저장 확인 제안", evidence: [],
    };
    const accepted = service.append(created.id, firstTurn);
    assert.equal(accepted.accepted, true);
    firstStore.close();

    const reopened = new SQLiteDebateStore(path);
    assert.deepEqual(reopened.get(created.id), accepted.session);
    const retry = new DualBotDebate(reopened).append(created.id, firstTurn);
    assert.equal(retry.duplicate, true);
    assert.equal(retry.session.turns.length, 1);
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("서로 다른 에이전트 계정이 반박·수정·검토를 순차 수행해 오너 대기 보고서를 만든다", async () => {
  const { service, store, session } = fixture();
  const calls: string[] = [];
  const makeAgent = (role: "iseol" | "guinyoon", discordUserId: string, accountRef: string, drafts: unknown[]) => ({
    role,
    discordUserId,
    route: { provider: "openai", model: "gpt-default", accountRef },
    async generate(context: { subject: string; expectedKind: string }) {
      calls.push(`${role}:${context.expectedKind}`);
      assert.equal(context.subject, "모바일 작업 명령 검토");
      const draft = drafts.shift();
      if (!draft) throw new Error("mock_agent_draft_exhausted");
      return draft;
    },
  });
  const runner = new DualBotDebateRunner(store, service, {
    iseol: makeAgent("iseol", "iseol-bot-1", "iseol-gpt-account", [
      { kind: "proposal", body: "조사 흐름을 유지합니다.", evidence: ["public-source-1"] },
      { kind: "revision", body: "핵심 조사만 남기고 범위를 줄입니다." },
    ]),
    guinyoon: makeAgent("guinyoon", "guinyoon-bot-1", "guinyoon-gpt-account", [
      { kind: "challenge", body: "2주 MVP에 기능이 많습니다." },
      { kind: "review", body: "축소안은 2주 안에 가능합니다." },
    ]),
  });
  const result = await runner.runUntilOwnerDecision(session.id);
  assert.deepEqual(calls, ["iseol:proposal", "guinyoon:challenge", "iseol:revision", "guinyoon:review"]);
  assert.equal(result.status, "owner_decision");
  assert.equal(result.turns.length, 4);
  assert.throws(() => new DualBotDebateRunner(store, service, {
    iseol: makeAgent("iseol", "iseol-bot-1", "shared-account", []),
    guinyoon: makeAgent("guinyoon", "guinyoon-bot-1", "shared-account", []),
  }), /two_distinct_debate_agents_required/);
});

test("오너가 현재 차례의 수동 GPT 응답만 제출하고 오래된 이벤트는 거부한다", () => {
  const { service, store, session } = fixture();
  const controller = new DualBotDebateOwnerController(service, store, { iseol: "iseol-bot-1", guinyoon: "guinyoon-bot-1" }, ["owner-1"]);
  const first = controller.recordManualTurn("owner-1", session.id, session.pendingEventId, {
    kind: "proposal", body: "이설의 기록 근거 제안입니다.", evidence: ["공개 기록"], messageId: "manual-response-1",
  });
  assert.equal(first.session.turns[0]?.actor, "iseol");
  assert.equal(first.session.nextActor, "guinyoon");
  assert.throws(() => controller.recordManualTurn("owner-1", session.id, session.pendingEventId, {
    kind: "challenge", body: "오래된 응답", evidence: [], messageId: "manual-response-stale",
  }), /stale_debate_turn/);
  assert.throws(() => controller.recordManualTurn("intruder", session.id, first.session.pendingEventId, {
    kind: "challenge", body: "오너가 아닌 응답", evidence: [], messageId: "manual-response-intruder",
  }), /owner_only/);
});
