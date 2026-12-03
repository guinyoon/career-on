import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { parseKstDateTime, resolveCalendarRange } from "../src/services/calendar/calendar-discord.js";
import {
  applyPreferenceUpdate,
  preferenceKey,
  UxPreferenceStore,
} from "../src/ux/preferences.js";
import {
  formatDuration,
  formatKstDateTime,
  formatKstRange,
  isPastStart,
  parseTimeChoiceValue,
  rememberableEventMinutes,
  timeInputHint,
  timePickerMenu,
  timeQuickChoices,
} from "../src/ux/time-picker.js";

// X-10: pure, clock-injected quick picks computed in Asia/Seoul. No network, no tokens.

/** KST wall clock → Date. */
function kst(text: string): Date {
  return new Date(`${text}+09:00`);
}

function summary(now: Date, remembered?: string) {
  return timeQuickChoices(now, remembered).map((choice) => `${choice.kind}|${choice.label}|${choice.description}`);
}

const workDir = mkdtempSync(join(tmpdir(), "iseol-ux-time-"));
after(() => rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

test("Wednesday afternoon offers today, tomorrow, this Friday and next Monday in time order", () => {
  assert.deepEqual(summary(kst("2026-12-02T15:00:00")), [
    "today18|오늘 18:00|2026-12-02(수) 18:00",
    "tomorrow09|내일 09:00|2026-12-03(목) 09:00",
    "tomorrow18|내일 18:00|2026-12-03(목) 18:00",
    "friday18|이번 주 금요일 18:00|2026-12-04(금) 18:00",
    "nextmon09|다음 주 월요일 09:00|2026-12-07(월) 09:00",
    "custom|직접 입력|예: 내일 14:00 · 12/5 09:30 · 2026-12-05 14:00",
  ]);
});

test("Friday on Friday: today 18:00 covers today, so the Friday option points to next week", () => {
  assert.deepEqual(summary(kst("2026-12-04T15:00:00")), [
    "today18|오늘 18:00|2026-12-04(금) 18:00",
    "tomorrow09|내일 09:00|2026-12-05(토) 09:00",
    "tomorrow18|내일 18:00|2026-12-05(토) 18:00",
    "nextmon09|다음 주 월요일 09:00|2026-12-07(월) 09:00",
    "friday18|다음 주 금요일 18:00|2026-12-11(금) 18:00",
    "custom|직접 입력|예: 내일 14:00 · 12/5 09:30 · 2026-12-05 14:00",
  ]);
  // Friday evening: today 18:00 has passed and disappears.
  const evening = timeQuickChoices(kst("2026-12-04T19:30:00"));
  assert.equal(evening.some((choice) => choice.kind === "today18"), false);
  assert.equal(evening.find((choice) => choice.kind === "friday18")?.description, "2026-12-11(금) 18:00");
});

test("Thursday: tomorrow 18:00 and Friday 18:00 are the same minute and appear once", () => {
  const choices = timeQuickChoices(kst("2026-12-03T10:00:00"));
  assert.equal(choices.filter((choice) => choice.description === "2026-12-04(금) 18:00").length, 1);
  assert.equal(choices.some((choice) => choice.kind === "friday18"), false);
});

test("late night (01:30) still offers this morning and this evening", () => {
  assert.deepEqual(summary(kst("2026-12-03T01:30:00")).slice(0, 3), [
    "today09|오늘 09:00|2026-12-03(목) 09:00",
    "today18|오늘 18:00|2026-12-03(목) 18:00",
    "tomorrow09|내일 09:00|2026-12-04(금) 09:00",
  ]);
  // 23:30 the day before: no "today" options, tomorrow is computed in KST (UTC is still the same day).
  const lateEvening = timeQuickChoices(kst("2026-12-02T23:30:00"));
  assert.equal(lateEvening[0]?.description, "2026-12-03(목) 09:00");
  assert.equal(lateEvening.some((choice) => choice.kind.startsWith("today")), false);
});

test("month and year rollover: New Year's Eve evening", () => {
  assert.deepEqual(summary(kst("2026-12-31T20:00:00")), [
    "tomorrow09|내일 09:00|2027-01-01(금) 09:00",
    "tomorrow18|내일 18:00|2027-01-01(금) 18:00",
    "nextmon09|다음 주 월요일 09:00|2027-01-04(월) 09:00",
    "custom|직접 입력|예: 내일 14:00 · 12/5 09:30 · 2026-12-05 14:00",
  ]);
  const monthEnd = timeQuickChoices(kst("2026-11-30T10:00:00"));
  assert.equal(monthEnd.find((choice) => choice.kind === "tomorrow09")?.description, "2026-12-01(화) 09:00");
});

test("Sunday: next Monday 09:00 equals tomorrow 09:00, Friday is next week", () => {
  const choices = timeQuickChoices(kst("2026-12-06T10:00:00"));
  assert.equal(choices.some((choice) => choice.kind === "nextmon09"), false);
  assert.equal(choices.find((choice) => choice.kind === "friday18")?.label, "다음 주 금요일 18:00");
  const saturday = timeQuickChoices(kst("2026-12-05T10:00:00"));
  assert.equal(saturday.find((choice) => choice.kind === "friday18")?.description, "2026-12-11(금) 18:00");
});

test("remembered choice moves to the top and is marked; custom stays last", () => {
  const choices = timeQuickChoices(kst("2026-12-02T15:00:00"), "friday18");
  assert.equal(choices[0]?.kind, "friday18");
  assert.equal(choices[0]?.recent, true);
  assert.equal(choices.at(-1)?.kind, "custom");
  assert.equal(choices.filter((choice) => choice.recent).length, 1);

  // A remembered option that is not offered right now marks nothing.
  const evening = timeQuickChoices(kst("2026-12-02T20:00:00"), "today18");
  assert.equal(evening.some((choice) => choice.recent), false);

  const custom = timeQuickChoices(kst("2026-12-02T15:00:00"), "custom");
  assert.equal(custom.at(-1)?.recent, true);
});

test("choice values carry the absolute minute and round-trip through the existing parser", () => {
  const now = kst("2026-12-31T20:00:00");
  for (const choice of timeQuickChoices(now)) {
    const parsed = parseTimeChoiceValue(choice.value);
    assert.ok(parsed, choice.value);
    if (parsed.kind === "custom") continue;
    assert.equal(parsed.input, choice.input);
    // Picked after midnight, the value still means the same instant.
    const iso = parseKstDateTime(parsed.input, kst("2027-01-01T00:10:00"));
    assert.equal(formatKstDateTime(iso), choice.description);
  }
  assert.deepEqual(parseTimeChoiceValue("custom"), { kind: "custom" });
  assert.equal(parseTimeChoiceValue("q:evil:202612041800"), null);
  assert.equal(parseTimeChoiceValue("q:today18:2026"), null);
  assert.equal(parseTimeChoiceValue(""), null);
});

test("select menu has at most 25 options, labels the recent one and fits Discord limits", () => {
  const menu = timePickerMenu("calendar_time:add:p1", timeQuickChoices(kst("2026-12-02T15:00:00"), "tomorrow09"), "시작 시간 선택").toJSON();
  assert.equal(menu.custom_id, "calendar_time:add:p1");
  assert.ok(menu.options.length <= 25);
  assert.match(menu.placeholder ?? "", /최근: 내일 09:00/);
  assert.equal(menu.options[0]?.label, "⭐ 내일 09:00");
  assert.equal(menu.options.some((option) => option.default), false);
  for (const option of menu.options) {
    assert.ok(option.label.length <= 100 && option.value.length <= 100);
  }
});

test("formatting shows weekday, collapses same-day ranges and handles midnight crossing", () => {
  assert.equal(formatKstDateTime("2026-12-03T14:00:00+09:00"), "2026-12-03(목) 14:00");
  assert.equal(formatKstRange("2026-12-03T14:00:00+09:00", "2026-12-03T15:00:00+09:00"), "2026-12-03(목) 14:00 ~ 15:00");
  assert.equal(
    formatKstRange("2026-12-31T23:00:00+09:00", "2027-01-01T01:00:00+09:00"),
    "2026-12-31(목) 23:00 ~ 2027-01-01(금) 01:00",
  );
  assert.equal(formatDuration(60), "1시간");
  assert.equal(formatDuration(90), "1시간 30분");
  assert.equal(formatDuration(30), "30분");
  assert.equal(isPastStart("2026-12-02T10:00:00+09:00", kst("2026-12-02T15:00:00")), true);
  assert.equal(isPastStart("2026-12-02T18:00:00+09:00", kst("2026-12-02T15:00:00")), false);
});

test("unparseable input gets an example-rich hint that quotes what was typed", () => {
  const hint = timeInputHint({ start: "다음주 화요일 `3시`", end: "" }, "날짜 형식 오류", 90);
  assert.match(hint, /다음주 화요일 '3시'/);
  assert.match(hint, /내일 14:00/);
  assert.match(hint, /12\/5 09:30/);
  assert.match(hint, /2026-12-05 14:00/);
  assert.match(hint, /시작 \+ 1시간 30분/);
  assert.match(hint, /다시 입력/);
  assert.doesNotMatch(timeInputHint({ start: "x" }, "", 60, false), /종료는/);
});

test("default event length: blank end uses the remembered length, typed end is learned within bounds", () => {
  const now = kst("2026-09-01T15:00:00");
  assert.deepEqual(resolveCalendarRange("내일 14:00", "", now, 90), {
    start: "2026-09-02T14:00:00+09:00",
    end: "2026-09-02T15:30:00+09:00",
  });
  assert.equal(rememberableEventMinutes("2026-09-02T14:00:00+09:00", "2026-09-02T15:30:00+09:00"), 90);
  assert.equal(rememberableEventMinutes("2026-09-02T14:00:00+09:00", "2026-09-02T14:05:00+09:00"), null);
  assert.equal(rememberableEventMinutes("2026-09-02T14:00:00+09:00", "2026-09-03T14:00:00+09:00"), null);
});

test("preferences are per guild+user, survive reloads and ignore invalid ids", async () => {
  const path = join(workDir, "prefs-a", "ux-preferences.json");
  const store = new UxPreferenceStore(path, () => new Date("2026-12-02T00:00:00Z"));
  assert.equal(await store.get("guild1", "user1"), null);
  assert.equal(await store.remember("guild1", "user1", { timeChoice: { scope: "event", kind: "tomorrow18" } }), true);
  assert.equal(await store.remember("guild1", "user1", { eventMinutes: 90, issueSide: "backend" }), true);
  assert.equal(await store.remember("guild1", "user1", { timeChoice: { scope: "task", kind: "friday18" } }), true);

  const reloaded = new UxPreferenceStore(path);
  assert.deepEqual(await reloaded.get("guild1", "user1"), {
    timeChoice: { event: "tomorrow18", task: "friday18" },
    eventMinutes: 90,
    issueSide: "backend",
    updatedAt: "2026-12-02T00:00:00.000Z",
  });
  assert.equal(await reloaded.get("guild2", "user1"), null);
  assert.equal(await reloaded.get(null, "user1"), null);
  assert.equal(await store.remember("guild1", "../evil", { eventMinutes: 30 }), false);
  assert.equal(preferenceKey("guild1", "a:b"), null);

  // Out-of-range lengths are not stored.
  await store.remember("guild1", "user1", { eventMinutes: 5 });
  assert.equal((await reloaded.get("guild1", "user1"))?.eventMinutes, 90);
  assert.match(readFileSync(path, "utf8"), /"version": 1/);
});

test("preferences file is bounded and a corrupted file is treated as empty", async () => {
  let file = { version: 1 as const, entries: {} };
  for (let index = 0; index < 5; index += 1) {
    file = applyPreferenceUpdate(file, `guild1:user${index}`, { eventMinutes: 30 }, new Date(Date.UTC(2026, 0, 1 + index)), 3);
  }
  assert.deepEqual(Object.keys(file.entries).sort(), ["guild1:user2", "guild1:user3", "guild1:user4"]);

  const dir = join(workDir, "prefs-b");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "ux-preferences.json");
  writeFileSync(path, "{ not json");
  const store = new UxPreferenceStore(path);
  assert.equal(await store.get("guild1", "user1"), null);
  assert.equal(await store.remember("guild1", "user1", { issueSide: "frontend" }), true);
  assert.equal((await store.get("guild1", "user1"))?.issueSide, "frontend");

  writeFileSync(path, JSON.stringify({ entries: { "guild1:user1": { timeChoice: { event: "rm -rf" }, eventMinutes: "60", issueSide: "api" } } }));
  assert.deepEqual(await store.get("guild1", "user1"), { updatedAt: new Date(0).toISOString() });
});
