import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { ChannelType, Collection, TextChannel } from "discord.js";
import type { StoredProject } from "../src/services/projects.js";

// X-10: /scrum without typing. Stubbed discord.js interactions; data/ lives in a temp folder.
// Start the TS loader in the workspace before moving into temporary test data.
await import("../src/services/contest-time.js");
const workDir = mkdtempSync(join(tmpdir(), "iseol-ux-scrum-"));
const originalCwd = process.cwd();
process.chdir(workDir);
process.env.DOTENV_CONFIG_PATH = join(workDir, "missing.env");

const project: StoredProject = {
  id: "proj1",
  name: "Rain GJ",
  guildId: "guild1",
  categoryId: "category1",
  organization: "rain-gj",
  frontend: { owner: "rain-gj", repo: "frontend", url: "https://github.com/rain-gj/frontend" },
  backend: { owner: "rain-gj", repo: "backend", url: "https://github.com/rain-gj/backend" },
};
const otherProject: StoredProject = { ...project, id: "proj2", name: "Other", categoryId: "category2" };

const { seoulDateKey } = await import("../src/services/contest-time.js");
const scrum = await import("../src/services/daily-scrum.js");
const scrumDiscord = await import("../src/services/daily-scrum-discord.js");
const command = await import("../src/commands/scrum.js");

const today = seoulDateKey();
const yesterday = scrum.previousSeoulDateKey();
mkdirSync(join(workDir, "data"), { recursive: true });
writeFileSync(join(workDir, "data", "projects.json"), JSON.stringify([project, otherProject]));
writeFileSync(join(workDir, "data", "daily-scrum.json"), JSON.stringify({
  records: [{
    guildId: "guild1",
    projectId: "proj1",
    userId: "user1",
    date: yesterday,
    todo: "로그인 API\n회원가입 UI, 약관 포함\n배포 스크립트",
    did: "",
    channelId: "scrum1",
    messageId: "m0",
    updatedAt: new Date().toISOString(),
  }],
  reminderDates: {},
}));

after(() => {
  process.chdir(originalCwd);
  rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function toJson(value: any): any {
  if (value && typeof value.toJSON === "function") return value.toJSON();
  if (Array.isArray(value)) return value.map(toJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJson(item)]));
  }
  return value;
}

type Call = { method: string; payload: any };

function fakeTextChannel(props: { id: string; name: string; parentId: string; sent?: any[]; visible?: boolean }): TextChannel {
  const channel = Object.create(TextChannel.prototype);
  Object.defineProperties(channel, {
    id: { value: props.id },
    name: { value: props.name },
    parentId: { value: props.parentId },
    type: { value: ChannelType.GuildText },
    isThread: { value: () => false },
    permissionsFor: { value: () => ({ has: () => props.visible ?? true }) },
    messages: { value: { fetch: async () => null } },
    send: {
      value: async (payload: unknown) => {
        props.sent?.push(toJson(payload));
        return { id: `message-${props.sent?.length ?? 0}` };
      },
    },
  });
  return channel as TextChannel;
}

function fakeCommand(options: Record<string, string | null>, channel: unknown, sent: any[] = [], visible = true) {
  const calls: Call[] = [];
  const record = (method: string) => async (payload?: unknown) => {
    calls.push({ method, payload: toJson(payload) });
  };
  const scrumChannel = fakeTextChannel({ id: "scrum1", name: scrum.DAILY_SCRUM_CHANNEL_NAME, parentId: "category1", sent, visible });
  const interaction = {
    commandName: "scrum",
    guildId: "guild1",
    guild: {
      id: "guild1",
      channels: { fetch: async () => new Collection([["scrum1", scrumChannel]]) },
    },
    channel,
    user: {
      id: "user1",
      username: "tester",
      globalName: "Tester",
      displayAvatarURL: () => "https://cdn.example.invalid/avatar.png",
    },
    memberPermissions: null,
    inGuild: () => true,
    isAutocomplete: () => false,
    options: {
      getSubcommand: () => "write",
      getString: (name: string) => options[name] ?? null,
    },
    reply: record("reply"),
    showModal: record("showModal"),
    deferReply: record("deferReply"),
    editReply: record("editReply"),
  };
  return { interaction: interaction as any, calls };
}

function fakeComponent(customId: string, values: string[] = []) {
  const calls: Call[] = [];
  const record = (method: string) => async (payload?: unknown) => {
    calls.push({ method, payload: toJson(payload) });
  };
  return {
    interaction: {
      customId,
      guildId: "guild1",
      guild: fakeCommand({}, null).interaction.guild,
      user: { id: "user1" },
      values,
      reply: record("reply"),
      showModal: record("showModal"),
      update: record("update"),
    } as any,
    calls,
  };
}

function modalValues(modal: any): Record<string, string | undefined> {
  return Object.fromEntries(modal.components.flatMap((row: any) => row.components).map((input: any) => [input.custom_id, input.value]));
}

const projectChannel = { parentId: "category1", isThread: () => false };

test("TODO text: one item per line, commas still work, list markers are dropped", () => {
  assert.deepEqual(scrum.splitScrumItems("로그인 API, 테스트"), ["로그인 API", "테스트"]);
  assert.deepEqual(scrum.splitScrumItems("회원가입 UI, 약관 포함\r\n- 배포 스크립트\n\n2) 리뷰"), ["회원가입 UI", "약관 포함", "배포 스크립트", "리뷰"]);
  assert.equal(scrum.formatScrumItems("a\nb"), "1. a\n2. b");
});

test("project comes from the channel's category, a thread's parent category, or the option", () => {
  const projects = [project, otherProject];
  assert.equal(scrum.findProjectForChannel(projects, "guild1", projectChannel)?.id, "proj1");
  assert.equal(scrum.findProjectForChannel(projects, "guild1", { isThread: () => true, parent: { parentId: "category2" } })?.id, "proj2");
  assert.equal(scrum.findProjectForChannel(projects, "guild9", projectChannel), null);
  assert.equal(scrum.findProjectForChannel(projects, "guild1", { parentId: null }), null);

  assert.deepEqual(command.resolveScrumProject(projects, "guild1", null, projectChannel), { project, source: "channel" });
  assert.deepEqual(command.resolveScrumProject(projects, "guild1", " other ", projectChannel), { project: otherProject, source: "option" });
  assert.deepEqual(command.resolveScrumProject(projects, "guild1", "category2", null), { project: otherProject, source: "option" });
  assert.deepEqual(command.resolveScrumProject(projects, "guild1", "nope", projectChannel), { project: null, reason: "unknown-option" });
  assert.deepEqual(command.resolveScrumProject(projects, "guild1", null, { parentId: "elsewhere" }), { project: null, reason: "not-in-project" });
  assert.match(command.scrumProjectMissingText("not-in-project"), /프로젝트 카테고리 안/);
});

test("slash definitions: project is optional everywhere and write.todo is optional", () => {
  const json = command.scrumCommand.toJSON();
  const subcommands = Object.fromEntries((json.options ?? []).map((option: any) => [option.name, option.options ?? []]));
  for (const name of ["create", "write", "delete"]) {
    const projectOption = subcommands[name].find((option: any) => option.name === "project");
    assert.ok(projectOption, name);
    assert.equal(projectOption.required, false);
    assert.equal(projectOption.autocomplete, true);
  }
  assert.equal(subcommands.write.find((option: any) => option.name === "todo").required, false);
  assert.deepEqual(subcommands.write.map((option: any) => option.name), ["todo", "did", "project"]);
});

test("done-picker ids carry the selection without a server session", () => {
  const id = scrumDiscord.buildScrumNextId("proj1", "2026-12-01", [0, 2, 24]);
  assert.ok(id.length <= 100);
  assert.deepEqual(scrumDiscord.parseScrumNextId(id), { projectId: "proj1", yesterdayKey: "2026-12-01", selected: [0, 2, 24] });
  assert.deepEqual(scrumDiscord.parseScrumNextId(scrumDiscord.buildScrumNextId("proj1", "2026-12-01", [])), {
    projectId: "proj1",
    yesterdayKey: "2026-12-01",
    selected: [],
  });
  assert.equal(scrumDiscord.parseScrumNextId("project_scrum:next:proj1:2026-12-01:1"), null);
  assert.deepEqual(scrumDiscord.parseScrumDoneSelectId("project_scrum_done:proj1:20261201"), { projectId: "proj1", yesterdayKey: "2026-12-01" });
  // Old hub buttons keep parsing.
  assert.deepEqual(scrumDiscord.parseProjectScrumId("project_scrum:carry:proj1"), { action: "carry", projectId: "proj1" });
  assert.equal(scrumDiscord.parseProjectScrumId(id), null);
});

test("done picker is a 0..n multi-select that keeps the chosen items selected", () => {
  const payload = toJson(scrumDiscord.scrumDonePickerPayload("proj1", "2026-12-01", ["a", "b", "c"], [1]));
  const menu = payload.components[0].components[0];
  assert.equal(menu.custom_id, "project_scrum_done:proj1:20261201");
  assert.equal(menu.min_values, 0);
  assert.equal(menu.max_values, 3);
  assert.deepEqual(menu.options.map((option: any) => option.default), [false, true, false]);
  const button = payload.components[1].components[0];
  assert.deepEqual(scrumDiscord.parseScrumNextId(button.custom_id)?.selected, [1]);
  assert.match(button.label, /완료 1개/);
});

test("selection defaults: done → DID, the rest → today's TODO; existing today values win or merge", () => {
  const items = ["로그인 API", "회원가입 UI", "배포"];
  assert.deepEqual(scrumDiscord.scrumDefaultsFromSelection(items, [0, 2], null), { todo: "회원가입 UI", did: "로그인 API\n배포" });
  assert.deepEqual(
    scrumDiscord.scrumDefaultsFromSelection(items, [0], { todo: "새 작업, 리뷰", did: "로그인 api" }),
    { todo: "새 작업\n리뷰", did: "로그인 api" },
  );
});

test("/scrum write without todo in a project channel shows yesterday's TODO as a multi-select", async () => {
  const { interaction, calls } = fakeCommand({}, projectChannel);
  await command.handleScrumCommand(interaction);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "reply");
  assert.equal(calls[0]?.payload.ephemeral, true);
  const menu = calls[0]?.payload.components[0].components[0];
  assert.deepEqual(menu.options.map((option: any) => option.label), ["로그인 API", "회원가입 UI", "약관 포함", "배포 스크립트"]);
  assert.equal(menu.custom_id, `project_scrum_done:proj1:${yesterday.replaceAll("-", "")}`);

  // Selecting updates the same message; the button now carries the selection.
  const select = fakeComponent(menu.custom_id, ["0", "3", "99"]);
  assert.equal(await scrumDiscord.handleProjectScrumSelect(select.interaction), true);
  assert.equal(select.calls[0]?.method, "update");
  const next = select.calls[0]?.payload.components[1].components[0].custom_id;
  assert.deepEqual(scrumDiscord.parseScrumNextId(next)?.selected, [0, 3]);

  // 다음 → the existing write modal, prefilled. Nothing typed so far.
  const button = fakeComponent(next);
  assert.equal(await scrumDiscord.handleProjectScrumButton(button.interaction), true);
  const modal = button.calls[0]?.payload;
  assert.equal(modal.custom_id, "project_scrum_write_modal:proj1");
  assert.deepEqual(modalValues(modal), { todo: "회원가입 UI\n약관 포함", did: "로그인 API\n배포 스크립트" });
});

test("/scrum write outside a project needs the option and says so; the option works anywhere", async () => {
  const outside = fakeCommand({}, { parentId: "random", isThread: () => false });
  await command.handleScrumCommand(outside.interaction);
  assert.match(outside.calls[0]?.payload.content, /project/);

  const withOption = fakeCommand({ project: "category1" }, null);
  await command.handleScrumCommand(withOption.interaction);
  assert.equal(withOption.calls[0]?.payload.components[0].components[0].custom_id.startsWith("project_scrum_done:proj1:"), true);
});

test("no TODO yesterday: straight to the modal; the 전날 TODO 완료 처리 path says there is nothing to carry", async () => {
  const modal = fakeComponent("unused");
  await scrumDiscord.startScrumWriteFlow({ ...modal.interaction, user: { id: "user2" } }, project);
  assert.equal(modal.calls[0]?.method, "showModal");
  assert.equal(modal.calls[0]?.payload.custom_id, "project_scrum_write_modal:proj1");

  const carry = fakeComponent("unused");
  await scrumDiscord.startScrumWriteFlow({ ...carry.interaction, user: { id: "user2" } }, project, { requireYesterday: true });
  assert.match(carry.calls[0]?.payload.content, /전날 완료 처리할 TODO가 없습니다/);
});

test("/scrum write todo:... (old one-liner) still writes directly with comma items", async () => {
  const sent: any[] = [];
  const { interaction, calls } = fakeCommand({ todo: "API 연동, 테스트 작성", did: "로그인 API" }, projectChannel, sent);
  await command.handleScrumCommand(interaction);
  assert.equal(calls[0]?.method, "deferReply");
  const embed = sent[0]?.embeds[0];
  assert.equal(embed.fields.find((field: any) => field.name === "🎯 TODO").value, "1. API 연동\n2. 테스트 작성");
  assert.match(calls.at(-1)?.payload, /오늘 스크럼을 기록했습니다/);
  const stored = JSON.parse(readFileSync(join(workDir, "data", "daily-scrum.json"), "utf8"));
  assert.equal(stored.records.find((record: any) => record.date === today)?.todo, "API 연동, 테스트 작성");
});

test("outside-project direct write cannot post to a hidden scrum channel", async () => {
  const sent: any[] = [];
  const { interaction, calls } = fakeCommand({ project: "category1", todo: "private task" }, null, sent, false);
  await command.handleScrumCommand(interaction);
  assert.equal(sent.length, 0);
  assert.match(calls.at(-1)?.payload, /접근할 수 없습니다/);
});

test("a supplied slash DID without TODO gets an explicit reply", async () => {
  const { interaction, calls } = fakeCommand({ did: "완료한 작업" }, projectChannel);
  await command.handleScrumCommand(interaction);
  assert.match(calls[0]?.payload.content, /DID.*TODO/);
  assert.equal(calls[0]?.payload.components, undefined);
});

test("hidden scrum channels are rejected before showing the write picker", async () => {
  const { interaction, calls } = fakeCommand({ project: "category1" }, null, [], false);
  await command.handleScrumCommand(interaction);
  assert.equal(calls[0]?.payload.components, undefined);
  assert.match(calls[0]?.payload.content, /접근할 수 없습니다/);
});

test("project autocomplete omits categories the caller cannot view", async () => {
  const choices: unknown[] = [];
  const interaction = {
    guildId: "guild1",
    guild: { channels: { cache: new Map([
      ["category1", { type: ChannelType.GuildCategory, permissionsFor: () => ({ has: () => true }) }],
      ["category2", { type: ChannelType.GuildCategory, permissionsFor: () => ({ has: () => false }) }],
    ]) } },
    user: { id: "user1" },
    commandName: "scrum",
    inGuild: () => true,
    options: {
      getSubcommand: () => "write",
      getFocused: (details?: boolean) => details ? { name: "project", value: "" } : "",
    },
    respond: async (offered: unknown[]) => { choices.push(...offered); },
  };
  await command.handleScrumAutocomplete(interaction as unknown as Parameters<typeof command.handleScrumAutocomplete>[0]);
  assert.deepEqual(choices, [{ name: project.name, value: project.categoryId }]);
});

function syntheticDraftOptions(userId: string, fetchImpl: typeof fetch) {
  return {
    clock: () => Date.now(),
    fetchImpl,
    env: {
      SCRUM_ACTIVITY_API_URL: "http://127.0.0.1:5186",
      SCRUM_ACTIVITY_API_TOKEN: "S".repeat(40),
      SCRUM_ACTIVITY_BINDINGS: JSON.stringify([{guildId:"guild1",localProjectId:project.id,userId,backendProjectId:"PRJ-1",actorRef:"opaque:actor-a"}]),
    },
  };
}
const draftBody = () => ({
  schemaVersion:1,projectId:"PRJ-1",actorRef:"opaque:actor-a",date:today,sourceDate:yesterday,
  generatedWithAi:false,truncated:false,
  did:[{text:"GitHub pr 기록",citations:[{activityId:"draft-pr-1",url:"https://example.invalid/pr/1"}]}],
});
test("activity draft fills the fresh modal without sending or saving", async () => {
  const sent: any[] = [];
  const {interaction,calls}=fakeCommand({},null,sent);
  interaction.user={id:"draft-user-1"};
  const before=readFileSync(join(workDir,"data","daily-scrum.json"),"utf8");
  const fetchImpl:typeof fetch=async()=>new Response(JSON.stringify(draftBody()));
  await scrumDiscord.startScrumWriteFlow(interaction,project,{draft:syntheticDraftOptions("draft-user-1",fetchImpl)});
  assert.equal(calls[0]?.method,"showModal");
  assert.equal(modalValues(calls[0]?.payload).did,"GitHub pr 기록 · https://example.invalid/pr/1");
  assert.equal(sent.length,0);
  assert.equal(readFileSync(join(workDir,"data","daily-scrum.json"),"utf8"),before);
});
test("picker next uses draft only when DID has no chosen or existing text", async () => {
  const userId="draft-picker-user";
  await scrum.saveDailyScrumRecord({guildId:"guild1",projectId:project.id,userId,date:yesterday,todo:"manual task",did:"",channelId:"scrum1",messageId:"fixture",updatedAt:new Date().toISOString()});
  let count=0;
  const fetchImpl:typeof fetch=async()=>{count++;return new Response(JSON.stringify(draftBody()));};
  const options=syntheticDraftOptions(userId,fetchImpl);
  const next=fakeComponent(scrumDiscord.buildScrumNextId(project.id,yesterday,[]));
  next.interaction.user={id:userId};
  await scrumDiscord.handleProjectScrumButton(next.interaction,options);
  assert.equal(modalValues(next.calls[0]?.payload).todo,"manual task");
  assert.match(modalValues(next.calls[0]?.payload).did ?? "",/https:\/\/example.invalid\/pr\/1/);
  assert.equal(count,1);
  const selected=fakeComponent(scrumDiscord.buildScrumNextId(project.id,yesterday,[0]));
  selected.interaction.user={id:userId};
  await scrumDiscord.handleProjectScrumButton(selected.interaction,options);
  assert.equal(modalValues(selected.calls[0]?.payload).did,"manual task");
  assert.equal(count,1);
});
test("citation URL commas remain inside a single scrum item",()=>{
  const cited="GitHub pr 기록 · https://example.invalid/pr/1?parts=a,b";
  assert.deepEqual(scrum.splitScrumItems(cited+"\nmanual task, second task"),[cited,"manual task","second task"]);
});

test("activity permission revoked during fetch prevents modal delivery",async()=>{
  const sent:any[]=[];
  const {interaction,calls}=fakeCommand({},null,sent);
  interaction.user={id:"draft-revoked-user"};
  const before=readFileSync(join(workDir,"data","daily-scrum.json"),"utf8");
  const fetchImpl:typeof fetch=async()=>{
    const hidden=fakeTextChannel({id:"scrum1",name:scrum.DAILY_SCRUM_CHANNEL_NAME,parentId:"category1",visible:false,sent});
    interaction.guild.channels.fetch=async()=>new Collection([["scrum1",hidden]]);
    return new Response(JSON.stringify(draftBody()));
  };
  await scrumDiscord.startScrumWriteFlow(interaction,project,{draft:syntheticDraftOptions("draft-revoked-user",fetchImpl)});
  assert.equal(calls[0]?.method,"reply");
  assert.match(calls[0]?.payload.content,/접근할 수 없습니다/);
  assert.equal(calls.some(call=>call.method==="showModal"),false);
  assert.equal(sent.length,0);
  assert.equal(readFileSync(join(workDir,"data","daily-scrum.json"),"utf8"),before);
});
test("draft failure preserves manual picker TODO and opens the existing modal",async()=>{
  const userId="draft-failed-user";
  await scrum.saveDailyScrumRecord({guildId:"guild1",projectId:project.id,userId,date:yesterday,todo:"manual fallback task",did:"",channelId:"scrum1",messageId:"fixture",updatedAt:new Date().toISOString()});
  const before=readFileSync(join(workDir,"data","daily-scrum.json"),"utf8");
  const fetchImpl:typeof fetch=async()=>{throw Error("synthetic unavailable");};
  const next=fakeComponent(scrumDiscord.buildScrumNextId(project.id,yesterday,[]));
  next.interaction.user={id:userId};
  await scrumDiscord.handleProjectScrumButton(next.interaction,syntheticDraftOptions(userId,fetchImpl));
  assert.equal(next.calls[0]?.method,"showModal");
  assert.equal(modalValues(next.calls[0]?.payload).todo,"manual fallback task");
  assert.equal(modalValues(next.calls[0]?.payload).did,undefined);
  assert.equal(readFileSync(join(workDir,"data","daily-scrum.json"),"utf8"),before);
});
