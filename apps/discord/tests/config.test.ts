import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// 모두 가짜 값이다. 실제 토큰은 테스트에 쓰지 않는다.
process.env.DISCORD_TOKEN = "discord";
process.env.DISCORD_CLIENT_ID = "client";
process.env.GITHUB_TOKEN = "github";
process.env.FIGMA_TOKEN = "figma";
process.env.NOTION_TOKEN = "notion";
process.env.GOOGLE_CLIENT_ID = "";
process.env.GOOGLE_CLIENT_SECRET = "";
process.env.GOOGLE_REFRESH_TOKEN = "";
process.env.GOOGLE_REDIRECT_URI = "";
process.env.GEMINI_API_KEY = "";
process.env.GITHUB_WEBHOOK_SECRET = "";

const { config, createConfig } = await import("../src/config.js");

const FAKE = "test-token-not-real";
const noStoredToken = { readStoredGoogleRefreshToken: () => "" };

test("optional calendar and review secrets default to empty strings", () => {
  assert.equal(config.googleClientId, "");
  assert.equal(config.googleClientSecret, "");
  assert.equal(config.googleRefreshToken, "");
  assert.equal(config.googleRedirectUri, "");
  assert.equal(config.geminiApiKey, "");
  assert.equal(config.githubWebhookSecret, "");
});

test("creating config without any token does not throw", () => {
  const empty = createConfig({}, noStoredToken);
  assert.equal(empty.discordGuildId, "");
  assert.equal(empty.publicBaseUrl, "");
  assert.equal(empty.googleRefreshToken, "");
  assert.equal(empty.mobileOpsOwnerDiscordIds, "");
  assert.equal(empty.mobileOpsDatabase, "data/mobile-commands.sqlite");
  assert.equal(empty.mobileOpsOwnerApiToken, "");
  assert.equal(empty.mobileOpsJebrisApiToken, "");
  assert.equal(empty.mobileOpsCliApiToken, "");
  assert.equal(empty.mobileOpsMcpApiToken, "");
  assert.equal(empty.mobileOpsWorkerId, "");
  assert.equal(empty.mobileOpsWorkerToken, "");
  assert.equal(empty.modelOwnerDiscordIds, "");
  assert.equal(empty.codexExecutionEnabled, false);
  assert.equal(empty.codexWorkspaces, "");
  assert.equal(empty.codexModelWorkspace, "");
  assert.equal(empty.codexCliJs, "");
  assert.equal(empty.codexJobsDatabase, "data/codex-jobs.sqlite");
  assert.equal(empty.projectWorkflowEnabled, false);
  assert.equal(empty.projectWorkflowDatabase, "data/project-workflows.sqlite");
  assert.equal(empty.projectGitHubReviewEnabled, false);
  assert.equal(empty.projectGitHubWritesEnabled, false);
  assert.equal(empty.projectGitHubRepositories, "");
  assert.equal(empty.projectGitHubCacheDatabase, "data/project-github-cache.sqlite");
  assert.equal(empty.guinyoonDiscordClientId, "");
});

test("project GitHub review is opt-in and keeps its read-only credential separate", () => {
  const disabled = createConfig({}, noStoredToken);
  assert.equal(disabled.githubReadOnlyToken, "");
  assert.equal(disabled.projectGitHubReviewEnabled, false);
  const configured = createConfig({
    GITHUB_READONLY_TOKEN: "read-only-test-token",
    PROJECT_GITHUB_REVIEW_ENABLED: "true",
    PROJECT_GITHUB_WRITES_ENABLED: "true",
    PROJECT_GITHUB_REPOSITORIES: "guinyoon/career-on,guinyoon/iseol-bot",
    PROJECT_GITHUB_CACHE_DATABASE: "data/test-project-github.sqlite",
  }, noStoredToken);
  assert.equal(configured.githubReadOnlyToken, "read-only-test-token");
  assert.equal(configured.projectGitHubReviewEnabled, true);
  assert.equal(configured.projectGitHubWritesEnabled, true);
  assert.equal(configured.projectGitHubRepositories, "guinyoon/career-on,guinyoon/iseol-bot");
  assert.equal(configured.projectGitHubCacheDatabase, "data/test-project-github.sqlite");
  assert.equal(createConfig({ PROJECT_GITHUB_REVIEW_ENABLED: "TRUE" }, noStoredToken).projectGitHubReviewEnabled, false);
  assert.equal(createConfig({ PROJECT_GITHUB_WRITES_ENABLED: "TRUE" }, noStoredToken).projectGitHubWritesEnabled, false);
});

test("local Codex execution is opt-in and takes its workspace mapping from trusted host config", () => {
  const configured = createConfig({
    CODEX_EXECUTION_ENABLED: "true",
    CODEX_WORKSPACES: '{"career-on":"C:/workspace/career-on"}',
    CODEX_MODEL_WORKSPACE: "career-on",
    CODEX_CLI_JS: "C:/tools/codex.js",
    CODEX_JOBS_DATABASE: "data/test-codex.sqlite",
  }, noStoredToken);
  assert.equal(configured.codexExecutionEnabled, true);
  assert.equal(configured.codexWorkspaces, '{"career-on":"C:/workspace/career-on"}');
  assert.equal(configured.codexModelWorkspace, "career-on");
  assert.equal(configured.codexCliJs, "C:/tools/codex.js");
  assert.equal(configured.codexJobsDatabase, "data/test-codex.sqlite");
  assert.equal(createConfig({ CODEX_EXECUTION_ENABLED: "TRUE" }, noStoredToken).codexExecutionEnabled, false);
});

test("project workflow automation is opt-in and uses a trusted host database path", () => {
  const disabled = createConfig({}, noStoredToken);
  assert.equal(disabled.projectWorkflowEnabled, false);
  const enabled = createConfig({ PROJECT_WORKFLOW_ENABLED: "true", PROJECT_WORKFLOW_DATABASE: "/var/lib/guinyoon/workflows.sqlite" }, noStoredToken);
  assert.equal(enabled.projectWorkflowEnabled, true);
  assert.equal(enabled.projectWorkflowDatabase, "/var/lib/guinyoon/workflows.sqlite");
  assert.equal(createConfig({ PROJECT_WORKFLOW_ENABLED: "TRUE" }, noStoredToken).projectWorkflowEnabled, false);
});

test("model owner IDs and second Discord application ID are optional configuration only", () => {
  const configured = createConfig({ MODEL_OWNER_DISCORD_IDS: "12345678901234567", GUINYOON_DISCORD_CLIENT_ID: "23456789012345678" }, noStoredToken);
  assert.equal(configured.modelOwnerDiscordIds, "12345678901234567");
  assert.equal(configured.guinyoonDiscordClientId, "23456789012345678");
  assert.equal(createConfig({}, noStoredToken).modelOwnerDiscordIds, "");
});

test("dual-bot command registration stays disabled and keeps the second app credential separate", () => {
  const empty = createConfig({}, noStoredToken);
  assert.equal(empty.dualBotDebateEnabled, false);
  assert.equal(empty.dualBotDebateCommandsEnabled, false);
  assert.equal(empty.guinyoonDiscordToken, "");

  const configured = createConfig({
    DUAL_BOT_DEBATE_ENABLED: "true",
    DUAL_BOT_DEBATE_COMMANDS_ENABLED: "true",
    GUINYOON_DISCORD_TOKEN: "synthetic-guinyoon-token",
    GUINYOON_DISCORD_CLIENT_ID: "23456789012345678",
  }, noStoredToken);
  assert.equal(configured.dualBotDebateEnabled, true);
  assert.equal(configured.dualBotDebateCommandsEnabled, true);
  assert.equal(configured.guinyoonDiscordToken, "synthetic-guinyoon-token");
  assert.equal(configured.guinyoonDiscordClientId, "23456789012345678");
  assert.equal(createConfig({ DUAL_BOT_DEBATE_ENABLED: "TRUE" }, noStoredToken).dualBotDebateEnabled, false);
  assert.equal(createConfig({ DUAL_BOT_DEBATE_COMMANDS_ENABLED: "TRUE" }, noStoredToken).dualBotDebateCommandsEnabled, false);
});

test("Jebris mobile command token is optional and remains unset by default", () => {
  assert.equal(createConfig({ MOBILE_OPS_JEBRIS_API_TOKEN: "synthetic-jebris-token" }, noStoredToken).mobileOpsJebrisApiToken, "synthetic-jebris-token");
  assert.equal(createConfig({}, noStoredToken).mobileOpsJebrisApiToken, "");
});

test("CLI and MCP mobile command tokens are separate optional credentials", () => {
  const configured = createConfig({ MOBILE_OPS_CLI_API_TOKEN: "synthetic-cli-token", MOBILE_OPS_MCP_API_TOKEN: "synthetic-mcp-token" }, noStoredToken);
  assert.equal(configured.mobileOpsCliApiToken, "synthetic-cli-token");
  assert.equal(configured.mobileOpsMcpApiToken, "synthetic-mcp-token");
  assert.equal(createConfig({}, noStoredToken).mobileOpsCliApiToken, "");
  assert.equal(createConfig({}, noStoredToken).mobileOpsMcpApiToken, "");
});

test("reading the Discord token without DISCORD_TOKEN fails with the original message", () => {
  const empty = createConfig({}, noStoredToken);
  assert.throws(() => empty.discordToken, { message: "DISCORD_TOKEN 환경변수가 필요합니다." });
});

test("reading the Discord token checks every core value in the original order", () => {
  const noClient = createConfig({ DISCORD_TOKEN: FAKE, GITHUB_TOKEN: FAKE }, noStoredToken);
  assert.throws(() => noClient.discordToken, { message: "DISCORD_CLIENT_ID 환경변수가 필요합니다." });
  const noGitHub = createConfig({ DISCORD_TOKEN: FAKE, DISCORD_CLIENT_ID: FAKE }, noStoredToken);
  assert.throws(() => noGitHub.discordToken, { message: "GITHUB_TOKEN 환경변수가 필요합니다." });
  assert.throws(() => noGitHub.githubToken, { message: "GITHUB_TOKEN 환경변수가 필요합니다." });

  const core = createConfig({ DISCORD_TOKEN: ` ${FAKE} `, DISCORD_CLIENT_ID: "client-not-real", GITHUB_TOKEN: FAKE }, noStoredToken);
  assert.equal(core.discordToken, FAKE);
  assert.equal(core.discordClientId, "client-not-real");
  assert.equal(core.githubToken, FAKE);
});

test("core config loads without Figma and Notion tokens", () => {
  const core = createConfig({ DISCORD_TOKEN: FAKE, DISCORD_CLIENT_ID: FAKE, GITHUB_TOKEN: FAKE }, noStoredToken);
  assert.equal(core.discordToken, FAKE);
});

test("using Figma without FIGMA_TOKEN fails with a clear error at use time", () => {
  const withoutFigma = createConfig({ NOTION_TOKEN: FAKE }, noStoredToken);
  assert.throws(() => withoutFigma.figmaToken, /^Error: FIGMA_TOKEN 환경변수가 필요합니다\. Figma 연동/);
  assert.equal(withoutFigma.notionToken, FAKE);
  assert.equal(createConfig({ FIGMA_TOKEN: FAKE }, noStoredToken).figmaToken, FAKE);
});

test("using Notion without NOTION_TOKEN fails with a clear error at use time", () => {
  const withoutNotion = createConfig({ FIGMA_TOKEN: FAKE }, noStoredToken);
  assert.throws(() => withoutNotion.notionToken, /^Error: NOTION_TOKEN 환경변수가 필요합니다\. Notion 연동/);
  assert.equal(withoutNotion.figmaToken, FAKE);
  assert.equal(createConfig({ NOTION_TOKEN: FAKE }, noStoredToken).notionToken, FAKE);
});

test("starting the real bot without DISCORD_TOKEN fails fast with the original message", () => {
  // 빈 임시 폴더에서 실행하고 DOTENV_CONFIG_PATH를 없는 파일로 돌려서 로컬 .env의 실제 토큰을 절대 읽지 않는다.
  // 값을 빈 문자열로 두면 dotenv가 덮어쓰지 않는다. 토큰이 없으므로 login(네트워크)까지 가지 않는다.
  const cwd = mkdtempSync(join(tmpdir(), "iseol-config-"));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const name of ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "GITHUB_TOKEN", "FIGMA_TOKEN", "NOTION_TOKEN"]) env[name] = "";
    env.DOTENV_CONFIG_PATH = join(cwd, "missing.env");
    delete env.NODE_TEST_CONTEXT;

    const entry = fileURLToPath(new URL("../src/index.ts", import.meta.url));
    const result = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), entry], {
      cwd,
      env,
      encoding: "utf8",
      timeout: 120_000,
    });

    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DISCORD_TOKEN 환경변수가 필요합니다\./);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
