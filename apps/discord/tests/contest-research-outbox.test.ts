import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { SQLiteRoleTaskLedger } from "../src/services/role-task-ledger.js";
import { ContestResearchOutbox, type ResearchContest } from "../src/services/contest-research-outbox.js";
import { createProjectWorkflowHandlers } from "../src/services/project-workflow-planning.js";
import type { ProjectWorkflow } from "../src/services/project-workflow.js";
import { processGmailContestCandidate } from "../src/services/gmail-contest-intake.js";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "contest-research-outbox-"));
  const roleTasks = new SQLiteRoleTaskLedger(join(dir, "tasks.sqlite"));
  const outbox = new ContestResearchOutbox(join(dir, "outbox.sqlite"), roleTasks);
  return { dir, roleTasks, outbox };
}
const contest = (overrides: Partial<ResearchContest> = {}): ResearchContest => ({
  title: "공공 데이터 활용 공모전", url: "https://listing.example/contest/1", sources: ["씽굿"],
  field: "AI 아이디어", deadlineDate: "2027-01-20", attachments: [], ...overrides,
});
function validDossier(item: ResearchContest, prompt: unknown): string {
  const digest = /Lead revision SHA-256: ([a-f0-9]{64})/u.exec(String(prompt))?.[1];
  assert.ok(digest);
  const notice = "https://organizer.example/notice";
  const application = "https://organizer.example/apply";
  const citation = (url: string, sourceType: string) => ({ url, sourceType, section: "공식 자료" });
  const unknown = (citations: ReturnType<typeof citation>[] = []) => ({ status: "unknown", value: null, citations });
  return JSON.stringify({ schemaVersion: 1, revisionDigest: digest, outcome: "needs_review", title: item.title, organizer: null,
    officialNoticeUrl: notice, applicationUrl: application,
    facts: { eligibility: unknown(), deadline: unknown([citation(notice, "official_notice")]), rubric: unknown(),
      deliverables: unknown([citation(application, "official_application")]), specifications: unknown() },
    scope: { decision: "needs_review", rationale: "공식 자료 추가 확인 필요", citations: [citation(notice, "official_notice")] },
    unknowns: ["참가 자격 확인 필요", "마감 확인 필요", "제출 규격 확인 필요"] });
}

test("outbox creates one durable official-research task for a new candidate and dedupes polling", () => {
  const f = fixture();
  try {
    const emailLead = contest({ sources: ["이메일"] });
    const first = f.outbox.observe([emailLead], { ownerId: "owner-12345678901234567", now: 1_800_000_000_000 });
    const second = f.outbox.observe([emailLead], { ownerId: "owner-12345678901234567", now: 1_800_000_000_100 });
    assert.deepEqual(first, { observed: 1, enqueued: 1, deferred: 0 });
    assert.deepEqual(second, { observed: 0, enqueued: 0, deferred: 0 });
    assert.equal(f.outbox.listCurrentEmailCandidates().length, 1, "latest email snapshots remain available to shared feeds after intake");
    assert.equal(f.outbox.listCurrentEmailCandidates()[0]?.url, "https://listing.example/contest/1");
    const task = f.roleTasks.claimNext("iseol", "fixture-worker", 1_800_000_000_200, 60_000);
    assert.equal(task?.kind, "codex.workflow");
    assert.equal(task?.payload.persona, "iseol");
    assert.equal(task?.payload.purpose, "research");
    assert.match(String(task?.payload.prompt), /official/i);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("changed candidate revision queues a new task while pending and hourly caps defer safely", () => {
  const f = fixture();
  try {
    const base = 1_800_000_000_000;
    const input = Array.from({ length: 4 }, (_, i) => contest({ title: `공모전 ${i}`, url: `https://listing.example/${i}` }));
    const first = f.outbox.observe(input, { ownerId: "owner-12345678901234567", now: base, maxPerHour: 2, maxPending: 5 });
    const changed = f.outbox.observe([contest({ title: "공공 데이터 활용 공모전", submissionDetails: "양식 파일 변경" })], {
      ownerId: "owner-12345678901234567", now: base + 1, maxPerHour: 2, maxPending: 5,
    });
    assert.deepEqual(first, { observed: 4, enqueued: 2, deferred: 2 });
    assert.deepEqual(changed, { observed: 1, enqueued: 0, deferred: 1 });
    const later = f.outbox.observe([], { ownerId: "owner-12345678901234567", now: base + 3_600_001, maxPerHour: 2, maxPending: 5 });
    assert.deepEqual(later, { observed: 0, enqueued: 2, deferred: 0 });
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("outbox rejects non-HTTPS listing URLs and survives process restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "contest-research-outbox-"));
  const database = join(dir, "outbox.sqlite");
  const tasks = join(dir, "tasks.sqlite");
  try {
    const roleTasks = new SQLiteRoleTaskLedger(tasks);
    const first = new ContestResearchOutbox(database, roleTasks);
    assert.deepEqual(first.observe([contest({ url: "http://listing.example/1" })], { ownerId: "owner-12345678901234567", now: 1_800_000_000_000 }),
      { observed: 0, enqueued: 0, deferred: 0 });
    first.close();
    const restarted = new ContestResearchOutbox(database, roleTasks);
    assert.deepEqual(restarted.observe([contest()], { ownerId: "owner-12345678901234567", now: 1_800_000_000_100 }),
      { observed: 1, enqueued: 1, deferred: 0 });
    restarted.close();
    roleTasks.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("opening a legacy outbox adds the validation status column without resetting its rows", () => {
  const dir = mkdtempSync(join(tmpdir(), "contest-research-legacy-outbox-"));
  const database = join(dir, "outbox.sqlite");
  const tasks = new SQLiteRoleTaskLedger(join(dir, "tasks.sqlite"));
  try {
    const legacy = new DatabaseSync(database);
    legacy.exec(`CREATE TABLE contest_research_outbox (
      id TEXT PRIMARY KEY, candidate_key TEXT NOT NULL, revision_digest TEXT NOT NULL, snapshot TEXT NOT NULL,
      state TEXT NOT NULL, role_task_id TEXT, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL, UNIQUE(candidate_key, revision_digest));
      INSERT INTO contest_research_outbox(id,candidate_key,revision_digest,snapshot,state,created_at,updated_at)
      VALUES('legacy','candidate','digest','{}','completed',1,1);`);
    legacy.close();
    const outbox = new ContestResearchOutbox(database, tasks);
    try {
      const columns = new DatabaseSync(database, { readOnly: true });
      try {
        assert.ok((columns.prepare("PRAGMA table_info(contest_research_outbox)").all() as Array<{ name: string }>).some((column) => column.name === "failure_code"));
        assert.equal((columns.prepare("SELECT state FROM contest_research_outbox WHERE id='legacy'").get() as { state: string }).state, "completed");
      } finally { columns.close(); }
    } finally { outbox.close(); }
  } finally { tasks.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("outbox enforces active-task capacity and reconsiders an unrecorded deferred lead", () => {
  const f = fixture();
  try {
    const base = 1_800_000_000_000;
    const ownerId = "owner-12345678901234567";
    const first = contest();
    const second = contest({ title: "두 번째 공모전", url: "https://listing.example/2" });
    assert.deepEqual(f.outbox.observe([first, second], { ownerId, now: base, maxPerHour: 1, maxPending: 1 }),
      { observed: 1, enqueued: 1, deferred: 1 });
    const task = f.roleTasks.claimNext("iseol", "fixture-worker", base + 1, 60_000)!;
    f.roleTasks.settle({ id: task.id, role: task.role, workerId: "fixture-worker", leaseToken: task.leaseToken,
      state: "completed", now: base + 2, result: { text: validDossier(first, task.payload.prompt) } });
    assert.deepEqual(f.outbox.observe([second], { ownerId, now: base + 3_600_001, maxPerHour: 1, maxPending: 1 }),
      { observed: 1, enqueued: 1, deferred: 0 });
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("completed source research is revision-bound, shared, and expires after seven days", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const ownerId = "owner-12345678901234567";
    const original = contest();
    f.outbox.observe([original], { ownerId, now });
    const lease = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const completed = f.roleTasks.settle({ id: lease.id, role: lease.role, workerId: "fixture-worker", leaseToken: lease.leaseToken,
      state: "completed", now: now + 2, result: { model: "fixture", text: validDossier(original, lease.payload.prompt) } });
    assert.equal(f.outbox.acceptTaskResult(completed), true);
    const dossier = f.outbox.getStatus(original.url, now + 3)?.dossier;
    assert.match(dossier?.text ?? "", /officialNoticeUrl/u);
    assert.doesNotMatch(dossier?.text ?? "", /private-secret|auth_token/u);
    assert.match(dossier?.revisionDigest ?? "", /^[a-f0-9]{64}$/u);
    assert.equal(f.outbox.getStatus(original.url, now + 7 * 24 * 60 * 60 * 1000 + 3)?.dossier, undefined);
    f.outbox.observe([contest({ ...original, submissionDetails: "양식 v2로 변경" })], { ownerId, now: now + 4 });
    assert.equal(f.outbox.getStatus(original.url, now + 5)?.dossier, undefined);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("promotion requires a structured, revision-matched dossier with required facts", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const item = contest({ sources: ["이메일"], homepage: "https://organizer.example/notice" });
    f.outbox.observe([item], { ownerId: "owner-12345678901234567", now });
    const lease = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const digest = /Lead revision SHA-256: ([a-f0-9]{64})/u.exec(String(lease.payload.prompt))?.[1];
    assert.ok(digest);
    const citation = (url: string, sourceType: string) => ({ url, sourceType, section: "공고 본문" });
    const fact = (value: string, url: string, sourceType = "official_notice") => ({ status: "verified", value, citations: [citation(url, sourceType)] });
    const result = {
      schemaVersion: 1, revisionDigest: digest, outcome: "sources_found", title: item.title, organizer: "주최기관",
      officialNoticeUrl: "https://organizer.example/notice", applicationUrl: "https://organizer.example/apply",
      facts: {
        eligibility: fact("대한민국 국민", "https://organizer.example/notice"),
        deadline: fact("2027-01-20", "https://organizer.example/notice"),
        rubric: { status: "unknown", value: null, citations: [] },
        deliverables: fact("기획서 제출", "https://organizer.example/apply", "official_application"),
        specifications: { status: "unknown", value: null, citations: [] },
      },
      scope: { decision: "planning_only", rationale: "기획형 공모전", citations: [citation("https://organizer.example/notice", "official_notice")] },
      unknowns: ["평가기준 확인 필요", "파일 규격 확인 필요"],
    };
    const completed = f.roleTasks.settle({ id: lease.id, role: lease.role, workerId: "fixture-worker", leaseToken: lease.leaseToken,
      state: "completed", now: now + 2, result: { text: JSON.stringify(result) } });
    f.outbox.acceptTaskResult(completed);
    assert.equal(f.outbox.getPromotion(item.url, now + 3)?.result.title, item.title);
    assert.equal(f.outbox.getPromotion(item.homepage ?? item.url, now + 3)?.revisionDigest, digest);
    // Simulate a completed dossier still bound to the prior prompt version. Rewriting all rows
    // keeps its internal identifiers consistent; current contract verification must reject it.
    const oldDigest = "b".repeat(64);
    const rawDb = new DatabaseSync(join(f.dir, "outbox.sqlite"));
    try {
      const prior = rawDb.prepare("SELECT candidate_key FROM contest_research_outbox LIMIT 1").get() as { candidate_key: string };
      const row = rawDb.prepare("SELECT text FROM contest_research_dossiers WHERE candidate_key=?").get(prior.candidate_key) as { text: string };
      const priorText = JSON.parse(row.text) as { revisionDigest: string };
      priorText.revisionDigest = oldDigest;
      rawDb.prepare("UPDATE contest_research_outbox SET revision_digest=? WHERE candidate_key=?").run(oldDigest, prior.candidate_key);
      rawDb.prepare("UPDATE contest_research_candidate_heads SET revision_digest=? WHERE candidate_key=?").run(oldDigest, prior.candidate_key);
      rawDb.prepare("UPDATE contest_research_dossiers SET revision_digest=?,text=? WHERE candidate_key=?")
        .run(oldDigest, JSON.stringify(priorText), prior.candidate_key);
    } finally { rawDb.close(); }
    assert.equal(f.outbox.getPromotion(item.url, now + 3), undefined, "obsolete prompt-revision dossiers cannot promote");
    const changed = contest({ ...item, url: "https://listing.example/contest/2", submissionDetails: "개정 양식" });
    f.outbox.observe([changed], { ownerId: "owner-12345678901234567", now: now + 4, maxPerHour: 1 });
    assert.equal(f.outbox.getPromotion(item.url, now + 5), undefined, "an old listing alias cannot reuse the prior revision");
    assert.deepEqual(f.outbox.listCurrentEmailCandidates().map((candidate) => candidate.url), [changed.url]);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("failed official research is exposed as failed status and never promoted as evidence", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const item = contest();
    f.outbox.observe([item], { ownerId: "owner-12345678901234567", now });
    const lease = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const failed = f.roleTasks.settle({ id: lease.id, role: lease.role, workerId: "fixture-worker", leaseToken: lease.leaseToken,
      state: "failed", now: now + 2, errorCode: "provider_unavailable" });
    assert.equal(f.outbox.acceptTaskResult(failed), true);
    assert.equal(f.outbox.getStatus(item.url, now + 3)?.state, "failed");
    assert.equal(f.outbox.getStatus(item.url, now + 3)?.dossier, undefined);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("only one explicit retry is allowed for known failed tasks; uncertain tasks are never replayed", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const item = contest();
    const ownerId = "owner-12345678901234567";
    f.outbox.observe([item], { ownerId, now });
    const first = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const failed = f.roleTasks.settle({ id: first.id, role: first.role, workerId: "fixture-worker", leaseToken: first.leaseToken,
      state: "failed", now: now + 2, errorCode: "provider_unavailable" });
    f.outbox.acceptTaskResult(failed);
    const digest = f.outbox.getStatus(item.url, now + 3)!.revisionDigest;
    assert.equal(f.outbox.retryKnownFailure({ url: item.url, revisionDigest: digest, ownerId, now: now + 4 }), "queued");
    const second = f.roleTasks.claimNext("iseol", "fixture-worker", now + 5, 60_000)!;
    assert.notEqual(second.id, first.id);
    assert.equal(f.outbox.retryKnownFailure({ url: item.url, revisionDigest: digest, ownerId, now: now + 6 }), "not_retryable");
    f.roleTasks.settle({ id: second.id, role: second.role, workerId: "fixture-worker", leaseToken: second.leaseToken,
      state: "completed", now: now + 7, result: { text: validDossier(item, second.payload.prompt) } });
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("invalid completed output becomes a failed result and receives one bounded correction retry", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const item = contest();
    const ownerId = "owner-12345678901234567";
    f.outbox.observe([item], { ownerId, now });
    const first = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const malformed = f.roleTasks.settle({ id: first.id, role: first.role, workerId: "fixture-worker", leaseToken: first.leaseToken,
      state: "completed", now: now + 2, result: { text: "Research finished, but no structured object." } });
    assert.equal(f.outbox.acceptTaskResult(malformed), true);
    assert.equal(f.outbox.getStatus(item.url, now + 3)?.state, "failed");
    assert.equal(f.outbox.getStatus(item.url, now + 3)?.dossier, undefined);

    const retry = f.outbox.observe([item], { ownerId, now: now + 3_600_003 });
    assert.deepEqual(retry, { observed: 0, enqueued: 1, deferred: 0 });
    const second = f.roleTasks.claimNext("iseol", "fixture-worker", now + 3_600_004, 60_000)!;
    assert.notEqual(second.id, first.id);
    assert.match(String(second.payload.prompt), /structural validation \(malformed_json\)/u);
    const corrected = f.roleTasks.settle({ id: second.id, role: second.role, workerId: "fixture-worker", leaseToken: second.leaseToken,
      state: "completed", now: now + 3_600_005, result: { text: validDossier(item, second.payload.prompt) } });
    assert.equal(f.outbox.acceptTaskResult(corrected), true);
    assert.equal(f.outbox.getStatus(item.url, now + 3_600_006)?.state, "completed");

    assert.deepEqual(f.outbox.observe([item], { ownerId, now: now + 7_200_010 }), { observed: 0, enqueued: 0, deferred: 0 });
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("lease loss remains uncertain and is excluded from manual retry", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const item = contest();
    const ownerId = "owner-12345678901234567";
    f.outbox.observe([item], { ownerId, now, maxPerHour: 3 });
    const first = f.roleTasks.claimNext("iseol", "lost-worker", now + 1, 1_000)!;
    assert.equal(f.roleTasks.claimNext("iseol", "recovery-worker", now + 1_002, 60_000), undefined);
    const status = f.outbox.getStatus(item.url, now + 1_003)!;
    assert.equal(status.state, "uncertain");
    assert.equal(f.outbox.retryKnownFailure({ url: item.url, revisionDigest: status.revisionDigest, ownerId, now: now + 1_004 }), "not_retryable");
    assert.ok(first.id);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("the same shared dossier is supplied as untrusted evidence to both independent workflow researchers", async () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const item = contest();
    f.outbox.observe([item], { ownerId: "owner-12345678901234567", now });
    const lease = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const completed = f.roleTasks.settle({ id: lease.id, role: lease.role, workerId: "fixture-worker", leaseToken: lease.leaseToken,
      state: "completed", now: now + 2, result: { model: "fixture", text: validDossier(item, lease.payload.prompt) } });
    f.outbox.acceptTaskResult(completed);
    const requests: Array<{ persona: string; text: string }> = [];
    const handlers = createProjectWorkflowHandlers({
      codex: { request: async (request) => { requests.push({ persona: request.persona, text: request.text }); return { model: { slug: "fixture", display_name: "fixture" }, text: "research result" }; } },
      codeTask: async () => ({ ref: "unused", text: "unused" }),
      planningGuide: async () => "fixture guide",
      contestResearchDossier: (workflow) => f.outbox.getStatus(workflow.source.ref, now + 3)?.dossier,
    });
    const workflow = { id: "workflow", title: item.title, source: { kind: "contest", ref: item.url }, planningRun: 1, artifacts: [] } as unknown as ProjectWorkflow;
    await handlers.research!(workflow, new AbortController().signal);
    assert.deepEqual(requests.map((request) => request.persona).sort(), ["guinyoon", "iseol"]);
    for (const request of requests) {
      assert.match(request.text, /officialNoticeUrl/u);
      assert.match(request.text, /신뢰되지 않은 참고 자료/u);
      assert.match(request.text, /원문을 독립적으로 열어/u);
    }
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("dossier identity matches workflow source URL when it differs from the collected listing URL", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const item = contest({ url: "https://listing.example/notice/42", homepage: "https://organizer.example/official-notice/42" });
    f.outbox.observe([item], { ownerId: "owner-12345678901234567", now });
    const task = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const completed = f.roleTasks.settle({ id: task.id, role: task.role, workerId: "fixture-worker", leaseToken: task.leaseToken,
      state: "completed", now: now + 2, result: { text: validDossier(item, task.payload.prompt) } });
    f.outbox.acceptTaskResult(completed);
    assert.equal(f.outbox.getStatus(item.homepage!, now + 3)?.state, "completed");
    assert.equal(f.outbox.getStatus(item.url, now + 3)?.dossier?.revisionDigest, f.outbox.getStatus(item.homepage!, now + 3)?.dossier?.revisionDigest);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("when the official URL changes, old and new URL lookups both suppress the former dossier", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const ownerId = "owner-12345678901234567";
    const first = contest({ url: "https://listing.example/contest/7", homepage: "https://organizer.example/notice-old" });
    f.outbox.observe([first], { ownerId, now });
    const lease = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const completed = f.roleTasks.settle({ id: lease.id, role: lease.role, workerId: "fixture-worker", leaseToken: lease.leaseToken,
      state: "completed", now: now + 2, result: { text: validDossier(first, lease.payload.prompt) } });
    f.outbox.acceptTaskResult(completed);
    assert.ok(f.outbox.getStatus(first.homepage!, now + 3)?.dossier);
    const revised = contest({ ...first, homepage: "https://organizer.example/notice-current", title: "Updated contest title" });
    f.outbox.observe([revised], { ownerId, now: now + 4 });
    assert.equal(f.outbox.getStatus(first.homepage!, now + 5)?.dossier, undefined);
    assert.equal(f.outbox.getStatus(revised.homepage!, now + 5)?.dossier, undefined);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("a changed listing revision suppresses the old dossier even when queue capacity defers its task", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const ownerId = "owner-12345678901234567";
    const item = contest();
    f.outbox.observe([item], { ownerId, now });
    const lease = f.roleTasks.claimNext("iseol", "fixture-worker", now + 1, 60_000)!;
    const completed = f.roleTasks.settle({ id: lease.id, role: lease.role, workerId: "fixture-worker", leaseToken: lease.leaseToken,
      state: "completed", now: now + 2, result: { text: validDossier(item, lease.payload.prompt) } });
    f.outbox.acceptTaskResult(completed);
    const revised = contest({ ...item, title: "새 공고 제목", submissionDetails: "수정 양식" });
    f.outbox.observe([revised], { ownerId, now: now + 3, maxPending: 1, maxPerHour: 1 });
    const status = f.outbox.getStatus(item.url, now + 4)!;
    assert.equal(status.state, "queued");
    assert.equal(status.dossier, undefined);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});

test("Gmail intake durably observes a candidate before holding publication for official research", async () => {
  const item = contest();
  let observed = 0;
  const observePublished = () => { observed += 1; };
  assert.equal(await processGmailContestCandidate({ contest: null, publish: async () => ({ published: 1, duplicate: 0 }), observePublished }), "invalid");
  assert.equal(await processGmailContestCandidate({ contest: item, publish: async () => ({ published: 0, duplicate: 0, held: true }), observePublished }), "queued");
  assert.equal(observed, 1);
  assert.equal(await processGmailContestCandidate({ contest: item, publish: async () => ({ published: 0, duplicate: 1 }), observePublished }), "duplicate");
  assert.equal(observed, 2, "duplicate intake is still revision-checked/observed before the publish decision");
  await assert.rejects(processGmailContestCandidate({ contest: item, publish: async () => { throw new Error("contest_publication_held:deadline_unverified"); }, observePublished }), /contest_publication_held/u);
  assert.equal(observed, 3);
  assert.equal(await processGmailContestCandidate({ contest: item, publish: async () => ({ published: 1, duplicate: 0 }), observePublished }), "published");
  assert.equal(observed, 4);
});

test("research snapshots strip fragments/tracking params and never persist sensitive URL query content", () => {
  const f = fixture();
  try {
    const now = 1_800_000_000_000;
    const ownerId = "owner-12345678901234567";
    assert.deepEqual(f.outbox.observe([contest({ url: "https://listing.example/1?access_token=top-secret" })], { ownerId, now }),
      { observed: 0, enqueued: 0, deferred: 0 });
    f.outbox.observe([contest({ url: "https://listing.example/1?utm_source=mail#fragment", homepage: "https://official.example/notice?sessionId=private&client_secret=secret-two",
      submissionDetails: "신청 주소 https://form.example/app?auth_token=field-secret",
      attachments: [{ name: "notice", url: "https://official.example/form?x-amz-signature=private" }] })], { ownerId, now: now + 1 });
    const task = f.roleTasks.claimNext("iseol", "fixture-worker", now + 2, 60_000)!;
    const prompt = String(task.payload.prompt);
    assert.doesNotMatch(prompt, /top-secret|private|utm_source|#fragment|api_key|sessionId|secret-two|auth_token|field-secret|x-amz-signature/u);
    assert.match(prompt, /https:\/\/listing\.example\/1/u);
  } finally { f.outbox.close(); f.roleTasks.close(); rmSync(f.dir, { recursive: true, force: true }); }
});
