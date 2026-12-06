import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import {
  applyToRecruitment,
  closeRecruitment,
  createRecruitment,
  decideApplication,
  emptyRecruitState,
  forgetUser,
  leadView,
  ownApplications,
  parseDeadline,
  publicSummary,
  purgeGuild,
  RecruitError,
  sweepRecruitments,
  TeamRecruitStore,
  withdrawApplication,
  type IdSource,
  type RecruitState,
} from "../src/services/team-recruit.js";

// F-13 domain. Synthetic ids only (guild-a, lead-a, member-1...). No Discord, no network.
const NOW = Date.parse("2026-12-05T00:00:00Z");
const DAY = 86_400_000;
const workDir = mkdtempSync(join(tmpdir(), "team-recruit-"));
after(() => rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

function ids(): IdSource {
  let n = 0;
  return (prefix) => `${prefix}_${(++n).toString(16).padStart(12, "0")}`;
}

const base = {
  guildId: "guild-a",
  localProjectId: "proj-a",
  channelId: "channel-a",
  leadUserId: "lead-a",
  roles: "프론트엔드, 디자이너\n프론트엔드",
  skills: "React, Figma",
  deadline: "2026-12-20 18:00",
  slots: "2",
  backendProjectId: "PRJ-1",
};

function seeded(overrides: Partial<typeof base> = {}) {
  const nextId = ids();
  const created = createRecruitment(emptyRecruitState(), { ...base, ...overrides }, "verified", NOW, nextId);
  return { state: created.state, recruitment: created.result, nextId };
}

function code(fn: () => unknown): string {
  try { fn(); } catch (error) { if (error instanceof RecruitError) return error.code; throw error; }
  return "no-error";
}

test("create: roles are deduplicated, deadline is KST, input is validated", () => {
  const { recruitment } = seeded();
  assert.deepEqual(recruitment.roles, ["프론트엔드", "디자이너"]);
  assert.deepEqual(recruitment.skills, ["React", "Figma"]);
  assert.equal(recruitment.deadlineAt, "2026-12-20T09:00:00.000Z");
  assert.equal(recruitment.slots, 2);
  assert.equal(recruitment.backendVerification, "verified");
  assert.equal(parseDeadline("2026-12-20", NOW), "2026-12-20T14:59:59.000Z");
  for (const bad of ["2026-12-04", "2026-02-30", "2027-06-01", "내일", "2026-12-20 25:00"]) {
    assert.equal(code(() => parseDeadline(bad, NOW)), "invalid_input", bad);
  }
  assert.equal(code(() => seeded({ roles: " , " })), "invalid_input");
  assert.equal(code(() => seeded({ slots: "0" })), "invalid_input");
  assert.equal(code(() => seeded({ backendProjectId: "../etc" })), "invalid_input");
  assert.equal(code(() => seeded({ skills: "연락 sample@example.invalid" })), "personal_data");
  assert.equal(createRecruitment(emptyRecruitState(), { ...base, backendProjectId: "" }, "verified", NOW, ids()).result.backendVerification, "none");
});

test("apply: role must exist, lead cannot apply, note rejects contact data, re-apply updates", () => {
  const { state, recruitment, nextId } = seeded();
  const input = { guildId: "guild-a", recruitmentId: recruitment.id, userId: "member-1", role: "디자이너", note: "피그마 2년" };
  assert.equal(code(() => applyToRecruitment(state, { ...input, role: "백엔드" }, NOW, nextId)), "invalid_input");
  assert.equal(code(() => applyToRecruitment(state, { ...input, userId: "lead-a" }, NOW, nextId)), "lead_cannot_apply");
  assert.equal(code(() => applyToRecruitment(state, { ...input, note: "010-1234-5678로 연락" }, NOW, nextId)), "personal_data");
  assert.equal(code(() => applyToRecruitment(state, { ...input, guildId: "guild-b" }, NOW, nextId)), "not_found");
  assert.equal(code(() => applyToRecruitment(state, input, Date.parse(recruitment.deadlineAt), nextId)), "closed");
  const first = applyToRecruitment(state, input, NOW, nextId);
  assert.equal(first.result.updated, false);
  const again = applyToRecruitment(first.state, { ...input, role: "프론트엔드", note: "" }, NOW, nextId);
  assert.equal(again.result.updated, true);
  assert.equal(again.state.applications.length, 1);
  assert.equal(again.state.applications[0]!.note, null);
  assert.equal(again.state.applications[0]!.role, "프론트엔드");
});

test("decide: lead only, accept is idempotent, note erased, no double membership, full closes", () => {
  const { state: s0, recruitment, nextId } = seeded();
  let state: RecruitState = s0;
  for (const userId of ["member-1", "member-2", "member-3"]) {
    state = applyToRecruitment(state, { guildId: "guild-a", recruitmentId: recruitment.id, userId, role: "디자이너", note: "메모 " + userId }, NOW, nextId).state;
  }
  const [a1, a2, a3] = state.applications;
  const decide = (s: RecruitState, applicationId: string, decision: "accept" | "decline", actorUserId = "lead-a") =>
    decideApplication(s, { guildId: "guild-a", recruitmentId: recruitment.id, applicationId, actorUserId, decision, actorRef: "opaque:actor-1" }, NOW);

  assert.equal(code(() => decide(state, a1!.id, "accept", "member-2")), "not_lead");
  const accepted = decide(state, a1!.id, "accept");
  assert.equal(accepted.result.outcome, "accepted");
  assert.equal(accepted.result.application.note, null);
  assert.deepEqual(accepted.result.membership?.backendLink, { status: "needs_backend", actorRef: "opaque:actor-1" });
  state = accepted.state;
  const replay = decide(state, a1!.id, "accept");
  assert.equal(replay.result.outcome, "already_accepted");
  assert.equal(replay.state, state, "replay must not change state");
  assert.equal(state.memberships.length, 1);
  assert.equal(code(() => decide(state, a1!.id, "decline")), "already_decided");

  const declined = decide(state, a2!.id, "decline");
  assert.equal(declined.result.application.note, null);
  state = declined.state;
  assert.equal(code(() => decide(state, a2!.id, "accept")), "already_decided");
  assert.equal(code(() => applyToRecruitment(state, { guildId: "guild-a", recruitmentId: recruitment.id, userId: "member-2", role: "디자이너" }, NOW, nextId)), "declined");

  const full = decide(state, a3!.id, "accept");
  assert.equal(full.result.closedAsFull, true);
  state = full.state;
  assert.equal(state.recruitments[0]!.status, "closed");
  assert.equal(state.recruitments[0]!.closedReason, "full");
  assert.deepEqual(publicSummary(state, state.recruitments[0]!), { applicants: 2, accepted: 2 });
});

test("membership is per project: a second recruitment cannot add the same member twice", () => {
  const { state: s0, recruitment, nextId } = seeded({ slots: "" });
  let state = applyToRecruitment(s0, { guildId: "guild-a", recruitmentId: recruitment.id, userId: "member-1", role: "디자이너" }, NOW, nextId).state;
  state = decideApplication(state, { guildId: "guild-a", recruitmentId: recruitment.id, applicationId: state.applications[0]!.id, actorUserId: "lead-a", decision: "accept" }, NOW).state;
  const second = createRecruitment(state, { ...base, slots: "" }, "verified", NOW, nextId);
  assert.equal(code(() => applyToRecruitment(second.state, { guildId: "guild-a", recruitmentId: second.result.id, userId: "member-1", role: "디자이너" }, NOW, nextId)), "already_member");
  assert.equal(state.memberships[0]!.backendLink.status, "needs_actor_binding");
});

test("withdraw deletes the own application and the membership it produced", () => {
  const { state: s0, recruitment, nextId } = seeded();
  let state = applyToRecruitment(s0, { guildId: "guild-a", recruitmentId: recruitment.id, userId: "member-1", role: "디자이너", note: "메모" }, NOW, nextId).state;
  state = decideApplication(state, { guildId: "guild-a", recruitmentId: recruitment.id, applicationId: state.applications[0]!.id, actorUserId: "lead-a", decision: "accept" }, NOW).state;
  assert.deepEqual(withdrawApplication(state, "guild-a", recruitment.id, "member-2").result, { removed: false, wasAccepted: false });
  const withdrawn = withdrawApplication(state, "guild-a", recruitment.id, "member-1");
  assert.deepEqual(withdrawn.result, { removed: true, wasAccepted: true });
  assert.equal(withdrawn.state.applications.length, 0);
  assert.equal(withdrawn.state.memberships.length, 0);
});

test("lead view is lead-only; own view never includes other applicants", () => {
  const { state: s0, recruitment, nextId } = seeded();
  let state = s0;
  for (const userId of ["member-1", "member-2"]) {
    state = applyToRecruitment(state, { guildId: "guild-a", recruitmentId: recruitment.id, userId, role: "디자이너", note: "비공개 " + userId }, NOW, nextId).state;
  }
  assert.equal(code(() => leadView(state, "guild-a", recruitment.id, "member-1")), "not_lead");
  assert.equal(leadView(state, "guild-a", recruitment.id, "lead-a").pending.length, 2);
  const own = ownApplications(state, "guild-a", "member-1");
  assert.equal(own.length, 1);
  assert.ok(!JSON.stringify(own).includes("member-2"));
});

test("deadline closes, lead close is lead-only, retention purges notes after 30 days", () => {
  const { state: s0, recruitment, nextId } = seeded();
  let state = applyToRecruitment(s0, { guildId: "guild-a", recruitmentId: recruitment.id, userId: "member-1", role: "디자이너", note: "메모" }, NOW, nextId).state;
  assert.equal(code(() => closeRecruitment(state, "guild-a", recruitment.id, "member-1", NOW)), "not_lead");
  const deadline = Date.parse(recruitment.deadlineAt);
  const before = sweepRecruitments(state, deadline - 1);
  assert.equal(before.result.closed.length, 0);
  const swept = sweepRecruitments(state, deadline);
  assert.equal(swept.result.closed.length, 1);
  state = swept.state;
  assert.equal(state.recruitments[0]!.closedReason, "deadline");
  assert.equal(code(() => applyToRecruitment(state, { guildId: "guild-a", recruitmentId: recruitment.id, userId: "member-2", role: "디자이너" }, deadline, nextId)), "closed");
  // Pending applicants can still be decided after the deadline.
  const decided = decideApplication(state, { guildId: "guild-a", recruitmentId: recruitment.id, applicationId: state.applications[0]!.id, actorUserId: "lead-a", decision: "accept" }, deadline + 1);
  state = decided.state;
  assert.equal(sweepRecruitments(state, deadline + 29 * DAY).result.purged, 0);
  const purged = sweepRecruitments(state, deadline + 30 * DAY);
  assert.equal(purged.result.purged, 1);
  assert.equal(purged.state.recruitments.length, 0);
  assert.equal(purged.state.applications.length, 0);
  assert.equal(purged.state.memberships.length, 1, "membership is project data and survives the purge");
  assert.ok(!JSON.stringify(purged.state).includes("메모"));
});

test("forget erases a person's applications, memberships and led recruitments; guild purge is scoped", () => {
  const { state: s0, recruitment, nextId } = seeded();
  let state = applyToRecruitment(s0, { guildId: "guild-a", recruitmentId: recruitment.id, userId: "member-1", role: "디자이너", note: "메모" }, NOW, nextId).state;
  state = createRecruitment(state, { ...base, guildId: "guild-b" }, "verified", NOW, nextId).state;
  const forgotten = forgetUser(state, "guild-a", "member-1");
  assert.deepEqual(forgotten.result, { applications: 1, memberships: 0, recruitments: 0 });
  const leadGone = forgetUser(state, "guild-a", "lead-a");
  assert.deepEqual(leadGone.result, { applications: 1, memberships: 0, recruitments: 1 });
  assert.equal(leadGone.state.recruitments.length, 1);
  assert.equal(leadGone.state.recruitments[0]!.guildId, "guild-b");
  const purged = purgeGuild(state, "guild-a");
  assert.equal(purged.result, 2);
  assert.ok(purged.state.recruitments.every((item) => item.guildId === "guild-b"));
});

test("store writes atomically, keeps state on replay and fails closed on a corrupt file", async () => {
  const path = join(workDir, "team-recruit.json");
  const store = new TeamRecruitStore(path);
  assert.deepEqual(await store.read(), emptyRecruitState());
  const nextId = ids();
  const created = await store.update((state) => createRecruitment(state, base, "unverified", NOW, nextId));
  assert.equal((await store.read()).recruitments[0]!.id, created.id);
  if (process.platform !== "win32") assert.equal(statSync(path).mode & 0o777, 0o600);
  const before = readFileSync(path, "utf8");
  await store.update((state) => closeRecruitment(state, "guild-a", created.id, "lead-a", NOW));
  await store.update((state) => closeRecruitment(state, "guild-a", created.id, "lead-a", NOW));
  assert.notEqual(readFileSync(path, "utf8"), before);
  writeFileSync(path, "{not json");
  await assert.rejects(() => store.read());
  await assert.rejects(() => store.update((state) => ({ state: emptyRecruitState(), result: null })));
  assert.equal(readFileSync(path, "utf8"), "{not json", "a corrupt file is never overwritten");
});
