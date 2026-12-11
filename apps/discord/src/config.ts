import "dotenv/config";
import { GoogleOAuthTokenStore } from "./services/calendar/google-token-store.js";

type Env = Record<string, string | undefined>;

function read(env: Env, name: string): string {
  return env[name]?.trim() ?? "";
}

function missing(name: string, feature?: string): Error {
  // 핵심 값의 메시지는 기존 문구를 그대로 유지한다. 선택 기능은 어떤 연동에 필요한지 덧붙인다.
  return new Error(feature
    ? `${name} 환경변수가 필요합니다. ${feature} 연동을 사용하려면 ${name}을(를) 설정하세요.`
    : `${name} 환경변수가 필요합니다.`);
}

// 저장된 refresh token은 GOOGLE_TOKEN_KEY로 암호화되어 있다. 키가 없으면 ""(Calendar 연동 꺼짐).
function storedGoogleRefreshToken(env: Env): string {
  return new GoogleOAuthTokenStore({ env }).loadSync().refreshToken;
}

// 봇 실행에 꼭 필요한 값. 선언 순서가 곧 검사 순서다.
const CORE_REQUIRED = ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "GITHUB_TOKEN"] as const;

export interface ConfigOptions {
  readStoredGoogleRefreshToken?: () => string;
}

/**
 * 환경변수에서 설정을 만든다. 값이 없어도 생성은 실패하지 않는다.
 * 필수 값은 처음 읽을 때 검사한다. 그래서 설정이 필요 없는 모듈을 import하는 테스트는 토큰 없이 돈다.
 *
 * - `discordToken`을 읽으면 핵심 필수 값(DISCORD_TOKEN → DISCORD_CLIENT_ID → GITHUB_TOKEN)을 모두 검사한다.
 *   봇(`index.ts`)과 명령 등록(`register-commands.ts`)은 시작할 때 이 값을 읽으므로 예전처럼 즉시 실패한다.
 * - `figmaToken`, `notionToken`은 선택 기능용이다. 없으면 해당 기능을 쓰는 시점에 명확한 오류를 던진다.
 *   선택 연동을 건너뛸지 판단할 때는 던지지 않는 `hasFigmaToken`, `hasNotionToken`을 쓴다.
 */
export function createConfig(env: Env = process.env, options: ConfigOptions = {}) {
  const values = {
    discordToken: read(env, "DISCORD_TOKEN"),
    discordClientId: read(env, "DISCORD_CLIENT_ID"),
    githubToken: read(env, "GITHUB_TOKEN"),
    githubReadOnlyToken: read(env, "GITHUB_READONLY_TOKEN"),
    figmaToken: read(env, "FIGMA_TOKEN"),
    notionToken: read(env, "NOTION_TOKEN"),
  };
  const coreValues: Record<(typeof CORE_REQUIRED)[number], string> = {
    DISCORD_TOKEN: values.discordToken,
    DISCORD_CLIENT_ID: values.discordClientId,
    GITHUB_TOKEN: values.githubToken,
  };

  const requireCore = (): void => {
    for (const name of CORE_REQUIRED) {
      if (!coreValues[name]) throw missing(name);
    }
  };
  const requireValue = (name: string, value: string, feature?: string): string => {
    if (!value) throw missing(name, feature);
    return value;
  };
  const readStoredToken = options.readStoredGoogleRefreshToken ?? (() => storedGoogleRefreshToken(env));

  return {
    get discordToken(): string {
      requireCore();
      return values.discordToken;
    },
    get discordClientId(): string {
      return requireValue("DISCORD_CLIENT_ID", values.discordClientId);
    },
    get githubToken(): string {
      return requireValue("GITHUB_TOKEN", values.githubToken);
    },
    get figmaToken(): string {
      return requireValue("FIGMA_TOKEN", values.figmaToken, "Figma");
    },
    get notionToken(): string {
      return requireValue("NOTION_TOKEN", values.notionToken, "Notion");
    },
    hasFigmaToken: values.figmaToken !== "",
    hasNotionToken: values.notionToken !== "",
    githubReadOnlyToken: values.githubReadOnlyToken,
    discordGuildId: read(env, "DISCORD_GUILD_ID"),
    figmaWebhookPasscode: read(env, "FIGMA_WEBHOOK_PASSCODE"),
    publicBaseUrl: read(env, "PUBLIC_BASE_URL"),
    googleClientId: read(env, "GOOGLE_CLIENT_ID"),
    googleClientSecret: read(env, "GOOGLE_CLIENT_SECRET"),
    googleRefreshToken: read(env, "GOOGLE_REFRESH_TOKEN") || readStoredToken(),
    googleRedirectUri: read(env, "GOOGLE_REDIRECT_URI"),
    geminiApiKey: read(env, "GEMINI_API_KEY"),
    githubWebhookSecret: read(env, "GITHUB_WEBHOOK_SECRET"),
    mobileOpsOwnerDiscordIds: read(env, "MOBILE_OPS_OWNER_DISCORD_IDS"),
    mobileOpsDatabase: read(env, "MOBILE_OPS_DATABASE") || "data/mobile-commands.sqlite",
    mobileOpsOwnerApiToken: read(env, "MOBILE_OPS_OWNER_API_TOKEN"),
    mobileOpsJebrisApiToken: read(env, "MOBILE_OPS_JEBRIS_API_TOKEN"),
    mobileOpsCliApiToken: read(env, "MOBILE_OPS_CLI_API_TOKEN"),
    mobileOpsMcpApiToken: read(env, "MOBILE_OPS_MCP_API_TOKEN"),
    mobileOpsWorkerId: read(env, "MOBILE_OPS_WORKER_ID"),
    mobileOpsWorkerToken: read(env, "MOBILE_OPS_WORKER_TOKEN"),
    modelOwnerDiscordIds: read(env, "MODEL_OWNER_DISCORD_IDS"),
    codexExecutionEnabled: read(env, "CODEX_EXECUTION_ENABLED") === "true",
    codexWorkspaces: read(env, "CODEX_WORKSPACES"),
    codexModelWorkspace: read(env, "CODEX_MODEL_WORKSPACE"),
    codexCliJs: read(env, "CODEX_CLI_JS"),
    codexJobsDatabase: read(env, "CODEX_JOBS_DATABASE") || "data/codex-jobs.sqlite",
    projectGitHubRepositories: read(env, "PROJECT_GITHUB_REPOSITORIES"),
    projectWorkflowRepository: read(env, "PROJECT_WORKFLOW_REPOSITORY"),
    projectGitHubCacheDatabase: read(env, "PROJECT_GITHUB_CACHE_DATABASE") || "data/project-github-cache.sqlite",
    projectGitHubReviewEnabled: read(env, "PROJECT_GITHUB_REVIEW_ENABLED") === "true",
    projectGitHubWritesEnabled: read(env, "PROJECT_GITHUB_WRITES_ENABLED") === "true",
    projectWorkflowEnabled: read(env, "PROJECT_WORKFLOW_ENABLED") === "true",
    projectWorkflowDatabase: read(env, "PROJECT_WORKFLOW_DATABASE") || "data/project-workflows.sqlite",
    guinyoonDiscordClientId: read(env, "GUINYOON_DISCORD_CLIENT_ID"),
    guinyoonDiscordToken: read(env, "GUINYOON_DISCORD_TOKEN"),
    dualBotDebateEnabled: read(env, "DUAL_BOT_DEBATE_ENABLED") === "true",
    dualBotDebateCommandsEnabled: read(env, "DUAL_BOT_DEBATE_COMMANDS_ENABLED") === "true",
  };
}

export type Config = ReturnType<typeof createConfig>;

export const config: Config = createConfig();
