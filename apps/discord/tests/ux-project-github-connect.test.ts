import assert from "node:assert/strict";
import test from "node:test";
import type {
  ButtonInteraction,
  ChatInputCommandInteraction,
  ModalSubmitInteraction,
  StringSelectMenuInteraction,
} from "discord.js";
import { githubCommand, handleGitHubCommand } from "../src/commands/github.js";
import {
  buildGitHubConnectId,
  buildGitHubConnectPicker,
  connectGitHubUsername,
  GITHUB_CONNECT_SERVER_SCOPE,
  handleGitHubConnectButton,
  handleGitHubConnectScopedModal,
  handleGitHubConnectSelect,
  loginSimilarity,
  parseGitHubConnectId,
  rankGitHubLoginCandidates,
  type GitHubConnectDeps,
} from "../src/services/github-account-discord.js";
import type { GitHubDirectory } from "../src/services/project-experience/github-directory.js";
import type { GitHubAccountLink } from "../src/services/github-user.js";
import type { StoredProject } from "../src/services/projects.js";

const project: StoredProject = {
  id: "p1",
  name: "Rain GJ",
  guildId: "guild1",
  categoryId: "cat1",
  organization: "rain-gj",
  frontend: { owner: "rain-gj", repo: "front", url: "https://github.com/rain-gj/front" },
  backend: { owner: "rain-gj", repo: "back", url: "https://github.com/rain-gj/back" },
};

const members = ["octo-bot", "minsu-kim", "jiyoung", "kimminsu", "alpha"];

function directory(overrides: Partial<GitHubDirectory> = {}): GitHubDirectory {
  return {
    listRepositories: async () => [],
    listOrganizationMembers: async () => members,
    getUser: async (login) => {
      if (login.toLowerCase() === "ghost-user") throw Object.assign(new Error("Not Found"), { status: 404 });
      return { login: login.toLowerCase(), name: "Kim Minsu" };
    },
    ...overrides,
  };
}

function deps(options: { dir?: GitHubDirectory | null; links?: GitHubAccountLink[] } = {}) {
  const links = [...(options.links ?? [])];
  const linked: Array<{ guildId: string; userId: string; login: string }> = [];
  const value: Partial<GitHubConnectDeps> = {
    directory: () => (options.dir === undefined ? directory() : options.dir),
    timeoutMs: 20,
    listProjects: async () => [project],
    findProject: async (id) => (id === project.id ? project : null),
    listAccounts: async (guildId) => links.filter((link) => link.guildId === guildId),
    findAccount: async (guildId, userId) => links.find((link) => link.guildId === guildId && link.discordUserId === userId) ?? null,
    linkAccount: async (guildId, userId, login) => {
      linked.push({ guildId, userId, login });
      const link = { guildId, discordUserId: userId, githubLogin: login, connectedAt: "2026-12-02T00:00:00.000Z" };
      links.push(link);
      return link;
    },
  };
  return { value, linked };
}

const otherUserLink: GitHubAccountLink = {
  guildId: "guild1",
  discordUserId: "someone-else",
  githubLogin: "jiyoung",
  connectedAt: "2026-11-01T00:00:00.000Z",
};

type Payload = { content?: string; ephemeral?: boolean; components?: Array<{ toJSON(): { components: Array<Record<string, unknown>> } }> };

function componentsOf(payload?: Payload | string): Array<Record<string, unknown>> {
  if (!payload || typeof payload === "string") return [];
  return payload.components?.flatMap((row) => row.toJSON().components) ?? [];
}

function contentOf(payload?: Payload | string): string {
  return typeof payload === "string" ? payload : payload?.content ?? "";
}

function fakeInteraction(customId: string, extra: Record<string, unknown> = {}) {
  const calls: Array<{ method: string; payload?: Payload | string; modalId?: string }> = [];
  const record = (method: string) => async (payload?: Payload | string) => { calls.push({ method, payload }); };
  const interaction = {
    customId,
    guildId: "guild1",
    user: { id: "user1", username: "minsu.kim", globalName: "Minsu" },
    member: { displayName: "MinsuKim" },
    inGuild: () => true,
    reply: record("reply"),
    deferReply: record("deferReply"),
    deferUpdate: record("deferUpdate"),
    editReply: record("editReply"),
    update: record("update"),
    showModal: async (modal: { toJSON(): { custom_id: string } }) => { calls.push({ method: "showModal", modalId: modal.toJSON().custom_id }); },
    ...extra,
  };
  const last = (method: string) => [...calls].reverse().find((call) => call.method === method);
  return { interaction, calls, last };
}

test("connect custom ids round-trip", () => {
  assert.equal(buildGitHubConnectId("pick", "p1"), "github_connect:pick:p1");
  assert.deepEqual(parseGitHubConnectId("github_connect:modal:server"), { action: "modal", scope: "server" });
  assert.equal(parseGitHubConnectId("github_connect:join:p1"), null);
});

test("candidates resembling the Discord name come first and linked logins are excluded", () => {
  assert.equal(loginSimilarity("minsu-kim", "MinsuKim"), 1);
  assert.equal(loginSimilarity("anything", "김민수"), 0, "non-ASCII names never fake a match");
  const ranked = rankGitHubLoginCandidates(members, ["MinsuKim", "Minsu"], ["jiyoung"]);
  assert.equal(ranked[0]?.login, "minsu-kim");
  assert.ok(ranked[1]!.score > 0, "kimminsu also resembles the name");
  assert.ok(!ranked.some((candidate) => candidate.login === "jiyoung"));
  assert.deepEqual(ranked.filter((candidate) => candidate.score === 0).map((candidate) => candidate.login), ["alpha", "octo-bot"]);
  assert.equal(rankGitHubLoginCandidates(Array.from({ length: 40 }, (_, i) => `user${i}`), []).length, 25);
});

test("picker for a project lists organization members as a select plus manual input", async () => {
  const { value } = deps({ links: [otherUserLink] });
  const { interaction } = fakeInteraction("project_github:connect:p1");
  const panel = await buildGitHubConnectPicker(interaction as never, "p1", value);
  const [select, manual] = componentsOf(panel as unknown as Payload);
  assert.equal(select?.custom_id, "github_connect:pick:p1");
  const options = (select as { options: Array<{ value: string; description: string }> }).options;
  assert.equal(options[0]?.value, "minsu-kim");
  assert.equal(options[0]?.description, "Discord 이름과 비슷해요");
  assert.ok(!options.some((option) => option.value === "jiyoung"));
  assert.equal(manual?.custom_id, "github_connect:manual:p1");
  assert.match(panel.content, /rain-gj.*멤버 중에서/);
});

test("picker without a token or organizations explains and offers manual input only", async () => {
  const { interaction } = fakeInteraction("x");
  const noToken = await buildGitHubConnectPicker(interaction as never, "p1", deps({ dir: null }).value);
  assert.match(noToken.content, /GitHub 토큰이 설정되지 않아/);
  assert.deepEqual(componentsOf(noToken as unknown as Payload).map((item) => item.custom_id), ["github_connect:manual:p1"]);

  const failing = await buildGitHubConnectPicker(interaction as never, "p1", deps({
    dir: directory({ listOrganizationMembers: () => new Promise<string[]>(() => undefined) }),
  }).value);
  assert.match(failing.content, /응답이 늦어서/);

  const { value } = deps();
  const noOrg = await buildGitHubConnectPicker(interaction as never, GITHUB_CONNECT_SERVER_SCOPE, { ...value, listProjects: async () => [] });
  assert.match(noOrg.content, /Organization이 연결된 프로젝트가 없어서/);
});

test("typed usernames are validated against GitHub immediately with clear messages", async () => {
  const invalid = await connectGitHubUsername("guild1", "user1", "-bad-", deps().value);
  assert.equal(invalid.ok, false);
  assert.match(!invalid.ok ? invalid.message : "", /형식이 아니에요/);

  const missing = await connectGitHubUsername("guild1", "user1", "@ghost-user", deps().value);
  assert.match(!missing.ok ? missing.message : "", /@ghost-user\*\* 사용자를 찾을 수 없어요/);

  const slow = await connectGitHubUsername("guild1", "user1", "minsu-kim", deps({
    dir: directory({ getUser: () => new Promise(() => undefined) }),
  }).value);
  assert.match(!slow.ok ? slow.message : "", /응답이 늦어서/);

  const taken = await connectGitHubUsername("guild1", "user1", "JiYoung", deps({ links: [otherUserLink] }).value);
  assert.match(!taken.ok ? taken.message : "", /이미 연결되어 있어요/);

  const noToken = await connectGitHubUsername("guild1", "user1", "minsu-kim", deps({ dir: null }).value);
  assert.match(!noToken.ok ? noToken.message : "", /GITHUB_TOKEN/);

  const { value, linked } = deps();
  const ok = await connectGitHubUsername("guild1", "user1", "  @Minsu-Kim ", value);
  assert.equal(ok.ok, true);
  assert.deepEqual(linked, [{ guildId: "guild1", userId: "user1", login: "minsu-kim" }]);
});

test("picking a candidate links it and shows the project GitHub panel", async () => {
  const { value, linked } = deps();
  const { interaction, last } = fakeInteraction("github_connect:pick:p1", { values: ["minsu-kim"] });
  assert.equal(await handleGitHubConnectSelect(interaction as unknown as StringSelectMenuInteraction, value), true);
  assert.ok(last("deferUpdate"), "select acknowledges with deferUpdate before the GitHub call");
  assert.deepEqual(linked.map((item) => item.login), ["minsu-kim"]);
  const result = last("editReply")?.payload;
  assert.match(contentOf(result), /@minsu-kim\*\* \(Kim Minsu\) 계정을 연결했어요/);
  assert.ok(componentsOf(result).some((item) => item.custom_id === "project_github:join:p1"));
});

test("manual input opens a username modal and its submit is validated", async () => {
  const { value } = deps();
  const button = fakeInteraction("github_connect:manual:server");
  await handleGitHubConnectButton(button.interaction as unknown as ButtonInteraction, value);
  assert.equal(button.last("showModal")?.modalId, "github_connect:modal:server");

  const submit = fakeInteraction("github_connect:modal:server", {
    isFromMessage: () => true,
    fields: { getTextInputValue: () => "ghost-user" },
  });
  await handleGitHubConnectScopedModal(submit.interaction as unknown as ModalSubmitInteraction, value);
  assert.ok(submit.last("deferUpdate"));
  assert.match(contentOf(submit.last("editReply")?.payload), /찾을 수 없어요/);
});

test("/github connect username is optional; empty opens the picker, typed is validated", async () => {
  const connect = githubCommand.toJSON().options?.find((option) => option.name === "connect") as { options?: Array<{ name: string; required?: boolean }> };
  assert.equal(connect.options?.find((option) => option.name === "username")?.required ?? false, false);

  const { value } = deps();
  const empty = fakeInteraction("", {
    options: { getSubcommand: () => "connect", getString: () => null },
  });
  await handleGitHubCommand(empty.interaction as unknown as ChatInputCommandInteraction, value);
  assert.equal((empty.last("deferReply")?.payload as Payload)?.ephemeral, true);
  const picker = empty.last("editReply")?.payload;
  assert.ok(componentsOf(picker).some((item) => item.custom_id === "github_connect:pick:server"));

  const typed = fakeInteraction("", {
    options: { getSubcommand: () => "connect", getString: () => "ghost-user" },
  });
  await handleGitHubCommand(typed.interaction as unknown as ChatInputCommandInteraction, value);
  assert.match(contentOf(typed.last("editReply")?.payload), /찾을 수 없어요/);
});
