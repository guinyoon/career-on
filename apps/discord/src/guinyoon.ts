import "dotenv/config";
import { Client, Events, GatewayIntentBits } from "discord.js";
import { handleGuinyoonStatusCommand } from "./commands/guinyoon-status.js";
import { GPTDiscordAdapter } from "./commands/gpt.js";
import { CodexDiscordAdapter } from "./commands/codex.js";
import { CodexJobService, SQLiteCodexJobStore, createCodexJobCommandAdapter } from "./services/codex-executor/domain.js";
import { createLocalCodexExecutor, parseCodexWorkspaceAllowlist } from "./services/codex-executor/local-cli.js";
import { ChatGPTPlanClient } from "./services/chatgpt-plan.js";

const token = process.env.GUINYOON_DISCORD_TOKEN?.trim();
if (!token) throw new Error("GUINYOON_DISCORD_TOKEN is required");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const ownerIds = new Set((process.env.GUINYOON_OWNER_DISCORD_IDS?.trim() || process.env.MODEL_OWNER_DISCORD_IDS?.trim() || "")
  .split(",").map((value) => value.trim()).filter((value) => /^\d{17,20}$/u.test(value)));
const gptAdapter = new GPTDiscordAdapter(new ChatGPTPlanClient(), ownerIds, () => "guinyoon");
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
    console.log(`Local Codex executor enabled · ${Object.keys(workspaceRoots).length} allowlisted workspace(s)`);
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
  console.log(`구인윤 봇 로그인 완료 · ${readyClient.user.tag} · 연결 서버 ${readyClient.guilds.cache.size}개`);
});
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === "guinyoon") await handleGuinyoonStatusCommand(interaction);
    else if (interaction.commandName === "gpt") await gptAdapter.handle(interaction);
    else if (interaction.commandName === "codex") await codexAdapter.handle(interaction);
  } catch {
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "명령 처리 중 오류가 발생했습니다.", ephemeral: true }).catch(() => undefined);
    }
  }
});

await client.login(token);
