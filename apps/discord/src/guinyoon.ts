import "dotenv/config";
import { Client, Events, GatewayIntentBits } from "discord.js";
import { handleGuinyoonStatusCommand, type GuinyoonRuntimeStatus } from "./commands/guinyoon-status.js";
import { GPTDiscordAdapter } from "./commands/gpt.js";
import { CodexDiscordAdapter } from "./commands/codex.js";
import { CodexJobService, SQLiteCodexJobStore, createCodexJobCommandAdapter } from "./services/codex-executor/domain.js";
import { createLocalCodexExecutor, parseCodexWorkspaceAllowlist } from "./services/codex-executor/local-cli.js";
import { ChatGPTPlanClient } from "./services/chatgpt-plan.js";
import { startRoleTaskWorkerIfEnabled, type RoleTaskWorkerHandle } from "./services/role-task-runtime.js";
import { createRoleTaskGptHandlers } from "./services/role-task-gpt-handlers.js";
import { createRoleTaskDiscordPublisher } from "./services/role-task-discord-publisher.js";
import { createCodexWorkflowHandler } from "./services/codex-workflow-handler.js";
import type { RoleTaskHandler, RoleTaskWorkerTask } from "./services/role-task-worker.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import { RoleTaskDebateCommandClient } from "./services/role-task-debate-client.js";
import type { RemoteDebateCommand } from "./services/role-task-api.js";

const token = process.env.GUINYOON_DISCORD_TOKEN?.trim();
if (!token) throw new Error("GUINYOON_DISCORD_TOKEN is required");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const ownerIds = new Set((process.env.GUINYOON_OWNER_DISCORD_IDS?.trim() || process.env.MODEL_OWNER_DISCORD_IDS?.trim() || "")
  .split(",").map((value) => value.trim()).filter((value) => /^\d{17,20}$/u.test(value)));
const chatgptClient = new ChatGPTPlanClient();
const gptAdapter = new GPTDiscordAdapter(chatgptClient, ownerIds, () => "guinyoon");
const remoteDebateEnabled = process.env.ROLE_TASK_DEBATE_REMOTE_ENABLED?.trim() === "true";
const remoteDebate = remoteDebateEnabled && process.env.ROLE_TASK_WORKER_ENABLED?.trim() === "true"
  && process.env.ROLE_TASK_WORKER_ROLE?.trim() === "guinyoon"
  ? new RoleTaskDebateCommandClient(process.env.ROLE_TASK_WORKER_TOKEN?.trim() ?? "",
    process.env.ROLE_TASK_WORKER_ID?.trim() ?? "", process.env.ROLE_TASK_COORDINATOR_URL?.trim() ?? "")
  : undefined;
let roleCodexHandler: RoleTaskHandler | undefined;
const codexWorkflowHandler = process.env.CODEX_WORKFLOW_ENABLED?.trim() === "true"
  ? createCodexWorkflowHandler({ ownerIds, role: "guinyoon", cliJsPath: process.env.CODEX_CLI_JS?.trim() || undefined })
  : undefined;
let codexWorkspaceCount = 0;
let getTaskRelayStatus: RoleTaskWorkerHandle["getStatus"] = () => ({ enabled: false });
const codexTaskSchema = z.object({ workspaceId: z.string().min(1).max(120), mode: z.enum(["implement", "troubleshoot", "security-review", "code-review"]),
  plan: z.string().min(1).max(12_000), priorFindings: z.string().max(12_000), planDigest: z.string().regex(/^[a-f0-9]{64}$/u) }).strict();
function createCodexAdapter(): CodexDiscordAdapter {
  if (process.env.CODEX_EXECUTION_ENABLED?.trim() !== "true") return new CodexDiscordAdapter();
  let store: SQLiteCodexJobStore | undefined;
  try {
    const workspaceRoots = parseCodexWorkspaceAllowlist(process.env.CODEX_WORKSPACES?.trim() || "{}");
    store = new SQLiteCodexJobStore(process.env.CODEX_JOBS_DATABASE?.trim() || "data/codex-jobs.sqlite");
    const service = new CodexJobService({
      store,
      allowlist: Object.fromEntries(Object.keys(workspaceRoots).map((id) => [id, ["review", "implement", "test"] as const])),
      executor: createLocalCodexExecutor({ workspaceRoots, cliJsPath: process.env.CODEX_CLI_JS?.trim() || undefined }),
    });
    roleCodexHandler = async (task: RoleTaskWorkerTask, signal: AbortSignal) => {
      if (!task.approval || task.approval.workflowVersion !== task.workflowVersion || !ownerIds.has(task.approval.ownerId)) throw new Error("codex_approval_not_authorized");
      const payload = codexTaskSchema.safeParse(task.payload);
      if (!payload.success || payload.data.planDigest !== task.approval.planDigest
        || createHash("sha256").update(payload.data.plan).digest("hex") !== task.approval.planDigest) throw new Error("invalid_approved_codex_payload");
      const isDevelopment = task.kind === "codex.development";
      if ((isDevelopment && !["implement", "troubleshoot"].includes(payload.data.mode))
        || (!isDevelopment && !["security-review", "code-review"].includes(payload.data.mode))) throw new Error("codex_task_kind_mismatch");
      const mode = payload.data.mode;
      const taskText = [
        `Project workflow ${mode}. Follow only the owner-approved plan whose digest is ${payload.data.planDigest}.`,
        mode === "code-review"
          ? "Inspect actual changed files and relevant diffs in this allowlisted workspace. Return one JSON object: {\"needsChanges\":boolean,\"findings\":[{\"severity\":\"critical|high|medium|low\",\"file\":string,\"snippet\":string,\"summary\":string,\"testEvidence\":string}]}. Do not edit files."
          : "Return concise findings and exact files/commands. Do not deploy, publish, submit, merge, or change external systems.",
        `Approved plan:\n${payload.data.plan.slice(0, 2_500)}`,
        payload.data.priorFindings ? `Prior implementation/review record:\n${payload.data.priorFindings.slice(0, 2_500)}` : "",
      ].filter(Boolean).join("\n\n");
      const principal = { subject: `discord:${task.approval.ownerId}`, scopes: ["codex:run", "codex:read", "codex:cancel"] as const };
      const submitted = service.submit(principal, { idempotencyKey: `role-task:${task.id}`, workspaceId: payload.data.workspaceId,
        action: isDevelopment ? "implement" : "review", task: taskText });
      if (signal.aborted) throw new Error("worker_cancelled");
      const cancel = () => { try { service.cancel(principal, submitted.job.id); } catch { /* already terminal */ } };
      signal.addEventListener("abort", cancel, { once: true });
      let job: Awaited<ReturnType<typeof service.run>>;
      try { job = submitted.job.status === "succeeded" ? submitted.job : await service.run(submitted.job.id); }
      finally { signal.removeEventListener("abort", cancel); }
      if (signal.aborted) throw new Error("worker_cancelled");
      if (job.status !== "succeeded") throw new Error(job.errorCode ?? "codex_job_failed");
      const output = job.result && typeof job.result === "object" ? job.result as Record<string, unknown> : {};
      const summary = typeof output.summary === "string" ? output.summary : "";
      if (!summary) throw new Error("codex_result_missing");
      if (mode !== "code-review") return { ref: `codex-job:${job.id}`, text: summary };
      let review: unknown;
      try { review = JSON.parse(summary.split("\n\nToken usage")[0]!.trim()); } catch { throw new Error("codex_review_result_invalid"); }
      if (!review || typeof review !== "object" || typeof (review as { needsChanges?: unknown }).needsChanges !== "boolean") throw new Error("codex_review_result_invalid");
      return { ref: `codex-job:${job.id}`, text: summary, needsChanges: (review as { needsChanges: boolean }).needsChanges };
    };
    const recovered = service.recoverInterruptedJobs();
    if (recovered) console.warn(`Codex startup closed ${recovered} interrupted job(s)`);
    const jobs = createCodexJobCommandAdapter(service, (userId) => {
      const guildOwnerFallback = client.guilds.cache.size === 1 && [...client.guilds.cache.values()][0]?.ownerId === userId;
      return ownerIds.has(userId) || guildOwnerFallback
        ? { subject: `discord:${userId}`, scopes: ["codex:run", "codex:read", "codex:cancel"] }
        : undefined;
    });
    let draining = false;
    const pending: string[] = [];
    const drain = async () => {
      if (draining) return;
      draining = true;
      try {
        while (pending.length) {
          const id = pending.shift()!;
          try {
            const completed = await service.run(id);
            if (completed.status === "failed") console.warn(`Codex job ${completed.id} failed: ${completed.errorCode ?? "executor_failed"}`);
          } catch { console.warn(`Codex job ${id} could not be started`); }
        }
      } finally { draining = false; }
    };
    codexWorkspaceCount = Object.keys(workspaceRoots).length;
    console.log(`Local Codex executor enabled · ${codexWorkspaceCount} allowlisted workspace(s)`);
    return new CodexDiscordAdapter({ jobs, onQueued: (id) => { pending.push(id); void drain(); } });
  } catch (error) {
    store?.close();
    const code = error instanceof Error ? error.message.replace(/[^A-Za-z0-9_:-]/gu, "_").slice(0, 80) : "invalid_configuration";
    console.error(`Local Codex executor configuration rejected: ${code}`);
    return new CodexDiscordAdapter();
  }
}
const codexAdapter = createCodexAdapter();
client.once(Events.ClientReady, (readyClient) => {
  const roleTaskWorker = startRoleTaskWorkerIfEnabled({ role: "guinyoon", handlers: {
  ...createRoleTaskGptHandlers(chatgptClient, "guinyoon"),
  ...(codexWorkflowHandler ? { "codex.workflow": codexWorkflowHandler } : {}),
  ...(roleCodexHandler ? { "codex.development": roleCodexHandler, "codex.review": roleCodexHandler } : {}),
  "discord.publish": createRoleTaskDiscordPublisher(client),
  }, onError: (code) => console.warn(`Role task worker retry: ${code}`) });
  getTaskRelayStatus = roleTaskWorker.getStatus;
  console.log(`구인윤 봇 로그인 완료 · ${readyClient.user.tag} · 연결 서버 ${readyClient.guilds.cache.size}개`);
  if (roleTaskWorker.enabled) console.log("Outbound role task worker enabled · role=guinyoon");
});
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === "guinyoon") await handleGuinyoonStatusCommand(interaction, {
      gptConnected: chatgptClient.isConnected("guinyoon"), codexWorkspaceCount,
      remoteDebateConfigured: Boolean(remoteDebate), taskRelay: getTaskRelayStatus(),
    } satisfies GuinyoonRuntimeStatus);
    else if (interaction.commandName === "gpt") await gptAdapter.handle(interaction);
    else if (interaction.commandName === "codex") await codexAdapter.handle(interaction);
    else if (interaction.commandName === "debate") {
      if (remoteDebate) await handleRemoteDebate(interaction, remoteDebate, ownerIds);
      else await interaction.reply({ content: "분리 서버 토론 중계가 꺼져 있습니다. 이설 coordinator에서 명령을 사용해 주세요.", ephemeral: true });
    }
  } catch {
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "명령 처리 중 오류가 발생했습니다.", ephemeral: true }).catch(() => undefined);
    }
  }
});

await client.login(token);

async function handleRemoteDebate(interaction: import("discord.js").ChatInputCommandInteraction,
  remote: RoleTaskDebateCommandClient, owners: ReadonlySet<string>): Promise<void> {
  if (!owners.has(interaction.user.id)) {
    await interaction.reply({ content: "토론 관리는 등록된 오너만 사용할 수 있습니다.", ephemeral: true });
    return;
  }
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "start" && (!interaction.guildId || !interaction.channelId)) {
    await interaction.reply({ content: "공동 토론은 Discord 서버 채널에서 시작해 주세요.", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: subcommand !== "start" });
  try {
    let command: RemoteDebateCommand;
    if (subcommand === "start") {
      const root = await interaction.fetchReply();
      command = { action: "start", actorId: interaction.user.id, subject: interaction.options.getString("subject", true),
        taskId: interaction.options.getString("task_id", true), revision: interaction.options.getString("revision", true),
        firstBot: interaction.options.getString("first_bot", true) as "iseol" | "guinyoon",
        guildId: interaction.guildId ?? "", channelId: interaction.channelId ?? "", rootMessageId: root.id };
    } else if (subcommand === "result") {
      command = { action: "result", actorId: interaction.user.id, sessionId: interaction.options.getString("session_id", true) };
    } else if (subcommand === "stop") {
      command = { action: "stop", actorId: interaction.user.id, sessionId: interaction.options.getString("session_id", true),
        eventId: interaction.options.getString("event_id", true) };
    } else {
      command = { action: "decide", actorId: interaction.user.id, sessionId: interaction.options.getString("session_id", true),
        eventId: interaction.options.getString("event_id", true), value: interaction.options.getString("decision", true) as "accept" | "revise" | "reject",
        ...(interaction.options.getString("note") ? { note: interaction.options.getString("note")! } : {}) };
    }
    const result = await remote.execute(command);
    const content = formatRemoteDebateResult(subcommand, result);
    await interaction.editReply({ content, allowedMentions: { parse: [] } });
  } catch {
    await interaction.editReply({ content: "이설 서버의 공동 토론 원장에 연결하지 못했습니다. 실행 결과가 불명확할 수 있으니 같은 시작 명령을 바로 반복하지 말고 이설 서버 상태를 확인해 주세요." });
  }
}

function formatRemoteDebateResult(action: string, result: Record<string, unknown>): string {
  const sessionId = typeof result.id === "string" ? result.id : "확인 필요";
  if (action === "start") return `공동 토론을 시작했습니다.\nSession: \`${sessionId}\`\n결과와 현재 이벤트 ID는 \`/debate result\`로 확인하세요.`;
  if (action === "stop") return `자동 토론을 중지했습니다. 늦게 도착한 응답은 기록되지 않습니다.\nSession: \`${sessionId}\``;
  if (action === "decide") return `오너 결정을 기록했습니다.\nSession: \`${sessionId}\` · 상태: \`${String(result.status ?? "unknown")}\``;
  const turns = Array.isArray(result.turns) ? result.turns.slice(-4).map((turn) => {
    if (!turn || typeof turn !== "object") return "";
    const entry = turn as Record<string, unknown>;
    const role = entry.actor === "iseol" ? "이설" : entry.actor === "guinyoon" ? "구인윤" : "역할";
    return `**${role} · ${String(entry.kind ?? "turn")}**\n${String(entry.body ?? "").slice(0, 1200)}`;
  }).filter(Boolean).join("\n\n") : "기록된 발언이 없습니다.";
  const risks = result.report && typeof result.report === "object" && Array.isArray((result.report as Record<string, unknown>).unresolvedRisks)
    ? ((result.report as Record<string, unknown>).unresolvedRisks as unknown[]).slice(0, 3).map(String).join(" / ") || "없음" : "미정";
  return `토론 상태: \`${String(result.status ?? "unknown")}\` · 다음 차례: ${String(result.nextActor ?? "미정")}\nSession: \`${sessionId}\`\n현재 이벤트 ID: \`${String(result.pendingEventId ?? "없음")}\`\n\n${turns}\n\n남은 위험: ${risks}`.slice(0, 1_850);
}
