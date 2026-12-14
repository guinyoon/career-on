import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Client, EmbedBuilder, TextChannel } from "discord.js";
import { config, type Config } from "../config.js";
import { FigmaWebhookService, NO_FIGMA_VERSION, type FigmaComment, type FigmaVersion } from "./figma.js";
import { NotionService, type NotionPageSnapshot } from "./notion.js";
import { findProject, listProjects, updateProject, type StoredProject } from "./projects.js";
import { CalendarStateStore } from "./calendar/calendar-state.js";
import { GoogleCalendarService } from "./calendar/google-calendar.js";
import {
  GoogleOAuthTokenStore,
  buildGoogleOAuthRedirectUri,
  consumeGoogleOAuthSession,
  exchangeGoogleAuthorizationCode,
} from "./calendar/google-oauth.js";
import { GitHubScheduleSyncService } from "./github-schedule-sync.js";
import { GitHubDeliveryStore, deliveryRetentionMs, shouldReviewPullRequestAction, verifyGitHubSignature } from "./github-webhook.js";
import { DEFAULT_DELIVERY_DATABASE, resolveDeliveryRetentionDays } from "./github-webhook-operations.js";
import { refreshProjectHubForProject } from "./project-experience/project-hub.js";
import { safeErrorType } from "./safe-error.js";
import { GeminiReviewProvider } from "./review/gemini-review-provider.js";
import { GitHubReviewService } from "./review/github-review.js";
import { createMobileCommandApi, type MobileCommandApiOptions } from "./mobile-command-api.js";
import { createRoleTaskApi, type RoleTaskApiOptions } from "./role-task-api.js";

const POLL_INTERVAL_MS = 5 * 60 * 1000;

type FigmaPoller = Pick<FigmaWebhookService, "listNamedVersions" | "listComments">;
type NotionPoller = Pick<NotionService, "getPage">;
type PollingConfig = Pick<Config, "hasFigmaToken" | "figmaToken" | "hasNotionToken" | "notionToken">;

export function integrationHealthPayload(): { ok: true; service: "iseol" } {
  return { ok: true, service: "iseol" };
}

async function getFigmaChannel(client: Client, project: StoredProject): Promise<TextChannel | null> {
  if (!project.figmaChannelId) return null;

  const channel = await client.channels.fetch(project.figmaChannelId).catch(() => null);
  if (!(channel instanceof TextChannel)) {
    console.warn(`Figma 알림 채널을 찾지 못했습니다: ${project.figmaChannelId}`);
    return null;
  }

  return channel;
}

async function getNotionChannel(client: Client, project: StoredProject): Promise<TextChannel | null> {
  if (!project.notionChannelId) return null;

  const channel = await client.channels.fetch(project.notionChannelId).catch(() => null);
  if (!(channel instanceof TextChannel)) {
    console.warn(`Notion 알림 채널을 찾지 못했습니다: ${project.notionChannelId}`);
    return null;
  }

  return channel;
}

async function notifyVersion(client: Client, project: StoredProject, version: FigmaVersion): Promise<void> {
  const channel = await getFigmaChannel(client, project);
  if (!channel) return;

  const fields = [
    { name: "버전", value: version.label || "이름 없음", inline: true },
    { name: "작성자", value: version.user?.handle || "알 수 없음", inline: true },
  ];

  if (version.description?.trim()) {
    fields.push({ name: "설명", value: version.description.trim().slice(0, 1024), inline: false });
  }

  const embed = new EmbedBuilder()
    .setTitle("🎨 Figma 디자인 버전 업데이트")
    .setDescription(`**${project.name}** 프로젝트에 새 이름 있는 버전이 생성되었습니다.`)
    .addFields(fields);

  if (project.figmaUrl) embed.setURL(project.figmaUrl);
  const createdAt = new Date(version.created_at);
  if (!Number.isNaN(createdAt.getTime())) embed.setTimestamp(createdAt);
  await channel.send({ embeds: [embed] });
}

async function notifyComment(client: Client, project: StoredProject, comment: FigmaComment): Promise<void> {
  const channel = await getFigmaChannel(client, project);
  if (!channel) return;

  const message = comment.message?.trim() || "댓글 내용을 불러올 수 없습니다.";
  const embed = new EmbedBuilder()
    .setTitle(comment.parent_id ? "↩️ Figma 새 답글" : "💬 Figma 새 댓글")
    .setDescription(message.slice(0, 4096))
    .addFields(
      { name: "작성자", value: comment.user?.handle || "알 수 없음", inline: true },
      { name: "프로젝트", value: project.name, inline: true },
    );

  if (project.figmaUrl) embed.setURL(project.figmaUrl);
  const createdAt = new Date(comment.created_at);
  if (!Number.isNaN(createdAt.getTime())) embed.setTimestamp(createdAt);
  await channel.send({ embeds: [embed] });
}

async function notifyNotionUpdate(client: Client, project: StoredProject, page: NotionPageSnapshot): Promise<void> {
  const channel = await getNotionChannel(client, project);
  if (!channel) return;

  const embed = new EmbedBuilder()
    .setTitle("📝 Notion 기능명세서 업데이트")
    .setDescription(`**${project.name}** 프로젝트의 기능명세서가 수정되었습니다.`);

  if (project.notionUrl) embed.setURL(project.notionUrl);
  const editedAt = new Date(page.last_edited_time);
  if (!Number.isNaN(editedAt.getTime())) embed.setTimestamp(editedAt);
  await channel.send({ embeds: [embed] });
}

async function pollProjectVersions(client: Client, figma: FigmaPoller, project: StoredProject): Promise<void> {
  if (!project.figmaFileKey || !project.figmaChannelId) return;

  const versions = await figma.listNamedVersions(project.figmaFileKey);
  const latest = versions.at(-1);
  if (!latest) return;

  const cursor = project.figmaLastVersionId ?? project.figmaWebhookId;
  if (!cursor) {
    await updateProject(project.id, { figmaLastVersionId: latest.id, figmaWebhookId: latest.id });
    return;
  }

  let newVersions: FigmaVersion[] = [];
  if (cursor === NO_FIGMA_VERSION) {
    newVersions = versions;
  } else {
    const cursorIndex = versions.findIndex((version) => version.id === cursor);
    if (cursorIndex < 0) {
      await updateProject(project.id, { figmaLastVersionId: latest.id, figmaWebhookId: latest.id });
      return;
    }
    newVersions = versions.slice(cursorIndex + 1);
  }

  for (const version of newVersions) {
    await notifyVersion(client, project, version);
    await updateProject(project.id, { figmaLastVersionId: version.id, figmaWebhookId: version.id });
  }
}

async function pollProjectComments(client: Client, figma: FigmaPoller, project: StoredProject): Promise<void> {
  if (!project.figmaFileKey || !project.figmaChannelId) return;

  const comments = await figma.listComments(project.figmaFileKey);
  const currentIds = comments.map((comment) => comment.id);
  if (!project.figmaKnownCommentIds) {
    await updateProject(project.id, { figmaKnownCommentIds: currentIds });
    return;
  }

  const knownIds = new Set(project.figmaKnownCommentIds);
  const newComments = comments.filter((comment) => !knownIds.has(comment.id));
  for (const comment of newComments) {
    await notifyComment(client, project, comment);
    knownIds.add(comment.id);
    await updateProject(project.id, { figmaKnownCommentIds: [...knownIds] });
  }
  await updateProject(project.id, { figmaKnownCommentIds: currentIds });
}

async function pollProjectNotion(client: Client, notion: NotionPoller, project: StoredProject): Promise<void> {
  if (!project.notionPageId || !project.notionChannelId) return;

  const page = await notion.getPage(project.notionPageId);
  const previous = project.notionLastEditedTime;
  if (!previous) {
    await updateProject(project.id, { notionLastEditedTime: page.last_edited_time });
    return;
  }
  if (page.last_edited_time === previous) return;

  const previousTime = new Date(previous).getTime();
  const currentTime = new Date(page.last_edited_time).getTime();
  if (!Number.isNaN(previousTime) && !Number.isNaN(currentTime) && currentTime <= previousTime) {
    await updateProject(project.id, { notionLastEditedTime: page.last_edited_time });
    return;
  }

  await notifyNotionUpdate(client, project, page);
  await updateProject(project.id, { notionLastEditedTime: page.last_edited_time });
}

export type PollAllProjectsDeps = {
  config?: PollingConfig;
  listProjects?: () => Promise<StoredProject[]>;
  createFigma?: (token: string) => FigmaPoller;
  createNotion?: (token: string) => NotionPoller;
};

/** 토큰이 없어 감시하지 않는 선택 연동 이름. Figma·Notion은 선택 기능이다. */
export function skippedPollingIntegrations(cfg: PollingConfig): Array<"Figma" | "Notion"> {
  const skipped: Array<"Figma" | "Notion"> = [];
  if (!cfg.hasFigmaToken) skipped.push("Figma");
  if (!cfg.hasNotionToken) skipped.push("Notion");
  return skipped;
}

/**
 * 모든 프로젝트의 Figma 버전·댓글과 Notion 수정을 확인한다.
 * 토큰이 없는 연동만 건너뛰고 나머지는 계속 확인한다. 토큰이 없다고 던지지 않는다.
 */
export async function pollAllProjects(
  client: Client,
  deps: PollAllProjectsDeps = {},
): Promise<{ skipped: Array<"Figma" | "Notion"> }> {
  const cfg = deps.config ?? config;
  const createFigma = deps.createFigma ?? ((token: string) => new FigmaWebhookService(token));
  const createNotion = deps.createNotion ?? ((token: string) => new NotionService(token));
  const figma = cfg.hasFigmaToken ? createFigma(cfg.figmaToken) : null;
  const notion = cfg.hasNotionToken ? createNotion(cfg.notionToken) : null;
  const skipped = skippedPollingIntegrations(cfg);
  if (!figma && !notion) return { skipped };

  const projects = await (deps.listProjects ?? listProjects)();

  for (const project of projects) {
    if (figma) {
      try { await pollProjectVersions(client, figma, project); }
      catch (error) { console.error("Figma version poll failed", safeErrorType(error)); }
      try { await pollProjectComments(client, figma, project); }
      catch (error) { console.error("Figma comment poll failed", safeErrorType(error)); }
    }
    if (notion) {
      try { await pollProjectNotion(client, notion, project); }
      catch (error) { console.error("Notion poll failed", safeErrorType(error)); }
    }
  }
  return { skipped };
}

function repositoryName(project: StoredProject, side: "frontend" | "backend"): string {
  const repo = project[side];
  return (repo.owner + "/" + repo.repo).toLowerCase();
}

async function projectForRepository(fullName: string): Promise<{ project: StoredProject; side: "frontend" | "backend" } | null> {
  const target = fullName.toLowerCase();
  for (const project of await listProjects()) {
    if (repositoryName(project, "frontend") === target) return { project, side: "frontend" };
    if (repositoryName(project, "backend") === target) return { project, side: "backend" };
  }
  return null;
}

async function notifyGitHubAutomation(client: Client, project: StoredProject, side: "frontend" | "backend", text: string): Promise<void> {
  const channelId = side === "frontend" ? project.frontendLogChannelId : project.backendLogChannelId;
  if (!channelId) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (channel instanceof TextChannel) await channel.send(text).catch(() => undefined);
}

export async function dispatchGitHubAutomation(client: Client, event: string, payload: any): Promise<void> {
  const fullName = payload?.repository?.full_name;
  if (typeof fullName !== "string") return;
  const resolved = await projectForRepository(fullName);
  if (!resolved) return;
  const { project, side } = resolved;

  if (event === "pull_request" && shouldReviewPullRequestAction(String(payload.action ?? ""))) {
    const pullNumber = Number(payload?.pull_request?.number ?? payload?.number);
    const headSha = String(payload?.pull_request?.head?.sha ?? "");
    if (!Number.isInteger(pullNumber) || !headSha) return;
    if (!config.geminiApiKey) {
      await notifyGitHubAutomation(client, project, side, "⚠️ PR 자동 리뷰를 건너뜀: GEMINI_API_KEY가 설정되지 않았습니다.");
      return;
    }
    try {
      const reviewer = new GitHubReviewService(config.githubToken, new GeminiReviewProvider(config.geminiApiKey));
      const result = await reviewer.reviewPullRequest(fullName, pullNumber, headSha);
      if (!result.skipped) await notifyGitHubAutomation(client, project, side, "🤖 PR #" + pullNumber + " 이설 코드리뷰 완료 · inline " + result.findings + "개");
    } catch (error) {
      console.error("PR 자동 리뷰 실패 (" + fullName + "#" + pullNumber + ")");
      await notifyGitHubAutomation(client, project, side, "❌ PR #" + pullNumber + " 이설 코드리뷰 실패 · 서버 로그를 확인해주세요.");
      throw error;
    }
    return;
  }

  if (event === "milestone" && project.calendarId) {
    if (!config.googleClientId || !config.googleClientSecret || !config.googleRefreshToken) return;
    const milestone = payload?.milestone;
    if (!milestone || typeof milestone.number !== "number") return;
    const service = new GitHubScheduleSyncService(
      new GoogleCalendarService(config.googleClientId, config.googleClientSecret, config.googleRefreshToken, config.googleRedirectUri),
      new CalendarStateStore(),
    );
    await service.syncMilestone(project.id, project.calendarId, fullName, {
      number: milestone.number,
      title: String(milestone.title ?? ("Milestone #" + milestone.number)),
      dueOn: typeof milestone.due_on === "string" ? milestone.due_on : null,
      state: milestone.state === "closed" || payload.action === "deleted" ? "closed" : "open",
      htmlUrl: String(milestone.html_url ?? ""),
    });
  }
}

function htmlResponse(res: ServerResponse, status: number, title: string, message: string): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;padding:40px;max-width:640px;margin:auto"><h1>${title}</h1><p>${message}</p></body></html>`);
}

async function handleGoogleOAuthCallback(client: Client, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const redirectUri = buildGoogleOAuthRedirectUri(config.publicBaseUrl, config.googleRedirectUri);
    if (!config.googleClientId || !config.googleClientSecret || !redirectUri) {
      htmlResponse(res, 503, "연결 준비 필요", "이설 서버의 Google OAuth 설정을 먼저 완료해주세요.");
      return;
    }

    const requestUrl = new URL(req.url ?? "/", config.publicBaseUrl || "http://localhost");
    const state = requestUrl.searchParams.get("state") ?? "";
    const code = requestUrl.searchParams.get("code") ?? "";
    const oauthError = requestUrl.searchParams.get("error") ?? "";
    if (oauthError) {
      htmlResponse(res, 400, "Google Calendar 연결 취소", "권한 승인이 취소되었습니다. Discord에서 다시 시도해주세요.");
      return;
    }
    const session = state ? consumeGoogleOAuthSession(state) : null;
    if (!session || !code) {
      htmlResponse(res, 400, "연결 요청 만료", "Discord에서 Calendar 연결 버튼을 다시 눌러주세요.");
      return;
    }
    const tokenStore = new GoogleOAuthTokenStore();
    if (!tokenStore.keyReady()) {
      console.warn("Google Calendar OAuth callback 거부: GOOGLE_TOKEN_KEY가 없어 refresh token을 암호화 저장할 수 없습니다.");
      htmlResponse(res, 503, "연결 준비 필요", "이설 서버의 Google token 암호화 키 설정을 먼저 완료해주세요.");
      return;
    }

    const project = await findProject(session.projectId);
    if (!project || project.guildId !== session.guildId) {
      htmlResponse(res, 404, "프로젝트 없음", "연결할 프로젝트를 찾을 수 없습니다.");
      return;
    }

    const refreshToken = await exchangeGoogleAuthorizationCode({
      clientId: config.googleClientId,
      clientSecret: config.googleClientSecret,
      redirectUri,
      code,
    });
    await tokenStore.saveRefreshToken(refreshToken);
    config.googleRefreshToken = refreshToken;

    let latest = project;
    if (!project.calendarId) {
      const calendar = await new GoogleCalendarService(
        config.googleClientId,
        config.googleClientSecret,
        refreshToken,
        redirectUri,
      ).createProjectCalendar(project.name);
      latest = await updateProject(project.id, { calendarId: calendar.id, calendarUrl: calendar.url }) ?? project;
    }
    await refreshProjectHubForProject(client, latest).catch(() => false);

    console.log(`Google Calendar OAuth 연결 완료 (${project.name}/${session.userId})`);
    htmlResponse(res, 200, "✅ Google Calendar 연결 완료", "Calendar가 프로젝트에 연결되었습니다. Discord로 돌아가면 바로 사용할 수 있습니다.");
  } catch (error) {
    console.error("Google Calendar OAuth callback failed", safeErrorType(error));
    htmlResponse(res, 500, "연결 실패", "Google Calendar 연결에 실패했습니다. Discord에서 다시 시도하거나 관리자에게 문의해주세요.");
  }
}

// Loopback by default; a container or approved reverse proxy opts in via WEBHOOK_HOST.
export function resolveWebhookHost(env: Record<string, string | undefined> = process.env): string {
  return env.WEBHOOK_HOST?.trim() || "127.0.0.1";
}

type IntegrationHttpOptions = {
  host?: string;
  port?: number;
  githubSecret?: string;
  deliveryDatabase?: string;
  dispatchGitHub?: (event: string, payload: unknown) => Promise<void>;
  mobileApi?: MobileCommandApiOptions;
  roleTaskApi?: RoleTaskApiOptions;
};

export function startIntegrationHttpServer(client: Client, options: IntegrationHttpOptions = {}): Server {
  const redirectUri = buildGoogleOAuthRedirectUri(config.publicBaseUrl, config.googleRedirectUri);
  const googleEnabled = Boolean(config.googleClientId && config.googleClientSecret && redirectUri);
  const githubSecret = options.githubSecret ?? config.githubWebhookSecret;
  const githubEnabled = Boolean(githubSecret);
  const host = options.host ?? resolveWebhookHost();
  const dispatchGitHub = options.dispatchGitHub ?? ((event, payload) => dispatchGitHubAutomation(client, event, payload));
  const mobileApi = options.mobileApi ? createMobileCommandApi(options.mobileApi) : undefined;
  const roleTaskApi = options.roleTaskApi ? createRoleTaskApi(options.roleTaskApi) : undefined;
  let deliveries: GitHubDeliveryStore | undefined;
  if (githubEnabled) {
    const path = options.deliveryDatabase ?? (process.env.GITHUB_DELIVERY_DATABASE?.trim() || DEFAULT_DELIVERY_DATABASE);
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    // Invalid GITHUB_DELIVERY_RETENTION_DAYS fails closed at startup instead of silently forgetting deliveries.
    deliveries = new GitHubDeliveryStore(path, { retentionMs: deliveryRetentionMs(resolveDeliveryRetentionDays()) });
  }

  let googleCallbackPath = "/google/oauth/callback";
  if (redirectUri) {
    try { googleCallbackPath = new URL(redirectUri).pathname; } catch { /* use default */ }
  }

  const port = options.port ?? Number(process.env.WEBHOOK_PORT || process.env.PORT || "8787");
  const server = createServer((req, res) => {
    const path = req.url?.split("?")[0] ?? "/";
    if (req.method === "GET" && path === "/healthz") {
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(integrationHealthPayload()));
      return;
    }

    if (path.startsWith("/v1/mobile/") || path.startsWith("/v1/remote/")) {
      if (!mobileApi) { res.writeHead(404).end("not found"); return; }
      void mobileApi(req, res);
      return;
    }

    if (path.startsWith("/v1/role-tasks/")) {
      if (!roleTaskApi) { res.writeHead(404).end("not found"); return; }
      void roleTaskApi(req, res);
      return;
    }

    if (req.method === "GET" && googleEnabled && path === googleCallbackPath) {
      void handleGoogleOAuthCallback(client, req, res);
      return;
    }

    const deliveryStore = deliveries;
    if (req.method !== "POST" || path !== "/github/events" || !deliveryStore) {
      res.writeHead(404).end("not found");
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) { tooLarge = true; return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) { res.writeHead(413).end("payload too large"); return; }
      const body = Buffer.concat(chunks);
      const signature = req.headers["x-hub-signature-256"];
      if (typeof signature !== "string" || !verifyGitHubSignature(githubSecret, body, signature)) {
        res.writeHead(401).end("invalid signature");
        return;
      }
      let payload: unknown;
      try { payload = JSON.parse(body.toString("utf8")); }
      catch { res.writeHead(400).end("invalid json"); return; }
      const event = req.headers["x-github-event"];
      const delivery = req.headers["x-github-delivery"];
      if (typeof event !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(event)
          || typeof delivery !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(delivery)) {
        res.writeHead(400).end("invalid delivery headers");
        return;
      }
      const deliveryId = delivery.toLowerCase();
      try {
        const claim = deliveryStore.claim(deliveryId, event, body);
        if (claim === "conflict") { res.writeHead(409).end("delivery conflict"); return; }
        if (claim === "duplicate") { res.writeHead(202).end("accepted"); return; }
      } catch {
        console.error("GitHub webhook delivery 기록 실패");
        res.writeHead(503).end("delivery store unavailable");
        return;
      }
      res.writeHead(202).end("accepted");
      // Keep an admitted delivery claimed even if an external effect has an unknown outcome.
      void dispatchGitHub(event, payload).then(
        () => deliveryStore.finish(deliveryId, "completed"),
        () => {
          console.error("GitHub webhook 처리 결과 미확인", deliveryId);
          deliveryStore.finish(deliveryId, "unknown");
        },
      ).catch(() => console.error("GitHub webhook 처리 상태 기록 실패", deliveryId));
    });
  });

  server.once("close", () => { deliveries?.close(); options.roleTaskApi?.ledger.close(); });
  server.listen(port, host, () => {
    const routes = [
      "/healthz",
      githubEnabled ? "/github/events" : null,
      googleEnabled ? googleCallbackPath : null,
    ].filter(Boolean).join(", ");
    console.log(`Integration HTTP server listening: ${host}:${port} · ${routes}`);
  });
  return server;
}

export function startWebhookServer(client: Client, mobileApi?: MobileCommandApiOptions, roleTaskApi?: RoleTaskApiOptions): NodeJS.Timeout {
  startIntegrationHttpServer(client, { ...(mobileApi ? { mobileApi } : {}), ...(roleTaskApi ? { roleTaskApi } : {}) });
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try { await pollAllProjects(client); }
    finally { running = false; }
  };

  void run();
  const timer = setInterval(() => void run(), POLL_INTERVAL_MS);
  const watched = [
    config.hasFigmaToken ? "Figma 버전/댓글" : null,
    config.hasNotionToken ? "Notion 수정" : null,
  ].filter(Boolean).join(" + ");
  if (watched) console.log(`${watched} 감시 시작: 5분 간격`);
  for (const name of skippedPollingIntegrations(config)) {
    console.log(`${name} 감시 건너뜀: ${name.toUpperCase()}_TOKEN이 설정되지 않았습니다.`);
  }
  return timer;
}
