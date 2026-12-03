import assert from "node:assert/strict";
import test from "node:test";
import type {
  ButtonInteraction,
  Guild,
  ModalSubmitInteraction,
  StringSelectMenuInteraction,
} from "discord.js";
import { getPublicRepositoryOwner, type GitHubDirectory, type RepositoryChoice } from "../src/services/project-experience/github-directory.js";
import {
  buildProjectCreateId,
  guessRepositoryRole,
  handleProjectCreateButton,
  handleProjectCreateModal,
  handleProjectCreateSelect,
  parseManualRepositories,
  parseProjectCreateId,
  PROJECT_CREATE_NAME_MODAL_ID,
  PROJECT_CREATE_SESSION_TTL_MS,
  ProjectCreateSessions,
  type ProjectCreateDeps,
} from "../src/services/project-experience/project-create-flow.js";
import { createProjectExperience, type ProjectSetupInput, type ProjectSetupResult } from "../src/services/project-experience/project-setup.js";
import {
  assignRepositorySlots,
  projectRepositories,
  type StoredProject,
} from "../src/services/projects.js";

// ---------- synthetic fixtures (no network, no tokens) ----------

function repo(owner: string, name: string, ownerType = "Organization", isPrivate = false): RepositoryChoice {
  return { owner, repo: name, url: `https://github.com/${owner}/${name}`, ownerType, private: isPrivate, description: null };
}

const orgRepos = [repo("rain-gj", "rain-frontend"), repo("rain-gj", "rain-backend"), repo("rain-gj", "docs")];
const personalRepo = repo("someone", "dotfiles", "User");
const privateRepo = repo("rain-gj", "private-fixture", "Organization", true);

function directory(repositories: RepositoryChoice[] | (() => Promise<RepositoryChoice[]>)): GitHubDirectory {
  return {
    listRepositories: typeof repositories === "function" ? repositories : async () => repositories,
    listOrganizationMembers: async () => [],
    getUser: async (login) => ({ login, name: null }),
  };
}

type Payload = {
  content?: string;
  ephemeral?: boolean;
  components?: Array<{ toJSON(): { components: Array<Record<string, unknown>> } }>;
};

class Recorder {
  calls: Array<{ method: string; payload?: Payload; modalId?: string }> = [];
  last(method: string) {
    return [...this.calls].reverse().find((call) => call.method === method);
  }
}

function componentsOf(payload?: Payload): Array<Record<string, unknown>> {
  return payload?.components?.flatMap((row) => row.toJSON().components) ?? [];
}

function idsOf(payload?: Payload): string[] {
  return componentsOf(payload).map((item) => String(item.custom_id ?? ""));
}

const guild = {
  id: "guild1",
  members: { resolve: () => ({ permissions: { has: () => true } }) },
} as unknown as Guild;

function base(recorder: Recorder, customId: string, userId = "user1") {
  return {
    customId,
    guildId: "guild1",
    guild,
    user: { id: userId },
    memberPermissions: { has: () => true },
    reply: async (payload: Payload) => { recorder.calls.push({ method: "reply", payload }); },
    update: async (payload: Payload) => { recorder.calls.push({ method: "update", payload }); },
    editReply: async (payload: Payload) => { recorder.calls.push({ method: "editReply", payload }); },
    deferReply: async (payload: Payload) => { recorder.calls.push({ method: "deferReply", payload }); },
    showModal: async (modal: { toJSON(): { custom_id: string } }) => {
      recorder.calls.push({ method: "showModal", modalId: modal.toJSON().custom_id });
    },
  };
}

function modal(recorder: Recorder, customId: string, fields: Record<string, string>, userId?: string) {
  return {
    ...base(recorder, customId, userId),
    isModalSubmit: () => true,
    isFromMessage: () => customId !== PROJECT_CREATE_NAME_MODAL_ID,
    fields: { getTextInputValue: (id: string) => fields[id] ?? "" },
  } as unknown as ModalSubmitInteraction;
}

function buttonClick(recorder: Recorder, customId: string, userId?: string) {
  return { ...base(recorder, customId, userId), isModalSubmit: () => false } as unknown as ButtonInteraction;
}

function selectPick(recorder: Recorder, customId: string, values: string[]) {
  return { ...base(recorder, customId), isModalSubmit: () => false, values } as unknown as StringSelectMenuInteraction;
}

function harness(dir: GitHubDirectory | null, overrides: Partial<ProjectCreateDeps> = {}) {
  const created: ProjectSetupInput[] = [];
  const deps: Partial<ProjectCreateDeps> = {
    directory: () => dir,
    sessions: new ProjectCreateSessions(),
    timeoutMs: 50,
    createProject: async (_guild, input) => {
      created.push(input);
      const project: StoredProject = {
        id: "newproj1",
        name: input.name,
        guildId: "guild1",
        categoryId: "cat1",
        organization: input.frontend.owner,
        frontend: input.frontend,
        backend: input.backend,
        ...(input.repositories ? { repositories: input.repositories } : {}),
      };
      return { project, warnings: [] } satisfies ProjectSetupResult;
    },
    ...overrides,
  };
  return { deps, created, recorder: new Recorder() };
}

async function startWithName(h: ReturnType<typeof harness>, name = "Rain GJ"): Promise<{ sessionId: string; panel?: Payload }> {
  await handleProjectCreateModal(modal(h.recorder, PROJECT_CREATE_NAME_MODAL_ID, { name }), h.deps);
  const panel = h.recorder.last("editReply")?.payload;
  const sessionId = idsOf(panel).map((id) => parseProjectCreateId(id)?.sessionId).find(Boolean);
  assert.ok(sessionId, "panel carries a session id");
  return { sessionId, panel };
}

// ---------- tests ----------

test("custom ids round-trip and reject foreign ids", () => {
  assert.deepEqual(parseProjectCreateId(buildProjectCreateId("role", "abcdef012345", 1)), { action: "role", sessionId: "abcdef012345", index: 1 });
  assert.deepEqual(parseProjectCreateId(buildProjectCreateId("confirm", "abcdef012345")), { action: "confirm", sessionId: "abcdef012345" });
  assert.equal(parseProjectCreateId("project_create:drop:abcdef012345"), null);
  assert.equal(parseProjectCreateId("project_setup_modal"), null);
});

test("role guesses come from repository names", () => {
  assert.equal(guessRepositoryRole("rain-frontend"), "frontend");
  assert.equal(guessRepositoryRole("rain_web"), "frontend");
  assert.equal(guessRepositoryRole("rain-api"), "backend");
  assert.equal(guessRepositoryRole("ServerCore-backend"), "backend");
  assert.equal(guessRepositoryRole("docs"), "other");
});

test("name modal shows only public Organization repositories as a 1..2 select (ephemeral)", async () => {
  const h = harness(directory([...orgRepos, personalRepo, privateRepo]));
  const { panel } = await startWithName(h);
  assert.equal(h.recorder.last("deferReply")?.payload?.ephemeral, true);
  const select = componentsOf(panel).find((item) => item.type === 3) as { options: Array<{ label: string }>; min_values: number; max_values: number };
  assert.deepEqual(select.options.map((option) => option.label), ["rain-gj/rain-frontend", "rain-gj/rain-backend", "rain-gj/docs"]);
  assert.equal(select.min_values, 1);
  assert.equal(select.max_values, 2);
  assert.match(panel?.content ?? "", /Rain GJ.*저장소를 골라 주세요/);
  assert.ok(idsOf(panel).some((id) => id.startsWith("project_create:manual:")), "manual fallback is always offered");
  assert.ok(!idsOf(panel).some((id) => id.startsWith("project_create:search:")), "search only when > 25");
});

test("invalid names are rejected before any GitHub call", async () => {
  let listed = false;
  const h = harness(directory(async () => { listed = true; return orgRepos; }));
  await handleProjectCreateModal(modal(h.recorder, PROJECT_CREATE_NAME_MODAL_ID, { name: "x" }), h.deps);
  assert.match(h.recorder.last("reply")?.payload?.content ?? "", /2~50자/);
  assert.equal(listed, false);
});

test("create flow with one repository fills both legacy slots", async () => {
  const h = harness(directory(orgRepos));
  const { sessionId } = await startWithName(h);

  await handleProjectCreateSelect(selectPick(h.recorder, buildProjectCreateId("repos", sessionId), ["2"]), h.deps);
  const confirm = h.recorder.last("update")?.payload;
  assert.match(confirm?.content ?? "", /rain-gj\/docs.*기타.*frontend-log/);
  assert.ok(idsOf(confirm).includes(buildProjectCreateId("confirm", sessionId)));

  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("confirm", sessionId)), h.deps);
  assert.equal(h.created.length, 1);
  const input = h.created[0]!;
  assert.equal(input.name, "Rain GJ");
  assert.equal(input.frontend.repo, "docs");
  assert.equal(input.backend.repo, "docs");
  assert.equal(input.repositories?.length, 1);
  assert.equal(input.notion, null);
  assert.equal(input.figma, null);

  const done = h.recorder.last("editReply")?.payload;
  assert.match(done?.content ?? "", /Rain GJ\*\* 프로젝트를 만들었어요/);
  assert.deepEqual(idsOf(done), ["project_settings:notion:newproj1", "project_settings:figma:newproj1"]);
});

test("create flow with two repositories maps roles to frontend/backend and allows changing them", async () => {
  const h = harness(directory(orgRepos));
  const { sessionId } = await startWithName(h);

  await handleProjectCreateSelect(selectPick(h.recorder, buildProjectCreateId("repos", sessionId), ["0", "1"]), h.deps);
  let confirm = h.recorder.last("update")?.payload;
  assert.match(confirm?.content ?? "", /rain-frontend.*프론트엔드/);
  assert.match(confirm?.content ?? "", /rain-backend.*백엔드/);
  const roleSelects = idsOf(confirm).filter((id) => id.startsWith("project_create:role:"));
  assert.equal(roleSelects.length, 2);

  // Swap: mark the first as backend and the second as frontend.
  await handleProjectCreateSelect(selectPick(h.recorder, buildProjectCreateId("role", sessionId, 0), ["backend"]), h.deps);
  await handleProjectCreateSelect(selectPick(h.recorder, buildProjectCreateId("role", sessionId, 1), ["frontend"]), h.deps);
  confirm = h.recorder.last("update")?.payload;
  assert.match(confirm?.content ?? "", /rain-frontend.*백엔드.*backend-log/);

  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("confirm", sessionId)), h.deps);
  const input = h.created[0]!;
  assert.equal(input.frontend.repo, "rain-backend");
  assert.equal(input.backend.repo, "rain-frontend");
  assert.deepEqual(input.repositories?.map((item) => item.role), ["backend", "frontend"]);
});

test("without a GitHub token the flow falls back to manual URL input with an explanation", async () => {
  const h = harness(null);
  const { sessionId, panel } = await startWithName(h);
  assert.match(panel?.content ?? "", /GitHub 토큰이 설정되지 않아/);
  assert.match(panel?.content ?? "", /직접 입력/);
  assert.ok(!componentsOf(panel).some((item) => item.type === 3), "no select without a token");

  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("manual", sessionId)), h.deps);
  assert.equal(h.recorder.last("showModal")?.modalId, buildProjectCreateId("manual_modal", sessionId));

  await handleProjectCreateModal(modal(h.recorder, buildProjectCreateId("manual_modal", sessionId), {
    repo1: "https://github.com/rain-gj/solo-app",
    repo2: "",
  }), h.deps);
  assert.match(h.recorder.last("update")?.payload?.content ?? "", /rain-gj\/solo-app/);

  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("confirm", sessionId)), h.deps);
  assert.equal(h.created[0]?.frontend.url, "https://github.com/rain-gj/solo-app");
  assert.equal(h.created[0]?.backend.url, "https://github.com/rain-gj/solo-app");
});

test("bad manual URLs get a clear ephemeral error and keep the session", async () => {
  const h = harness(null);
  const { sessionId } = await startWithName(h);
  await handleProjectCreateModal(modal(h.recorder, buildProjectCreateId("manual_modal", sessionId), {
    repo1: "https://gitlab.com/a/b",
    repo2: "",
  }), h.deps);
  const reply = h.recorder.last("reply")?.payload;
  assert.equal(reply?.ephemeral, true);
  assert.match(reply?.content ?? "", /github\.com/);
  assert.deepEqual(parseManualRepositories("rain-gj/web", "rain-gj/core").map((item) => item.role), ["frontend", "backend"]);
});

test("API errors and timeouts fall back to manual input", async () => {
  const unauthorized = harness(directory(async () => { throw Object.assign(new Error("Bad credentials"), { status: 401 }); }));
  const first = await startWithName(unauthorized);
  assert.match(first.panel?.content ?? "", /권한이 없어요/);

  const slow = harness(directory(() => new Promise<RepositoryChoice[]>(() => undefined)), { timeoutMs: 5 });
  const second = await startWithName(slow);
  assert.match(second.panel?.content ?? "", /응답이 늦어서/);

  const personalOnly = harness(directory([personalRepo]));
  const third = await startWithName(personalOnly);
  assert.match(third.panel?.content ?? "", /공개 Organization 저장소가 없어요/);
});

test("more than 25 repositories adds search, and search narrows the select", async () => {
  const many = Array.from({ length: 30 }, (_, index) => repo("rain-gj", `service-${index}`));
  const h = harness(directory([...many, repo("rain-gj", "zeta-web")]));
  const { sessionId, panel } = await startWithName(h);
  assert.match(panel?.content ?? "", /25개만 보여요/);
  assert.ok(idsOf(panel).includes(buildProjectCreateId("search", sessionId)));

  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("search", sessionId)), h.deps);
  assert.equal(h.recorder.last("showModal")?.modalId, buildProjectCreateId("search_modal", sessionId));

  await handleProjectCreateModal(modal(h.recorder, buildProjectCreateId("search_modal", sessionId), { query: "zeta" }), h.deps);
  const filtered = h.recorder.last("update")?.payload;
  const select = componentsOf(filtered).find((item) => item.type === 3) as { options: Array<{ label: string; value: string }>; max_values: number };
  assert.deepEqual(select.options.map((option) => option.label), ["rain-gj/zeta-web"]);
  assert.equal(select.max_values, 1);

  await handleProjectCreateSelect(selectPick(h.recorder, buildProjectCreateId("repos", sessionId), [select.options[0]!.value]), h.deps);
  assert.match(h.recorder.last("update")?.payload?.content ?? "", /zeta-web.*프론트엔드/);
});

test("repositories from different owners cannot be created", async () => {
  const h = harness(directory([repo("rain-gj", "web"), repo("snow-org", "api")]));
  const { sessionId } = await startWithName(h);
  await handleProjectCreateSelect(selectPick(h.recorder, buildProjectCreateId("repos", sessionId), ["0", "1"]), h.deps);
  const confirm = h.recorder.last("update")?.payload;
  assert.match(confirm?.content ?? "", /같은 GitHub Organization/);
  const createButton = componentsOf(confirm).find((item) => item.custom_id === buildProjectCreateId("confirm", sessionId));
  assert.equal(createButton?.disabled, true);
});

test("expired sessions and other users get a graceful expiry message", async () => {
  let now = 1_000;
  const h = harness(directory(orgRepos), { sessions: new ProjectCreateSessions(PROJECT_CREATE_SESSION_TTL_MS, () => now) });
  const { sessionId } = await startWithName(h);

  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("back", sessionId), "intruder"), h.deps);
  assert.match(h.recorder.last("update")?.payload?.content ?? "", /시간이 지났어요/);

  now += PROJECT_CREATE_SESSION_TTL_MS + 1;
  await handleProjectCreateSelect(selectPick(h.recorder, buildProjectCreateId("repos", sessionId), ["0"]), h.deps);
  const expired = h.recorder.last("update")?.payload;
  assert.match(expired?.content ?? "", /\/project create`를 다시 실행/);
  assert.deepEqual(expired?.components, []);

  await handleProjectCreateModal(modal(h.recorder, buildProjectCreateId("search_modal", sessionId), { query: "x" }), h.deps);
  assert.equal(h.recorder.last("reply")?.payload?.ephemeral, true);
});

test("a failed creation keeps the session so the user can pick again", async () => {
  const h = harness(directory(orgRepos), {
    createProject: async () => { throw new Error("GitHub owner \"rain-gj\"가 Organization이 아닙니다."); },
  });
  const { sessionId } = await startWithName(h);
  await handleProjectCreateSelect(selectPick(h.recorder, buildProjectCreateId("repos", sessionId), ["0"]), h.deps);
  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("confirm", sessionId)), h.deps);
  const failed = h.recorder.last("editReply")?.payload;
  assert.match(failed?.content ?? "", /만들지 못했어요[\s\S]*Organization이 아닙니다/);
  assert.ok(idsOf(failed).includes(buildProjectCreateId("back", sessionId)));

  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("back", sessionId)), h.deps);
  assert.match(h.recorder.last("update")?.payload?.content ?? "", /저장소를 골라 주세요/);
});

test("old stored projects without a repositories list stay readable", () => {
  const legacy: StoredProject = {
    id: "old1",
    name: "Legacy",
    guildId: "guild1",
    categoryId: "cat9",
    organization: "rain-gj",
    frontend: { owner: "rain-gj", repo: "front", url: "https://github.com/rain-gj/front" },
    backend: { owner: "rain-gj", repo: "back", url: "https://github.com/rain-gj/back" },
  };
  assert.deepEqual(projectRepositories(legacy).map((item) => `${item.repo}:${item.role}`), ["front:frontend", "back:backend"]);
  const single = { ...legacy, backend: legacy.frontend };
  assert.deepEqual(projectRepositories(single).map((item) => item.repo), ["front"]);
  const slots = assignRepositorySlots([{ ...legacy.backend, role: "backend" }]);
  assert.equal(slots.frontend.repo, "back");
  assert.equal(slots.backend.repo, "back");
});

test("confirm checks current channel management access before provisioning", async () => {
  const h = harness(null);
  const session = h.deps.sessions!.create({ guildId: "guild1", userId: "user1", name: "Docs" });
  session.selected = [{ owner: "rain-gj", repo: "docs", url: "https://github.com/rain-gj/docs", role: "other" }];
  const interaction = buttonClick(h.recorder, buildProjectCreateId("confirm", session.id));
  Object.defineProperty(interaction, "guild", { value: { id: "guild1", members: { resolve: () => null } } });
  await handleProjectCreateButton(interaction, h.deps);
  assert.equal(h.created.length, 0);
  assert.match(h.recorder.last("reply")?.payload?.content ?? "", /권한/);
});

test("public repository verification rejects visibility changes, missing visibility and redirects", async () => {
  const target = repo("rain-gj", "docs");
  const data = { owner: { login: target.owner, type: target.ownerType }, name: target.repo, private: false, visibility: "public" };
  const verified = await getPublicRepositoryOwner(target, async () => data);
  assert.deepEqual(verified, data.owner);

  for (const unsafe of [
    { ...data, private: true, visibility: "private" },
    { ...data, private: false, visibility: "internal" },
    { ...data, visibility: undefined },
    { ...data, name: "redirected" },
  ]) {
    await assert.rejects(getPublicRepositoryOwner(target, async () => unsafe), /공개 저장소/);
  }
  await assert.rejects(getPublicRepositoryOwner(target, async () => { throw new Error("vendor details"); }),
    { message: "GitHub에서 공개 저장소를 확인할 수 없어요." });
});

test("manually entered private repositories are blocked before provisioning", async () => {
  const checked: string[] = [];
  const h = harness(null, {
    createProject: (guild, input) => createProjectExperience(guild, input, async (repository) => {
      checked.push(repository.repo);
      throw new Error("GitHub에서 공개 저장소를 확인할 수 없어요.");
    }),
  });
  const { sessionId } = await startWithName(h);
  await handleProjectCreateModal(modal(h.recorder, buildProjectCreateId("manual_modal", sessionId), {
    repo1: privateRepo.url, repo2: "",
  }), h.deps);
  await handleProjectCreateButton(buttonClick(h.recorder, buildProjectCreateId("confirm", sessionId)), h.deps);
  assert.deepEqual(checked, [privateRepo.repo]);
  assert.match(h.recorder.last("editReply")?.payload?.content ?? "", /공개 저장소를 확인할 수 없어요/);
  assert.equal(h.created.length, 0);
});
