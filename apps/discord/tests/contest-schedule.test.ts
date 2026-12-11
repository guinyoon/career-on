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

test("calendar month is calculated in Seoul time", () => {
  assert.equal(seoulMonthKey(new Date("2026-12-31T15:30:00.000Z")), "2027-01");
});

test("localized schedule command provides an optional Korean event-name field", () => {
  const command = scheduleCommand.toJSON();
  assert.equal(command.name_localizations?.ko, "일정");
  assert.equal(command.options?.[0]?.name_localizations?.ko, "행사이름");
});
