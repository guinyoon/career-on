import "./services/fetch-fallback.js";
import {
  Client,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits,
  TextChannel,
} from "discord.js";
import { handleContestCommandV2 } from "./commands/contest-v2.js";
import { handleContestListCommand } from "./commands/contest-list.js";
import { ensureContestApplicationButtons, handleContestApplicationButton, handleContestPlanButton, handleContestVoteButton } from "./commands/contest.js";
import { handleScheduleCommand } from "./commands/schedule.js";
import { configureContestResearchFeedGate, findContestFeed, syncAllContestFeeds } from "./services/contest-feed.js";
import { handleGitHubCommand } from "./commands/github.js";
import { handleJobCommand } from "./commands/job.js";
import { GPTDiscordAdapter } from "./commands/gpt.js";
import { ModelDiscordAdapter } from "./commands/model.js";
import { CodexDiscordAdapter } from "./commands/codex.js";
import { config } from "./config.js";
import { handleProjectAutocomplete, handleProjectCommand, handleProjectDeleteButton, handleProjectGitHubDraftButton, handleWorkflowResetButton } from "./commands/project.js";
import { handleScrumAutocomplete, handleScrumCommand } from "./commands/scrum.js";
import { commandHelpEmbed } from "./services/command-help.js";
import { handleCalendarButton, handleCalendarModal, handleCalendarSelect } from "./services/calendar/calendar-discord.js";
import { initializeGoogleTokenStorage } from "./services/calendar/google-token-store.js";
import { startContestAudienceFeedPolling } from "./services/contest-audience-feed.js";
import { safeErrorType } from "./services/safe-error.js";
import { startContestFeedPolling } from "./services/contest-feed.js";
import { startGmailContestIntakePolling } from "./services/gmail-contest-intake.js";
import { createConfiguredGmailContestFinalDelivery } from "./services/gmail-contest-final-delivery.js";
import { ensureContestPrepAnnouncementChannels } from "./services/contest-prep-announcement.js";
import { startDailyScrumReminderScheduler } from "./services/daily-scrum.js";
import { handleProjectScrumButton, handleProjectScrumModal, handleProjectScrumSelect } from "./services/daily-scrum-discord.js";
import { resetGuildState } from "./services/guild-reset.js";
import {
  handleGitHubConnectButton,
  handleGitHubConnectModal,
  handleGitHubConnectScopedModal,
  handleGitHubConnectSelect,
  handleLegacyProjectJoinButton,
  handleProjectGitHubButton,
} from "./services/github-account-discord.js";
import { startGitHubCommitFeedPolling } from "./services/github-commit-feed.js";
import { startJobFeedPolling } from "./services/job-feed.js";
import { ensureProjectDiscussionChannels } from "./services/project-discussion.js";
import { handleProjectAdminButton } from "./services/project-experience/project-admin-runtime.js";
import { handleProjectConnectButton } from "./services/project-experience/project-connect-runtime.js";
import {
  handleProjectCreateButton,
  handleProjectCreateModal,
  handleProjectCreateSelect,
} from "./services/project-experience/project-create-flow.js";
import { handleProjectHubButton } from "./services/project-experience/project-hub.js";
import { ensureAllProjectExperiences } from "./services/project-experience/project-migration.js";
import { handleProjectSetupModal } from "./services/project-experience/project-setup.js";
import {
  handleProjectSettingsButton,
  handleProjectSettingsModal,
} from "./services/project-experience/project-settings.js";
import { handleProjectTaskButton, handleProjectTaskModal, handleProjectTaskSelect } from "./services/project-task-discord.js";
import {
  handleRecruitButton,
  handleRecruitCommand,
  handleRecruitModal,
  handleRecruitSelect,
  startTeamRecruitScheduler,
} from "./services/team-recruit-discord.js";
import { startWebhookServer } from "./services/webhook-server.js";
import { createMobileOpsRuntime } from "./services/mobile-ops-runtime.js";
import { InHouseModelRequestRouter } from "./services/model-selection.js";
import {
  CodexJobService,
  SQLiteCodexJobStore,
  createCodexJobCommandAdapter,
} from "./services/codex-executor/domain.js";
import { createLocalCodexExecutor, createLocalCodexResponder, parseCodexWorkspaceAllowlist } from "./services/codex-executor/local-cli.js";
import { DualBotDebateApplication } from "./services/dual-bot-debate-application.js";
import { createModelRoutedDebateAgents } from "./services/dual-bot-debate-model-adapter.js";
import { startDualBotDebateHostIfEnabled } from "./services/dual-bot-debate-host.js";
import { ChatGPTPlanClient } from "./services/chatgpt-plan.js";
import { SQLiteProjectWorkflowStore } from "./services/project-workflow.js";
import { SQLiteContestScheduleStore } from "./services/contest-schedule-store.js";
import { ensureSharedScheduleChannel, handleScheduleMonthButton, refreshSharedSchedulePanel } from "./services/contest-schedule-discord.js";
import { DiscordGuildProjectWorkflowPort, provisionProjectWorkflowSpace } from "./services/project-workflow-discord.js";
import { ProjectWorkflowWorker, WorkflowStepError } from "./services/project-workflow-worker.js";
import { createProjectWorkflowHandlers, type ProjectWorkflowCodeTask } from "./services/project-workflow-planning.js";
import { createProjectWorkflowDiscordPublisher, syncProjectWorkflowControlCard } from "./services/project-workflow-discord-publisher.js";
import { handleProjectWorkflowButton } from "./services/project-workflow-discord-controls.js";
import { OctokitProjectGitHubReadPort, ProjectGitHubSnapshotService, SQLiteProjectGitHubSnapshotStore } from "./services/project-github-review.js";
import { OctokitProjectGitHubIssueWritePort, ProjectGitHubIssueDraftService, SQLiteProjectGitHubIssueDraftStore } from "./services/project-github-actions.js";
import { buildProjectGitHubResearchContext, SQLiteProjectGitHubFindingStore } from "./services/project-github-findings.js";
import { createRoleTaskCoordinatorIfEnabled, startRoleTaskWorkerIfEnabled } from "./services/role-task-runtime.js";
import { ContestResearchOutbox } from "./services/contest-research-outbox.js";
import { promoteResearchedContest } from "./services/contest-research-promotion.js";
import type { Contest } from "./services/contests.js";
import { createRoleTaskGptHandlers } from "./services/role-task-gpt-handlers.js";
import { RoleTaskCodexRouter } from "./services/role-task-codex-router.js";
import { RoleTaskCodexWorkflowRouter } from "./services/role-task-codex-workflow-router.js";
import { createCodexWorkflowHandler } from "./services/codex-workflow-handler.js";
import { createRoleTaskDiscordPublisher } from "./services/role-task-discord-publisher.js";
import { RoleTaskDebateApplication } from "./services/role-task-debate-application.js";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});
const mobileOps = createMobileOpsRuntime();
const modelOwnerIds = new Set(config.modelOwnerDiscordIds.split(",").map((value) => value.trim()).filter((value) => /^\d{17,20}$/u.test(value)));
const contestScheduleStore = new SQLiteContestScheduleStore();
const chatgptClient = new ChatGPTPlanClient();
const iseolCodexWorkflowHandler = process.env.CODEX_WORKFLOW_ENABLED?.trim() === "true"
  ? createCodexWorkflowHandler({ ownerIds: modelOwnerIds, role: "iseol", cliJsPath: process.env.CODEX_CLI_JS?.trim() || undefined })
  : undefined;
const roleTaskCoordinator = createRoleTaskCoordinatorIfEnabled();
const contestResearchOutbox = process.env.CONTEST_CODEX_RESEARCH_ENABLED?.trim() === "true"
  && roleTaskCoordinator && iseolCodexWorkflowHandler && modelOwnerIds.size > 0
  ? new ContestResearchOutbox(process.env.CONTEST_RESEARCH_OUTBOX_DATABASE?.trim() || "data/contest-research-outbox.sqlite", roleTaskCoordinator.ledger)
  : undefined;
const observeContestResearchCandidates = contestResearchOutbox ? (contests: readonly Contest[]) => {
  contestResearchOutbox.observe(contests, { ownerId: [...modelOwnerIds][0]! });
} : undefined;
const resolveResearchedContest = contestResearchOutbox ? (contest: Contest) => {
  const promotion = contestResearchOutbox.getPromotion(contest.url);
  return promotion ? promoteResearchedContest(contest, promotion) : undefined;
} : undefined;
configureContestResearchFeedGate(contestResearchOutbox && observeContestResearchCandidates && resolveResearchedContest ? {
  observe: observeContestResearchCandidates,
  resolve: resolveResearchedContest,
  listCandidates: () => contestResearchOutbox.listCurrentEmailCandidates(),
} : undefined);
if (contestResearchOutbox && modelOwnerIds.size > 0) {
  try { contestResearchOutbox.observe(contestResearchOutbox.listCurrentEmailCandidates(), { ownerId: [...modelOwnerIds][0]! }); }
  catch (error) { console.warn("Contest research backlog refresh failed", safeErrorType(error)); }
}
let contestFeedRefreshTimer: ReturnType<typeof setTimeout> | undefined;
const scheduleContestFeedRefresh = () => {
  if (contestFeedRefreshTimer) return;
  contestFeedRefreshTimer = setTimeout(() => {
    contestFeedRefreshTimer = undefined;
    if (client.isReady() && observeContestResearchCandidates && resolveResearchedContest) {
      void syncAllContestFeeds(client, observeContestResearchCandidates, resolveResearchedContest)
        .catch(() => console.error("Contest feed research refresh failed"));
    }
  }, 1_000);
  contestFeedRefreshTimer.unref?.();
};
const roleTaskDebateApplication = roleTaskCoordinator && process.env.ROLE_TASK_DEBATE_ENABLED === "true" && modelOwnerIds.size > 0
  ? new RoleTaskDebateApplication({ client, botUserIds: { iseol: config.discordClientId, guinyoon: config.guinyoonDiscordClientId },
    ownerIds: modelOwnerIds, resolveOwner: (userId) => modelOwnerIds.has(userId), roleTasks: roleTaskCoordinator.ledger,
    databasePaths: { debate: "data/dual-bot-debate.sqlite", inbox: "data/dual-bot-debate-inbox.sqlite", publication: "data/dual-bot-debate-publication.sqlite" } })
  : undefined;
if (roleTaskDebateApplication && roleTaskCoordinator) {
  roleTaskCoordinator.apiOptions.onSettled = async (task) => {
    const stored = contestResearchOutbox?.acceptTaskResult(task) ?? false;
    if (stored && task.state === "completed" && task.payload.purpose === "research") scheduleContestFeedRefresh();
    await roleTaskDebateApplication.onRoleTaskSettled(task);
  };
  roleTaskCoordinator.apiOptions.handleDebateCommand = (role, command) => roleTaskDebateApplication.handleRemoteCommand(role, command);
} else if (roleTaskCoordinator && contestResearchOutbox) {
  roleTaskCoordinator.apiOptions.onSettled = (task) => {
    const stored = contestResearchOutbox.acceptTaskResult(task);
    if (stored && task.state === "completed" && task.payload.purpose === "research") scheduleContestFeedRefresh();
  };
}
const chatgptProfiles = { iseol: "iseol", guinyoon: "guinyoon" } as const;
const gptAdapter = new GPTDiscordAdapter(chatgptClient, modelOwnerIds, (interaction) =>
  interaction.applicationId === config.discordClientId ? chatgptProfiles.iseol
    : config.guinyoonDiscordClientId && interaction.applicationId === config.guinyoonDiscordClientId ? chatgptProfiles.guinyoon : undefined);
let codexWorkspaceRoots: Record<string, string> | undefined;
if (config.codexExecutionEnabled) {
  try { codexWorkspaceRoots = parseCodexWorkspaceAllowlist(config.codexWorkspaces); }
  catch (error) {
    const code = error instanceof Error ? error.message : "invalid_workspace_allowlist";
    console.error(`Local Codex workspace configuration rejected: ${code}`);
  }
}
let codexModelResponder: ReturnType<typeof createLocalCodexResponder> | undefined;
if (codexWorkspaceRoots && config.codexModelWorkspace) {
  try {
    codexModelResponder = createLocalCodexResponder({
      workspaceRoots: codexWorkspaceRoots,
      workspaceId: config.codexModelWorkspace,
      cliJsPath: config.codexCliJs || undefined,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "codex_model_workspace_not_ready";
    console.error(`Local Codex model workspace rejected: ${code}`);
  }
}
const debateModelRoutes = {
  iseol: { accountRef: "iseol-gpt-default", modelId: "gpt-default" },
  guinyoon: { accountRef: "guinyoon-gpt-default", modelId: "gpt-default" },
};
// These profiles are independently stored by the existing ChatGPT OAuth client. Availability
// is checked per request so a connection made after this process starts takes effect immediately.
const modelRouter = new InHouseModelRequestRouter({
  botAccounts: debateModelRoutes,
  gptConnected: ({ bot }) => chatgptClient.isConnected(chatgptProfiles[bot]),
  listCustomModels: async ({ bot, signal }) => {
    if (!chatgptClient.isConnected(chatgptProfiles[bot])) return [];
    try { return (await chatgptClient.listModels(chatgptProfiles[bot], signal)).slice(0, 30).map(({ slug }) => slug); }
    catch { return []; }
  },
  gpt: async ({ bot, content, modelId, signal }) => (await chatgptClient.request({
    name: chatgptProfiles[bot], purpose: "debate", text: content,
    ...(modelId === "gpt-default" ? {} : { model: modelId }), signal,
  })).text,
  custom: async ({ bot, userId, content, modelId, signal }) => (await chatgptClient.request({
    name: chatgptProfiles[bot], purpose: "debate", text: content, model: modelId, signal,
  })).text,
  ...(codexModelResponder ? { codex: codexModelResponder } : {}),
});
const modelAdapter = new ModelDiscordAdapter({
  router: modelRouter,
  resolvePrincipal: (userId) => modelOwnerIds.has(userId),
  resolveBot: (interaction) => interaction.applicationId === config.discordClientId ? "iseol"
    : config.guinyoonDiscordClientId && interaction.applicationId === config.guinyoonDiscordClientId ? "guinyoon" : undefined,
});
let projectWorkflowCodeTask: ProjectWorkflowCodeTask | undefined;
function createHostCodexAdapter(): CodexDiscordAdapter {
  if (!config.codexExecutionEnabled) return new CodexDiscordAdapter();
  let store: SQLiteCodexJobStore | undefined;
  try {
    const workspaceRoots = codexWorkspaceRoots;
    if (!workspaceRoots) throw new Error("codex_workspace_allowlist_not_ready");
    if (modelOwnerIds.size === 0) throw new Error("codex_owner_ids_missing");
    store = new SQLiteCodexJobStore(config.codexJobsDatabase);
    const allowlist = Object.fromEntries(Object.keys(workspaceRoots).map((id) => [id, ["review", "implement", "test"] as const]));
    const service = new CodexJobService({ store, allowlist, executor: createLocalCodexExecutor({ workspaceRoots, cliJsPath: config.codexCliJs || undefined }) });
    const recovered = service.recoverInterruptedJobs();
    if (recovered) console.warn(`Codex job recovery closed ${recovered} interrupted job(s)`);
    const jobs = createCodexJobCommandAdapter(service, (userId) => modelOwnerIds.has(userId)
      ? { subject: `discord:${userId}`, scopes: ["codex:run", "codex:read", "codex:cancel"] }
      : undefined);
    if (config.codexModelWorkspace && workspaceRoots[config.codexModelWorkspace]) {
      projectWorkflowCodeTask = async ({ workflow, mode, plan, priorFindings, signal }) => {
        const principal = { subject: `discord:${workflow.ownerId}`, scopes: ["codex:run", "codex:read", "codex:cancel"] as const };
        const action = mode === "implement" || mode === "troubleshoot" ? "implement" as const : "review" as const;
        const task = [
          `Project workflow ${mode}. Follow only the approved plan below.`,
          mode === "code-review" ? "Inspect the actual changed files and relevant diff hunks in this allowlisted workspace. Return exactly one JSON object: {\"needsChanges\": boolean, \"findings\": [{\"severity\":\"critical|high|medium|low\",\"file\":string,\"snippet\":string,\"summary\":string,\"testEvidence\":string}]}. Keep snippets/evidence concise and grounded in files/commands. Set needsChanges true only for actionable findings. Do not edit files." : "Return concise findings and exact files/commands. Do not deploy, publish, submit, merge, or change external systems.",
          `Approved plan:\n${plan.slice(0, 12_000)}`,
          priorFindings ? `Prior implementation/review record:\n${priorFindings.slice(0, 12_000)}` : "",
        ].filter(Boolean).join("\n\n");
        const request = service.submit(principal, {
          idempotencyKey: `workflow:${workflow.id}:${mode}:v${workflow.version}`,
          workspaceId: config.codexModelWorkspace!, action, task,
        });
        if (signal.aborted) throw new WorkflowStepError("workflow_stopped", false);
        const cancelOnStop = () => { try { service.cancel(principal, request.job.id); } catch { /* job already terminal */ } };
        signal.addEventListener("abort", cancelOnStop, { once: true });
        let job: typeof request.job;
        try { job = request.duplicate && request.job.status === "succeeded" ? request.job : await service.run(request.job.id); }
        finally { signal.removeEventListener("abort", cancelOnStop); }
        if (signal.aborted) throw new WorkflowStepError("workflow_stopped", false);
        if (job.status !== "succeeded") throw new WorkflowStepError("codex_job_failed", false);
        const result = job.result && typeof job.result === "object" ? job.result as Record<string, unknown> : {};
        const summary = typeof result.summary === "string" ? result.summary : "";
        if (!summary) throw new WorkflowStepError("codex_result_missing", false);
        if (mode !== "code-review") return { ref: `codex-job:${job.id}`, text: summary };
        let parsed: unknown;
        try { parsed = JSON.parse(summary); } catch { throw new WorkflowStepError("codex_review_result_invalid", false); }
        if (!parsed || typeof parsed !== "object" || typeof (parsed as { needsChanges?: unknown }).needsChanges !== "boolean") {
          throw new WorkflowStepError("codex_review_result_invalid", false);
        }
        return { ref: `codex-job:${job.id}`, text: summary, needsChanges: (parsed as { needsChanges: boolean }).needsChanges };
      };
    }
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
          } catch {
            console.warn(`Codex job ${id} could not be started`);
          }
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

const codexAdapter = createHostCodexAdapter();
const projectWorkflowStore = config.projectWorkflowEnabled
  ? new SQLiteProjectWorkflowStore(config.projectWorkflowDatabase)
  : undefined;
const projectGitHubRepositories = config.projectGitHubRepositories.split(",").map((item) => item.trim()).filter(Boolean);
const projectGitHubReviewStore = config.projectGitHubReviewEnabled && projectGitHubRepositories.length
  ? new SQLiteProjectGitHubSnapshotStore(config.projectGitHubCacheDatabase)
  : undefined;
const projectGitHubFindingStore = projectGitHubReviewStore
  ? new SQLiteProjectGitHubFindingStore(config.projectGitHubCacheDatabase)
  : undefined;
const projectGitHubReviewService = projectGitHubReviewStore
  ? new ProjectGitHubSnapshotService(new OctokitProjectGitHubReadPort(config.githubReadOnlyToken || undefined), projectGitHubRepositories, projectGitHubReviewStore)
  : undefined;
const projectGitHubDraftStore = config.projectGitHubWritesEnabled && projectGitHubReviewStore
  ? new SQLiteProjectGitHubIssueDraftStore(config.projectGitHubCacheDatabase)
  : undefined;
const projectGitHubIssueDraftService = projectGitHubDraftStore && projectGitHubReviewService
  ? new ProjectGitHubIssueDraftService(projectGitHubDraftStore, projectGitHubReviewService, projectGitHubRepositories, new OctokitProjectGitHubIssueWritePort(config.githubToken, config.githubReadOnlyToken || undefined))
  : undefined;
if (roleTaskCoordinator) {
  const workspaceId = process.env.ROLE_TASK_CODEX_WORKSPACE_ID?.trim();
  projectWorkflowCodeTask = async (input) => {
    if (!workspaceId) throw new WorkflowStepError("remote_codex_workspace_id_required", false);
    return new RoleTaskCodexRouter(roleTaskCoordinator.ledger, workspaceId).run(input);
  };
}
const projectWorkflowWorker = projectWorkflowStore && modelOwnerIds.size > 0
  ? new ProjectWorkflowWorker(projectWorkflowStore, createProjectWorkflowHandlers({
    codex: roleTaskCoordinator
      ? new RoleTaskCodexWorkflowRouter(roleTaskCoordinator.ledger)
      : { request: async () => { throw new WorkflowStepError("codex_workflow_relay_disabled", false); } },
    githubEvidence: projectGitHubReviewService && projectGitHubFindingStore ? async (workflow, signal) => {
      const repository = projectGitHubReviewService.getBoundRepository({ workflowId: workflow.id, guildId: workflow.guildId, ownerId: workflow.ownerId });
      if (!repository) return undefined;
      const snapshot = await projectGitHubReviewService.getSnapshot(repository, signal);
      const findings = projectGitHubFindingStore.recordSnapshot(workflow.id, snapshot);
      return buildProjectGitHubResearchContext(snapshot, findings);
    } : undefined,
    contestResearchDossier: (workflow) => contestResearchOutbox?.getStatus(workflow.source.ref)?.dossier,
    codeTask: async (input) => {
      if (!projectWorkflowCodeTask) throw new WorkflowStepError("codex_executor_disabled", false);
      return projectWorkflowCodeTask(input);
    },
  }), {
    workerId: `discord-${process.pid}`,
    stepTimeoutMs: 15 * 60_000,
    onUpdate: async (workflow) => {
      await createProjectWorkflowDiscordPublisher(client, projectWorkflowStore, roleTaskCoordinator?.ledger)(workflow);
      if (workflow.planningQuality?.passed && process.env.CONTEST_GMAIL_FINAL_DELIVERY_ENABLED === "true") {
        try {
          const deliver = createConfiguredGmailContestFinalDelivery();
          const result = deliver ? await deliver(workflow) : "not-ready";
          if (result === "sent") console.log(`Approved contest plan emailed for workflow ${workflow.id}`);
          else if (result === "not-ready") console.warn(`Approved contest plan email skipped · incomplete approval record · ${workflow.id}`);
        } catch (error) {
          const code = error instanceof Error ? error.message.replace(/[^a-z0-9_:-]/giu, "_").slice(0, 80) : "unknown";
          console.warn(`Approved contest plan email failed · ${code}`);
        }
      }
    },
  })
  : undefined;

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`${readyClient.user.tag} 로그인 완료 · 연결 서버 ${readyClient.guilds.cache.size}개`);
  if (roleTaskDebateApplication) {
    try { roleTaskDebateApplication.start(); console.log("Distributed debate command/mention runtime enabled · role workers remain separately authenticated"); }
    catch { console.error("Distributed debate runtime identity check failed; feature remains stopped"); }
  }
  const roleTaskWorker = startRoleTaskWorkerIfEnabled({ role: "iseol", handlers: {
    ...createRoleTaskGptHandlers(chatgptClient, "iseol"),
    ...(iseolCodexWorkflowHandler ? { "codex.workflow": iseolCodexWorkflowHandler } : {}),
    "discord.publish": createRoleTaskDiscordPublisher(client),
  }, onError: (code) => console.warn(`Role task worker retry: ${code}`) });
  if (projectWorkflowWorker) {
    const controller = new AbortController();
  void projectWorkflowWorker.run(controller.signal).catch((error) => console.warn("Project workflow worker stopped", safeErrorType(error)));
    console.log("Project workflow worker enabled · explicit owner plan/development gates remain active");
  }
  startWebhookServer(client, mobileOps?.apiOptions, roleTaskCoordinator?.apiOptions);
  if (roleTaskCoordinator) console.log("Role task coordinator enabled · HTTP bind remains loopback by default");
  if (roleTaskWorker.enabled) console.log("Outbound role task worker enabled · role=iseol");
  startContestFeedPolling(client, undefined, observeContestResearchCandidates, resolveResearchedContest);
  startGmailContestIntakePolling(client, process.env, contestResearchOutbox ? (contest) => {
    contestResearchOutbox.observe([contest], { ownerId: [...modelOwnerIds][0]! });
  } : undefined);
  startContestAudienceFeedPolling(client);
  startJobFeedPolling(client);
  startGitHubCommitFeedPolling(client);

  for (const guild of readyClient.guilds.cache.values()) {
    try {
      const feed = await findContestFeed(guild.id);
      if (!feed) continue;
      const channel = await ensureSharedScheduleChannel(guild, feed.categoryId);
      await refreshSharedSchedulePanel(channel, contestScheduleStore);
    } catch (error) {
      console.warn(`공용 일정 준비 실패 (${guild.id})`, error instanceof Error ? error.name : "unknown");
    }
  }
  if (projectWorkflowStore) {
    for (const workflow of projectWorkflowStore.list().filter((item) => ["running", "paused", "awaiting_owner", "failed"].includes(item.status))) {
      if (!workflow.categoryId || !workflow.channels?.overview || !modelOwnerIds.has(workflow.ownerId)) continue;
      try {
        const guild = readyClient.guilds.cache.get(workflow.guildId);
        const source = guild ? await guild.channels.fetch(workflow.channels.overview).catch(() => null) : null;
        if (!guild || !(source instanceof TextChannel)) continue;
        await provisionProjectWorkflowSpace({ store: projectWorkflowStore,
          port: new DiscordGuildProjectWorkflowPort(guild, source), workflowId: workflow.id,
          guildId: workflow.guildId, actorId: workflow.ownerId });
        const current = projectWorkflowStore.get(workflow.id);
        if (current && (current.status === "paused" || current.status === "failed") && current.channels?.overview) {
          const overview = await guild.channels.fetch(current.channels.overview).catch(() => null);
          if (overview instanceof TextChannel) {
            await syncProjectWorkflowControlCard({ store: projectWorkflowStore, workflowId: current.id, actorId: current.ownerId,
              fetchMessage: async (id) => overview.messages.fetch(id).catch(() => null),
              sendMessage: async (payload) => overview.send(payload as Parameters<TextChannel["send"]>[0]) });
          }
        }
      } catch (error) {
        console.warn("기존 프로젝트 채널 정리 실패", error instanceof Error ? error.name : "unknown");
      }
    }
  }
  try {
    const updatedCards = await ensureContestApplicationButtons(client, contestScheduleStore, [...modelOwnerIds]);
    if (updatedCards > 0) console.log(`공모전 지원 등록 버튼 보정: ${updatedCards}개`);
  } catch (error) {
    console.warn("공모전 지원 버튼 보정 실패", error instanceof Error ? error.name : "unknown");
  }

  await ensureProjectDiscussionChannels(client);
  await ensureAllProjectExperiences(client);
  await ensureContestPrepAnnouncementChannels(client);
  startDailyScrumReminderScheduler(client);
  startTeamRecruitScheduler(client);
});

client.on(Events.GuildCreate, (guild) => {
  console.log(`Discord 서버 연결: ${guild.name} (${guild.id}) · 총 ${client.guilds.cache.size}개`);
});

client.on(Events.GuildDelete, (guild) => {
  console.log(`Discord 서버 연결 해제: ${guild.name} (${guild.id}) · 총 ${client.guilds.cache.size}개`);
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.inGuild()) return;

  const content = message.content.trim();
  if (content === "!관리자권한초기화") {
    if (!message.member?.permissions.has(PermissionFlagsBits.Administrator)) {
      await message.reply({
        content: "❌ 서버 관리자만 사용할 수 있습니다.",
        allowedMentions: { repliedUser: false },
      });
      return;
    }

    await message.reply({
      content: "⚠️ 이설이 생성한 서버 공간과 저장 데이터를 초기화합니다. 완료 결과는 이 채널 또는 DM으로 알려드립니다.",
      allowedMentions: { repliedUser: false },
    });

    try {
      const summary = await resetGuildState(message.guild);
      const warningText = summary.warnings.length > 0
        ? `\n⚠️ 일부 정리 실패: **${summary.warnings.length}건** (서버 로그 확인)`
        : "";
      const report =
        `✅ **${message.guild.name}** 이설 초기화 완료\n` +
        `삭제한 Discord 채널/카테고리: **${summary.deletedChannels}개**\n` +
        `초기화한 저장 데이터: **${summary.clearedRecords}건**\n` +
        `삭제한 GitHub webhook: **${summary.removedExternalHooks}개**${warningText}`;

      console.log(`관리자 서버 초기화 완료 (${message.guild.id})`, summary);
      await message.channel.send(report).catch(async () => {
        await message.author.send(report).catch(() => undefined);
      });
    } catch (error) {
      console.error(`관리자 서버 초기화 실패 (${message.guild.id})`, error);
      const detail = error instanceof Error ? error.message : "알 수 없는 오류";
      await message.author.send(`❌ 서버 초기화에 실패했습니다.\n\`${detail}\``).catch(() => undefined);
    }
    return;
  }

  if (content !== "!명령어") return;

  await message.reply({
    embeds: [commandHelpEmbed()],
    allowedMentions: { repliedUser: false },
  });
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) {
      if (interaction.commandName === "project") await handleProjectAutocomplete(interaction);
      if (interaction.commandName === "scrum") await handleScrumAutocomplete(interaction);
      return;
    }

    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "gpt") await gptAdapter.handle(interaction);
      if (interaction.commandName === "목록") await handleContestListCommand(interaction);
      if (interaction.commandName === "project") await handleProjectCommand(interaction, {
        workflow: projectWorkflowStore ? { store: projectWorkflowStore, enabled: Boolean(projectWorkflowWorker), isOwner: (userId) => modelOwnerIds.has(userId), worker: projectWorkflowWorker } : undefined,
        githubReview: projectGitHubReviewService && projectGitHubFindingStore ? { service: projectGitHubReviewService, findings: projectGitHubFindingStore, enabled: Boolean(projectWorkflowStore), isOwner: (userId) => modelOwnerIds.has(userId) } : undefined,
        githubDraft: projectGitHubIssueDraftService && projectGitHubDraftStore ? { service: projectGitHubIssueDraftService, store: projectGitHubDraftStore, enabled: Boolean(projectWorkflowStore), isOwner: (userId) => modelOwnerIds.has(userId) } : undefined,
      });
      if (interaction.commandName === "contest") {
        await handleContestCommandV2(interaction);
        if (interaction.guild) {
          const feed = await findContestFeed(interaction.guild.id);
          if (feed) {
            const channel = await ensureSharedScheduleChannel(interaction.guild, feed.categoryId);
            await refreshSharedSchedulePanel(channel, contestScheduleStore);
          }
        }
      }
      if (interaction.commandName === "schedule" || interaction.commandName === "일정") await handleScheduleCommand(interaction, contestScheduleStore);
      if (interaction.commandName === "job") await handleJobCommand(interaction);
      if (interaction.commandName === "github") await handleGitHubCommand(interaction);
      if (interaction.commandName === "scrum") await handleScrumCommand(interaction);
      if (interaction.commandName === "recruit") await handleRecruitCommand(interaction);
      if (interaction.commandName === "remote") {
        if (mobileOps) await mobileOps.adapter.handleCommand(interaction);
        else await interaction.reply({ content: "원격 명령은 아직 꺼져 있습니다.", ephemeral: true });
      }
      if (interaction.commandName === "model") await modelAdapter.handle(interaction);
      if (interaction.commandName === "codex") await codexAdapter.handle(interaction);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("mro:")) {
      if (mobileOps) await mobileOps.adapter.handleButton(interaction);
      else await interaction.reply({ content: "원격 명령은 아직 꺼져 있습니다.", ephemeral: true });
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("pwf:")) {
      if (projectWorkflowStore) await handleProjectWorkflowButton(interaction, { store: projectWorkflowStore, worker: projectWorkflowWorker });
      else await interaction.reply({ content: "프로젝트 workflow가 비활성 상태입니다.", ephemeral: true });
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("pwr:")) {
      await handleWorkflowResetButton(interaction, projectWorkflowStore ? { store: projectWorkflowStore, enabled: Boolean(projectWorkflowWorker), isOwner: (userId) => modelOwnerIds.has(userId), worker: projectWorkflowWorker } : undefined);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("schedule:month:")) {
      if (await handleScheduleMonthButton(interaction, contestScheduleStore)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("pga:")) {
      if (projectGitHubDraftStore && projectGitHubIssueDraftService && projectWorkflowStore) {
        await handleProjectGitHubDraftButton(interaction, { drafts: projectGitHubIssueDraftService, store: projectGitHubDraftStore, workflows: projectWorkflowStore, isOwner: (userId) => modelOwnerIds.has(userId) });
      } else await interaction.reply({ content: "GitHub 이슈 쓰기 기능은 서버에서 비활성 상태입니다.", ephemeral: true });
      return;
    }

    // F-13: team recruitment post buttons, role picker and modals.
    if ("customId" in interaction && interaction.customId.startsWith("team_recruit:")) {
      if (interaction.isButton() && await handleRecruitButton(interaction)) return;
      if (interaction.isStringSelectMenu() && await handleRecruitSelect(interaction)) return;
      if (interaction.isModalSubmit() && await handleRecruitModal(interaction)) return;
    }

    // X-9: /project create repository picker, /project delete confirmation, GitHub connect picker.
    if (interaction.isButton() && interaction.customId.startsWith("project_create:")) {
      if (await handleProjectCreateButton(interaction)) return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("project_create:")) {
      if (await handleProjectCreateSelect(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_create:")) {
      if (await handleProjectCreateModal(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_delete:")) {
      if (await handleProjectDeleteButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("github_connect:")) {
      if (await handleGitHubConnectButton(interaction)) return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("github_connect:")) {
      if (await handleGitHubConnectSelect(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("github_connect:")) {
      if (await handleGitHubConnectScopedModal(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_task:")) {
      if (await handleProjectTaskButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_hub:")) {
      if (await handleProjectHubButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_connect:")) {
      if (await handleProjectConnectButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_admin:")) {
      if (await handleProjectAdminButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_settings:")) {
      if (await handleProjectSettingsButton(interaction)) return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("project_scrum_done:")) {
      if (await handleProjectScrumSelect(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_scrum:")) {
      if (await handleProjectScrumButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_github:")) {
      if (await handleProjectGitHubButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_join:")) {
      if (await handleLegacyProjectJoinButton(interaction)) return;
    }

    if (
      interaction.isButton()
      && (
        interaction.customId.startsWith("calendar:")
        || interaction.customId.startsWith("calendar_delete_")
        || interaction.customId.startsWith("calendar_fix:")
        || interaction.customId.startsWith("calendar_retry:")
      )
    ) {
      if (await handleCalendarButton(interaction)) return;
    }

    if (
      interaction.isStringSelectMenu()
      && (
        interaction.customId.startsWith("calendar_event:")
        || interaction.customId.startsWith("calendar_issue_repo:")
        || interaction.customId.startsWith("calendar_time:")
      )
    ) {
      if (await handleCalendarSelect(interaction)) return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("project_task_time:")) {
      if (await handleProjectTaskSelect(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("contest_vote:")) {
      await handleContestVoteButton(interaction);
      await ensureContestPrepAnnouncementChannels(client);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("contest_plan:")) {
      await handleContestPlanButton(interaction, projectWorkflowStore ? {
        workflow: { store: projectWorkflowStore, enabled: Boolean(projectWorkflowWorker), isOwner: (userId) => modelOwnerIds.has(userId) },
        schedule: contestScheduleStore,
        researchPromotionRequired: true,
        getResearchPromotionDigest: (url: string) => contestResearchOutbox?.getPromotion(url)?.revisionDigest,
        ...(config.projectWorkflowRepository ? { github: { service: projectGitHubReviewService, repository: config.projectWorkflowRepository } } : {}),
      } : undefined);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("contest_apply:")) {
      await handleContestApplicationButton(interaction, { store: contestScheduleStore, isOwner: (userId) => modelOwnerIds.has(userId) });
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === "project_setup_modal") {
      if (await handleProjectSetupModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_task_")) {
      if (await handleProjectTaskModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_settings_modal:")) {
      if (await handleProjectSettingsModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_github_connect_modal:")) {
      if (await handleGitHubConnectModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_scrum_")) {
      if (await handleProjectScrumModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("calendar_")) {
      if (await handleCalendarModal(interaction)) return;
    }
  } catch (error) {
    console.error("Discord interaction handler failed", safeErrorType(error));
    if (interaction.isRepliable() && !interaction.deferred && !interaction.replied) {
      await interaction.reply({ content: "명령 처리 중 오류가 발생했습니다.", ephemeral: true }).catch(() => undefined);
    }
  }
});

// One-time encryption of a legacy plaintext data/google-oauth.json; without GOOGLE_TOKEN_KEY calendar stays off.
const googleToken = await initializeGoogleTokenStorage();
if (!config.googleRefreshToken && googleToken.status === "ok") config.googleRefreshToken = googleToken.refreshToken;

await client.login(config.discordToken);

if (config.dualBotDebateEnabled && !roleTaskCoordinator && !roleTaskDebateApplication) {
  const guinyoonClient = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });
  try {
    const result = await startDualBotDebateHostIfEnabled(true, {
      primary: client,
      secondary: guinyoonClient,
      secondaryToken: config.guinyoonDiscordToken,
      expectedIds: { iseol: config.discordClientId, guinyoon: config.guinyoonDiscordClientId },
      createApplication: (botUserIds) => new DualBotDebateApplication({
        clients: { iseol: client, guinyoon: guinyoonClient },
        botUserIds,
        ownerIds: modelOwnerIds,
        resolveOwner: (userId) => modelOwnerIds.has(userId),
        agents: createModelRoutedDebateAgents(modelRouter, {
          discordUserIds: botUserIds,
          accountRefs: {
            iseol: debateModelRoutes.iseol.accountRef,
            guinyoon: debateModelRoutes.guinyoon.accountRef,
          },
          modelIds: {
            iseol: debateModelRoutes.iseol.modelId,
            guinyoon: debateModelRoutes.guinyoon.modelId,
          },
        }),
        databasePaths: {
          debate: "data/dual-bot-debate.sqlite",
          inbox: "data/dual-bot-debate-inbox.sqlite",
          publication: "data/dual-bot-debate-publication.sqlite",
        },
      }),
    });
    if (result.status === "started") console.log("이설 ↔ 구인윤 토론 runtime 시작 완료");
  } catch {
    console.error("이설 ↔ 구인윤 토론 runtime 시작 실패 · 이설 단독으로 계속 실행합니다");
  }
}
