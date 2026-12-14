import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { scheduleCommand } from "../src/commands/schedule.js";
import { findScheduleEntries, formatScheduleEntry, scheduleCalendarEmbed, scheduleMonthControls, seoulMonthKey } from "../src/services/contest-schedule-discord.js";
import { SQLiteContestScheduleStore } from "../src/services/contest-schedule-store.js";

function withStore(run: (store: SQLiteContestScheduleStore) => void | Promise<void>): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "contest-schedule-"));
  const store = new SQLiteContestScheduleStore(join(directory, "schedule.sqlite"));
  return Promise.resolve().then(() => run(store)).finally(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
}

test("application schedule is idempotent and ordered by the next deadline", () => withStore((store) => {
  const base = { guildId: "guild", ownerId: "founder", url: "https://example.org", appliedAt: 1_800_000_000_000 };
  store.register({ ...base, contestId: "later", title: "늦은 행사", deadlineDate: "2027-01-20" });
  const first = store.register({ ...base, contestId: "soon", title: "곧 마감 행사", deadlineDate: "2026-12-14" });
  const duplicate = store.register({ ...base, contestId: "soon", title: "변경되지 않는 행사", deadlineDate: "2026-12-13" });

  assert.equal(store.list("guild").length, 2);
  assert.equal(duplicate.title, first.title);
  assert.equal(store.list("guild")[0]?.contestId, "soon");
  assert.equal(first.outcome, undefined);
  assert.match(formatScheduleEntry(first), /심사 결과: 아직 기록되지 않음/u);
}));

test("contest outcome is durable, owner-scoped, and requires public evidence for final results", () => withStore((store) => {
  const base = { guildId: "guild", contestId: "a", ownerId: "founder", title: "기록 행사", url: "https://example.org", appliedAt: 1_800_000_000_000 };
  store.register(base);

  assert.throws(() => store.setOutcome({ guildId: "guild", contestId: "a", ownerId: "founder", status: "awarded" }), /evidence_required/u);
  assert.throws(() => store.setOutcome({ guildId: "guild", contestId: "a", ownerId: "founder", status: "not_selected", evidenceUrl: "http://example.org/result" }), /invalid_evidence_url/u);
  assert.throws(() => store.setOutcome({ guildId: "guild", contestId: "a", ownerId: "founder", status: "not_selected", evidenceUrl: "https://user:secret@official.gov.kr/result" }), /invalid_evidence_url/u);
  const waiting = store.setOutcome({ guildId: "guild", contestId: "a", ownerId: "founder", status: "waiting" }, 1_800_000_000_050);
  assert.deepEqual(waiting.outcome, { status: "waiting", recordedAt: 1_800_000_000_050 });
  const result = store.setOutcome({ guildId: "guild", contestId: "a", ownerId: "founder", status: "awarded", evidenceUrl: "https://official.gov.kr/result" }, 1_800_000_000_100);
  assert.deepEqual(result.outcome, { status: "awarded", evidenceUrl: "https://official.gov.kr/result", recordedAt: 1_800_000_000_100 });
  assert.equal(store.get("guild", "a", "founder")?.outcome?.status, "awarded");
  assert.equal(store.get("guild", "a", "another-user"), null);
}));

test("submission remains owner-reported until a safe receipt link is recorded", () => withStore((store) => {
  store.register({ guildId: "guild", contestId: "a", ownerId: "founder", title: "기록 행사", url: "https://example.org", appliedAt: 1_800_000_000_000 });
  assert.equal(store.get("guild", "a", "founder")?.submission?.status, "owner_reported");
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?token=secret" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?email=person%40example.org" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?q=person%40example.org" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?ref=010-1234-5678" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?tel=02-1234-5678" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?telephone=031-123-4567" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?name=%ED%99%8D%EA%B8%B8%EB%8F%99" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt/01012345678" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt#owner=900101-1234567" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?id=person%2540example.org" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt#access_token=secret" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://localhost/receipt" }), /invalid_receipt_url/u);
  assert.throws(() => store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://127.0.0.1/receipt" }), /invalid_receipt_url/u);
  const result = store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?id=123#page=2" }, 1_800_000_000_100);
  assert.deepEqual(result.submission, { status: "receipt_linked", receiptUrl: "https://official.gov.kr/receipt?id=123#page=2", recordedAt: 1_800_000_000_100 });
  assert.equal(store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt/application/2026-123456?id=1234567890#page=2" }).submission?.status, "receipt_linked");
  assert.equal(store.setSubmissionReceipt({ guildId: "guild", contestId: "a", ownerId: "founder", receiptUrl: "https://official.gov.kr/receipt?contest_id=20261214" }).submission?.status, "receipt_linked");
}));

test("event lookup and the calendar show registered applications with month navigation", () => {
  const entry = { guildId: "guild", contestId: "a", ownerId: "founder", title: "국가시범도시 AI 공모전", url: "https://example.org/apply", deadlineDate: "2026-12-14", appliedAt: 1_800_000_000_000 };

  assert.equal(findScheduleEntries([entry], "시범도시 AI").length, 1);
  assert.match(formatScheduleEntry(entry), /마감 \*\*2026-12-14\*\*/u);
  const calendar = scheduleCalendarEmbed([entry], "2026-12", new Date("2026-12-11T03:00:00Z"), true);
  assert.match(calendar.data.title ?? "", /2026년 12월/u);
  assert.match(calendar.data.description ?? "", /12\/14 마감/u);
  assert.equal(calendar.data.footer?.text, "GUINYOON_SHARED_CONTEST_CALENDAR_V1");

  const rows = scheduleMonthControls("2026-12");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0]?.components.map((component) => component.data.custom_id), [
    "schedule:month:2026-11", "schedule:month:2026-12", "schedule:month:2027-01",
  ]);
});

test("shared calendar never exposes an owner's contest outcome or evidence link", () => {
  const privateEvidence = "https://example.org/private-result-reference";
  const entry = { guildId: "guild", contestId: "a", ownerId: "founder", title: "행사", url: "https://example.org/apply",
    deadlineDate: "2026-12-14", appliedAt: 1_800_000_000_000,
    outcome: { status: "awarded" as const, evidenceUrl: privateEvidence, recordedAt: 1_800_000_000_100 },
    submission: { status: "receipt_linked" as const, receiptUrl: "https://example.org/submission-receipt", recordedAt: 1_800_000_000_100 } };
  const publicPanel = scheduleCalendarEmbed([entry], "2026-12").data.description ?? "";
  assert.doesNotMatch(publicPanel, /awarded|수상|private-result-reference/u);
  assert.doesNotMatch(publicPanel, /접수|receipt/u);
  assert.doesNotMatch(publicPanel, /submission-receipt/u);
  assert.match(formatScheduleEntry(entry), /내가 기록한 결과: 수상/u);
  assert.match(formatScheduleEntry(entry), new RegExp(privateEvidence, "u"));
});

test("calendar month is calculated in Seoul time", () => {
  assert.equal(seoulMonthKey(new Date("2026-12-31T15:30:00.000Z")), "2027-01");
});

test("localized schedule command provides an optional Korean event-name field", () => {
  const command = scheduleCommand.toJSON();
  assert.equal(command.name_localizations?.ko, "일정");
  assert.equal(command.options?.[0]?.name_localizations?.ko, "행사이름");
  assert.ok(command.options?.some((option) => option.name === "result_status"));
});
