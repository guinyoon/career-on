import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import type { Client } from "discord.js";
import type { StoredProject } from "../src/services/projects.js";

// P0-09: Figma·Notion 토큰이 없는 설치에서도 프로젝트 정리와 연동 감시가 동작해야 한다.
// 실제 토큰·네트워크 없이 돈다. 저장소(data/)와 .env는 임시 폴더를 보도록 import 전에 cwd를 옮긴다.
const workDir = mkdtempSync(join(tmpdir(), "iseol-optional-integrations-"));
const originalCwd = process.cwd();
process.chdir(workDir);
process.env.DOTENV_CONFIG_PATH = join(workDir, "missing.env");
for (const name of ["FIGMA_TOKEN", "NOTION_TOKEN", "DISCORD_TOKEN", "DISCORD_CLIENT_ID", "GITHUB_TOKEN"]) {
  delete process.env[name];
}

const { createConfig } = await import("../src/config.js");
const { cleanupProjectWebhooks, FIGMA_CLEANUP_SKIPPED_MESSAGE } = await import("../src/commands/project.js");
const { pollAllProjects, skippedPollingIntegrations } = await import("../src/services/webhook-server.js");

after(() => {
  process.chdir(originalCwd);
  rmSync(workDir, { recursive: true, force: true });
});

const FAKE = "fake-test-value";
const noStoredToken = { readStoredGoogleRefreshToken: () => "" };
const fakeClient = {} as Client;

const project: StoredProject = {
  id: "optional-integrations-project",
  name: "Optional",
  guildId: "guild1",
  categoryId: "category1",
  organization: "org",
  frontend: { owner: "org", repo: "front", url: "https://github.com/org/front" },
  backend: { owner: "org", repo: "back", url: "https://github.com/org/back" },
  frontendHookId: 11,
  backendHookId: 12,
  figmaFileKey: "figma-file",
  figmaChannelId: "figma-channel",
  figmaWebhookId: "figma-webhook",
  figmaLastVersionId: "v1",
  figmaKnownCommentIds: [],
  notionPageId: "notion-page",
  notionChannelId: "notion-channel",
  notionLastEditedTime: "2026-12-01T00:00:00.000Z",
};

function failIfCalled(name: string): never {
  throw new Error(`${name} must not be created without its token`);
}

test("config exposes non-throwing presence flags for optional tokens", () => {
  const none = createConfig({}, noStoredToken);
  assert.equal(none.hasFigmaToken, false);
  assert.equal(none.hasNotionToken, false);
  assert.throws(() => none.figmaToken, /FIGMA_TOKEN/);
  const both = createConfig({ FIGMA_TOKEN: FAKE, NOTION_TOKEN: FAKE }, noStoredToken);
  assert.equal(both.hasFigmaToken, true);
  assert.equal(both.hasNotionToken, true);
});

test("project delete cleanup skips Figma without FIGMA_TOKEN and still deletes GitHub webhooks", async () => {
  const cfg = createConfig({ GITHUB_TOKEN: FAKE }, noStoredToken);
  const deleted: Array<[string, number]> = [];
  const result = await cleanupProjectWebhooks(project, {
    config: cfg,
    createGitHub: (token) => {
      assert.equal(token, FAKE);
      return { deleteWebhook: async (repository, hookId) => { deleted.push([repository.repo, hookId]); } };
    },
    createFigma: () => failIfCalled("Figma"),
  });

  assert.deepEqual(deleted, [["front", 11], ["back", 12]]);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.skipped, [FIGMA_CLEANUP_SKIPPED_MESSAGE]);
  assert.match(FIGMA_CLEANUP_SKIPPED_MESSAGE, /FIGMA_TOKEN/);
});

test("project delete cleanup still removes the Figma webhook when FIGMA_TOKEN is set", async () => {
  const cfg = createConfig({ GITHUB_TOKEN: FAKE, FIGMA_TOKEN: FAKE }, noStoredToken);
  const figmaDeleted: string[] = [];
  const result = await cleanupProjectWebhooks(project, {
    config: cfg,
    createGitHub: () => ({ deleteWebhook: async () => {} }),
    createFigma: (value) => {
      assert.equal(value.figmaToken, FAKE);
      return { deleteWebhook: async (id) => { figmaDeleted.push(id); } };
    },
  });

  assert.deepEqual(figmaDeleted, ["figma-webhook"]);
  assert.deepEqual(result, { warnings: [], skipped: [] });
});

test("polling with no optional tokens skips Figma and Notion without throwing", async () => {
  const cfg = createConfig({}, noStoredToken);
  assert.deepEqual(skippedPollingIntegrations(cfg), ["Figma", "Notion"]);
  const result = await pollAllProjects(fakeClient, {
    config: cfg,
    listProjects: async () => [project],
    createFigma: () => failIfCalled("Figma"),
    createNotion: () => failIfCalled("Notion"),
  });
  assert.deepEqual(result.skipped, ["Figma", "Notion"]);
});

test("polling without NOTION_TOKEN still polls Figma", async () => {
  const calls: string[] = [];
  const result = await pollAllProjects(fakeClient, {
    config: createConfig({ FIGMA_TOKEN: FAKE }, noStoredToken),
    listProjects: async () => [project],
    createFigma: (token) => {
      assert.equal(token, FAKE);
      return {
        listNamedVersions: async (fileKey) => { calls.push(`versions:${fileKey}`); return []; },
        listComments: async (fileKey) => { calls.push(`comments:${fileKey}`); return []; },
      };
    },
    createNotion: () => failIfCalled("Notion"),
  });
  assert.deepEqual(calls, ["versions:figma-file", "comments:figma-file"]);
  assert.deepEqual(result.skipped, ["Notion"]);
});

test("polling without FIGMA_TOKEN still polls Notion", async () => {
  const calls: string[] = [];
  const result = await pollAllProjects(fakeClient, {
    config: createConfig({ NOTION_TOKEN: FAKE }, noStoredToken),
    listProjects: async () => [project],
    createFigma: () => failIfCalled("Figma"),
    createNotion: (token) => {
      assert.equal(token, FAKE);
      return {
        getPage: async (pageId) => {
          calls.push(`page:${pageId}`);
          return {
            id: pageId,
            url: "https://www.notion.so/page",
            last_edited_time: project.notionLastEditedTime!,
          };
        },
      };
    },
  });
  assert.deepEqual(calls, ["page:notion-page"]);
  assert.deepEqual(result.skipped, ["Figma"]);
});
