import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import type { StoredProject } from "../src/services/projects.js";

// X-10: calendar and task flows with stubbed discord.js interactions and a stub calendar.
// No network, no tokens: data/ and .env point at a temp folder before the modules are imported.
// Start the TS loader in the workspace before moving into temporary test data.
await import("../src/services/contest-time.js");
const workDir = mkdtempSync(join(tmpdir(), "iseol-ux-time-flows-"));
const originalCwd = process.cwd();
process.chdir(workDir);
process.env.DOTENV_CONFIG_PATH = join(workDir, "missing.env");
for (const name of ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "GITHUB_TOKEN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"]) {
  delete process.env[name];
}

const project: StoredProject = {
  id: "proj1",
  name: "Rain GJ",
  guildId: "guild1",
  categoryId: "category1",
  organization: "rain-gj",
  frontend: { owner: "rain-gj", repo: "frontend", url: "https://github.com/rain-gj/frontend" },
  backend: { owner: "rain-gj", repo: "backend", url: "https://github.com/rain-gj/backend" },
  calendarId: "calendar-1",
};
mkdirSync(join(workDir, "data"), { recursive: true });
writeFileSync(join(workDir, "data", "projects.json"), JSON.stringify([project]));

const calendar = await import("../src/services/calendar/calendar-discord.js");
const tasks = await import("../src/services/project-task-discord.js");

after(async () => {
  calendar.setCalendarServiceFactoryForTests();
  process.chdir(originalCwd);
  await rm(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

type Call = { method: string; payload: any };

function toJson(value: any): any {
  if (value && typeof value.toJSON === "function") return value.toJSON();
  if (Array.isArray(value)) return value.map(toJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJson(item)]));
  }
  return value;
}

function fakeInteraction(customId: string, options: { values?: string[]; fields?: Record<string, string>; userId?: string } = {}) {
  const calls: Call[] = [];
  const record = (method: string) => async (payload?: unknown) => {
    calls.push({ method, payload: toJson(payload) });
  };
  const interaction = {
    customId,
    guildId: "guild1",
    guild: null,
    user: { id: options.userId ?? "user1" },
    values: options.values ?? [],
    memberPermissions: null,
    fields: { getTextInputValue: (id: string) => options.fields?.[id] ?? "" },
    reply: record("reply"),
    showModal: record("showModal"),
    update: record("update"),
    deferReply: record("deferReply"),
    editReply: record("editReply"),
  };
  return { interaction: interaction as any, calls };
}

function modalInputs(modal: any): Record<string, { value?: string; required?: boolean; placeholder?: string }> {
  return Object.fromEntries(modal.components.flatMap((row: any) => row.components).map((input: any) => [
    input.custom_id,
    { value: input.value, required: input.required, placeholder: input.placeholder },
  ]));
}

function buttonIds(payload: any): string[] {
  return (payload.components ?? []).flatMap((row: any) => row.components).map((component: any) => component.custom_id);
}

type CalendarCall = { op: string; calendarId: string; eventId?: string; input?: any };
const calendarCalls: CalendarCall[] = [];
calendar.setCalendarServiceFactoryForTests(() => ({
  async createEvent(calendarId, input) {
    calendarCalls.push({ op: "create", calendarId, input });
    return { id: `event${calendarCalls.length}`, htmlLink: "" };
  },
  async updateEvent(calendarId, eventId, input) {
    calendarCalls.push({ op: "update", calendarId, eventId, input });
    return { id: eventId, htmlLink: "" };
  },
  async deleteEvent(calendarId, eventId) {
    calendarCalls.push({ op: "delete", calendarId, eventId });
  },
  async getEvent(_calendarId, eventId) {
    return {
      id: eventId,
      summary: "디자인 리뷰",
      start: { dateTime: "2099-03-02T14:00:00+09:00" },
      end: { dateTime: "2099-03-02T15:30:00+09:00" },
    };
  },
  async listEvents() {
    return [];
  },
}));

function readPrefs(): any {
  return JSON.parse(readFileSync(join(workDir, "data", "ux-preferences.json"), "utf8"));
}

test("일정 추가 button (old customId) now offers quick picks instead of an empty modal", async () => {
  const { interaction, calls } = fakeInteraction("calendar:add:proj1");
  assert.equal(await calendar.handleCalendarButton(interaction), true);
  assert.equal(calls[0]?.method, "reply");
  assert.equal(calls[0]?.payload.ephemeral, true);
  const menu = calls[0]?.payload.components[0].components[0];
  assert.equal(menu.custom_id, "calendar_time:add:proj1");
  assert.ok(menu.options.some((option: any) => option.label === "내일 09:00"));
  assert.equal(menu.options.at(-1).value, "custom");
});

test("picking a quick time opens the add modal with the start filled; 직접 입력 leaves it empty", async () => {
  const choice = calendar.calendarTimePickerPayload("add", "proj1", new Date())
    .components[0]!.toJSON().components[0]!;
  const tomorrow = (choice as any).options.find((option: any) => option.value.startsWith("q:tomorrow09:"));
  const { interaction, calls } = fakeInteraction("calendar_time:add:proj1", { values: [tomorrow.value] });
  assert.equal(await calendar.handleCalendarSelect(interaction), true);
  assert.equal(calls[0]?.method, "showModal");
  assert.equal(calls[0]?.payload.custom_id, "calendar_add_modal:proj1");
  const inputs = modalInputs(calls[0]?.payload);
  assert.match(inputs.start?.value ?? "", /^\d{4}-\d{2}-\d{2} 09:00$/);
  assert.equal(inputs.title?.value, undefined);
  assert.equal(inputs.end?.required, false);
  assert.equal(readPrefs().entries["guild1:user1"].timeChoice.event, "tomorrow09");

  // The remembered option comes first next time.
  const again = fakeInteraction("calendar:add:proj1");
  await calendar.handleCalendarButton(again.interaction);
  assert.equal(again.calls[0]?.payload.components[0].components[0].options[0].label, "⭐ 내일 09:00");

  const custom = fakeInteraction("calendar_time:add:proj1", { values: ["custom"] });
  await calendar.handleCalendarSelect(custom.interaction);
  assert.equal(modalInputs(custom.calls[0]?.payload).start?.value, undefined);
  assert.equal(readPrefs().entries["guild1:user1"].timeChoice.event, "custom");
});

test("free-text add writes once, shows how the time was read and offers 시간 수정", async () => {
  calendarCalls.length = 0;
  const { interaction, calls } = fakeInteraction("calendar_add_modal:proj1", {
    fields: { title: "스프린트 회고", start: "2099-03-05 14:00", end: "15:30" },
  });
  assert.equal(await calendar.handleCalendarModal(interaction), true);
  assert.equal(calendarCalls.length, 1);
  assert.deepEqual(calendarCalls[0], {
    op: "create",
    calendarId: "calendar-1",
    input: {
      summary: "스프린트 회고",
      start: "2099-03-05T14:00:00+09:00",
      end: "2099-03-05T15:30:00+09:00",
      metadata: { iseolProjectId: "proj1", source: "discord" },
    },
  });
  const reply = calls.find((call) => call.method === "editReply")?.payload;
  assert.match(reply.content, /2099-03-05\(목\) 14:00 ~ 15:30로 등록했어요/);
  const [fixId] = buttonIds(reply);
  assert.match(fixId ?? "", /^calendar_fix:[A-Za-z0-9]+$/);
  // The typed 90-minute length is remembered as the default.
  assert.equal(readPrefs().entries["guild1:user1"].eventMinutes, 90);

  // 시간 수정 → prefilled modal → only the time changes; summary and metadata stay.
  const fix = fakeInteraction(fixId!);
  await calendar.handleCalendarButton(fix.interaction);
  assert.equal(fix.calls[0]?.method, "showModal");
  const fixModal = fix.calls[0]?.payload;
  assert.equal(fixModal.custom_id, `calendar_fix_modal:${fixId!.split(":")[1]}`);
  assert.deepEqual(
    Object.fromEntries(Object.entries(modalInputs(fixModal)).map(([key, value]) => [key, value.value])),
    { start: "2099-03-05 14:00", end: "2099-03-05 15:30" },
  );
  assert.match(modalInputs(fixModal).end?.placeholder ?? "", /1시간 30분/);

  const submit = fakeInteraction(fixModal.custom_id, { fields: { start: "2099-03-06 10:00", end: "" } });
  await calendar.handleCalendarModal(submit.interaction);
  assert.deepEqual(calendarCalls[1], {
    op: "update",
    calendarId: "calendar-1",
    eventId: "event1",
    input: {
      start: "2099-03-06T10:00:00+09:00",
      end: "2099-03-06T11:30:00+09:00",
    },
  });
  assert.match(submit.calls.at(-1)?.payload.content, /2099-03-06\(금\) 10:00 ~ 11:30로 등록했어요/);

  const startOnly = fakeInteraction(fixModal.custom_id, {
    fields: { start: "2099-03-06 10:30", end: "2099-03-06 11:30" },
  });
  await calendar.handleCalendarModal(startOnly.interaction);
  assert.equal(readPrefs().entries["guild1:user1"].eventMinutes, 90);

});

test("unparseable start writes nothing and offers 다시 입력 with the typed values kept", async () => {
  calendarCalls.length = 0;
  const { interaction, calls } = fakeInteraction("calendar_add_modal:proj1", {
    fields: { title: "팀 회의", start: "다음주 화요일 3시", end: "" },
  });
  await calendar.handleCalendarModal(interaction);
  assert.equal(calendarCalls.length, 0);
  assert.equal(calls[0]?.method, "reply");
  assert.equal(calls[0]?.payload.ephemeral, true);
  assert.match(calls[0]?.payload.content, /다음주 화요일 3시/);
  assert.match(calls[0]?.payload.content, /내일 14:00/);
  const [retryId] = buttonIds(calls[0]?.payload);
  assert.match(retryId ?? "", /^calendar_retry:/);

  const retry = fakeInteraction(retryId!);
  await calendar.handleCalendarButton(retry.interaction);
  const modal = retry.calls[0]?.payload;
  assert.equal(modal.custom_id, "calendar_add_modal:proj1");
  assert.equal(modalInputs(modal).title?.value, "팀 회의");
  assert.equal(modalInputs(modal).start?.value, "다음주 화요일 3시");

  // End before start also comes back as a hint, not a generic error.
  const reversed = fakeInteraction("calendar_add_modal:proj1", {
    fields: { title: "팀 회의", start: "2099-03-05 14:00", end: "13:00" },
  });
  await calendar.handleCalendarModal(reversed.interaction);
  assert.match(reversed.calls[0]?.payload.content, /종료 시간은 시작 시간보다 뒤여야/);
  assert.equal(calendarCalls.length, 0);
});

test("expired fix and retry buttons answer instead of failing", async () => {
  for (const id of ["calendar_fix:doesnotexist", "calendar_retry:doesnotexist"]) {
    const { interaction, calls } = fakeInteraction(id);
    assert.equal(await calendar.handleCalendarButton(interaction), true);
    assert.equal(calls[0]?.method, "reply");
    assert.match(calls[0]?.payload.content, /지났어요/);
  }
});

test("Issue flow: repository pick is remembered and leads to the time picker, then a prefilled modal", async () => {
  const { interaction, calls } = fakeInteraction("calendar_issue_repo:proj1", { values: ["backend"] });
  await calendar.handleCalendarSelect(interaction);
  assert.equal(calls[0]?.method, "update");
  assert.equal(calls[0]?.payload.components[0].components[0].custom_id, "calendar_time:issue_backend:proj1");
  assert.equal(readPrefs().entries["guild1:user1"].issueSide, "backend");

  const button = fakeInteraction("calendar:issue:proj1");
  await calendar.handleCalendarButton(button.interaction);
  const repoMenu = button.calls[0]?.payload.components[0].components[0];
  assert.equal(repoMenu.options[0].value, "backend");
  assert.match(repoMenu.placeholder, /최근: Backend/);

  const time = fakeInteraction("calendar_time:issue_backend:proj1", { values: ["custom"] });
  await calendar.handleCalendarSelect(time.interaction);
  const modal = time.calls[0]?.payload;
  assert.equal(modal.custom_id, "calendar_issue_modal:proj1:backend");
  assert.deepEqual(Object.keys(modalInputs(modal)), ["title", "body", "start", "end"]);
});

test("일정 수정: after choosing an event, a quick pick keeps the event length", async () => {
  const token = calendar.createCalendarSelectionSession("proj1", "event-x", "update");
  const select = fakeInteraction("calendar_event:update:proj1", { values: [token] });
  await calendar.handleCalendarSelect(select.interaction);
  const picker = select.calls.find((call) => call.method === "editReply")?.payload;
  assert.match(picker.content, /디자인 리뷰/);
  assert.match(picker.content, /2099-03-02\(월\) 14:00 ~ 15:30/);
  const menu = picker.components[0].components[0];
  assert.equal(menu.custom_id, `calendar_time:update:${token}`);

  const value = menu.options.find((option: any) => option.value.startsWith("q:")).value;
  const pick = fakeInteraction(menu.custom_id, { values: [value] });
  await calendar.handleCalendarSelect(pick.interaction);
  const modal = pick.calls[0]?.payload;
  assert.equal(modal.custom_id, `calendar_update_selected_modal:${token}`);
  const inputs = modalInputs(modal);
  assert.equal(inputs.title?.value, "디자인 리뷰");
  const start = new Date(`${inputs.start!.value!.replace(" ", "T")}:00+09:00`).getTime();
  const end = new Date(`${inputs.end!.value!.replace(" ", "T")}:00+09:00`).getTime();
  assert.equal((end - start) / 60_000, 90);

  const custom = fakeInteraction(menu.custom_id, { values: ["custom"] });
  await calendar.handleCalendarSelect(custom.interaction);
  assert.equal(modalInputs(custom.calls[0]?.payload).start?.value, "2099-03-02 14:00");

  const userId = "does-not-relearn-duration";
  const initial = fakeInteraction("calendar_add_modal:proj1", {
    userId,
    fields: { title: "첫 일정", start: "2099-03-01 10:00", end: "10:30" },
  });
  await calendar.handleCalendarModal(initial.interaction);
  assert.equal(readPrefs().entries["guild1:" + userId].eventMinutes, 30);

  const reschedule = fakeInteraction(modal.custom_id, {
    userId,
    fields: { title: "수정한 제목", start: inputs.start!.value!, end: inputs.end!.value! },
  });
  await calendar.handleCalendarModal(reschedule.interaction);
  assert.equal(readPrefs().entries["guild1:" + userId].eventMinutes, 30);

});

test("task 만들기 button (old customId) offers deadline quick picks; the pick fills the modal", async () => {
  const { interaction, calls } = fakeInteraction("project_task:create:proj1");
  assert.equal(await tasks.handleProjectTaskButton(interaction), true);
  const menu = calls[0]?.payload.components[0].components[0];
  assert.equal(menu.custom_id, "project_task_time:proj1");

  const value = menu.options.find((option: any) => option.value.startsWith("q:tomorrow18:")).value;
  const pick = fakeInteraction("project_task_time:proj1", { values: [value] });
  assert.equal(await tasks.handleProjectTaskSelect(pick.interaction), true);
  const modal = pick.calls[0]?.payload;
  assert.equal(modal.custom_id, "project_task_create_modal:proj1");
  assert.match(modalInputs(modal).start?.value ?? "", / 18:00$/);
  assert.equal(readPrefs().entries["guild1:user1"].timeChoice.task, "tomorrow18");
});

test("task with an unreadable deadline gets a hint and 다시 입력 keeps title and description", async () => {
  const { interaction, calls } = fakeInteraction("project_task_create_modal:proj1", {
    fields: { title: "로그인 API", start: "금요일까지", body: "완료 조건" },
  });
  assert.equal(await tasks.handleProjectTaskModal(interaction), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "reply");
  assert.match(calls[0]?.payload.content, /금요일까지/);
  const [retryId] = buttonIds(calls[0]?.payload);
  assert.match(retryId ?? "", /^project_task:retry:/);
  assert.doesNotMatch(calls[0]?.payload.content, /종료는/);

  const retry = fakeInteraction(retryId!);
  await tasks.handleProjectTaskButton(retry.interaction);
  const modal = retry.calls[0]?.payload;
  assert.equal(modal.custom_id, "project_task_create_modal:proj1");
  assert.deepEqual(
    Object.fromEntries(Object.entries(modalInputs(modal)).map(([key, value]) => [key, value.value])),
    { title: "로그인 API", start: "금요일까지", body: "완료 조건" },
  );
});

test("task result message shows the deadline and reuses the existing edit button", () => {
  const message = tasks.taskResultMessage("✅ 작업 생성", { id: "task42", start: "2099-03-05T18:00:00+09:00" }, new Date("2099-03-01T00:00:00Z"));
  assert.match(message.content, /마감 2099-03-05\(목\) 18:00로 등록했어요/);
  assert.deepEqual(buttonIds(toJson(message)), ["project_task:edit:task42"]);
  assert.deepEqual(tasks.parseProjectTaskId("project_task:retry:abc"), { action: "retry", id: "abc" });
});
