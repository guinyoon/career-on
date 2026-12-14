import {
  ButtonInteraction,
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  SlashCommandBuilder,
  TextChannel,
} from "discord.js";
import { randomUUID } from "node:crypto";
import {
  contestAudienceFilterLabel,
  contestInfoEmbed,
  contestVoteComponents,
  contestVoteEmbed,
  createContestFeed,
  findContestFeed,
  getEligibleHumans,
  majorityOf,
  repostContest,
  setContestAudienceFilter,
  syncContestFeed,
  type ContestAudienceFilter,
} from "../services/contest-feed.js";
import {
  findContestVote,
  listContestVotes,
  listContestVotesByUser,
  updateContestVote,
  type ContestVote,
} from "../services/contest-votes.js";
import { contestPlanningRunKey, SQLiteProjectWorkflowStore } from "../services/project-workflow.js";
import { projectWorkflowCard } from "../services/project-workflow-discord-controls.js";
import { DiscordGuildProjectWorkflowPort, projectWorkflowCategoryName, provisionProjectWorkflowSpace } from "../services/project-workflow-discord.js";
import { contestActionHoldReason, resolveContestDeadline } from "../services/contest-time.js";
import { classifyGuinyoonContest, isGuinyoonContestEligible } from "../services/contest-fit.js";
import { createContestWorkflowSourceSnapshot } from "../services/contest-workflow-source.js";
import { SQLiteContestScheduleStore } from "../services/contest-schedule-store.js";
import { ensureSharedScheduleChannel, refreshSharedSchedulePanel } from "../services/contest-schedule-discord.js";
import type { ProjectGitHubSnapshotService } from "../services/project-github-review.js";

export const contestCommand = new SlashCommandBuilder()
  .setName("contest")
  .setDescription("IT 공모전 자동 수집 공간을 관리합니다.")
  .addSubcommand((subcommand) => subcommand
    .setName("setup")
    .setDescription("공모전 카테고리와 자동 수집 채널을 생성합니다."))
  .addSubcommand((subcommand) => subcommand
    .setName("filter")
    .setDescription("참가대상 기준으로 새 공모전을 필터링합니다.")
    .addStringOption((option) => option
      .setName("target")
      .setDescription("공모전에 참가할 사람의 대상")
      .setRequired(true)
      .addChoices(
        { name: "전체 (필터 없음)", value: "all" },
        { name: "고등학생", value: "high-school" },
        { name: "대학생", value: "university" },
      )))
  .addSubcommand((subcommand) => subcommand
    .setName("repost")
    .setDescription("테스트용으로 이미 게시한 공모전을 다시 올립니다.")
    .addStringOption((option) => option
      .setName("name")
      .setDescription("다시 올릴 공모전 이름 또는 이름 일부")
      .setRequired(true)))
  .addSubcommand((subcommand) => subcommand
    .setName("my-votes")
    .setDescription("내가 투표한 공모전 목록을 확인합니다."));

const processingVotes = new Set<string>();
const processingPlans = new Set<string>();

function voterMentions(voterIds: string[]): string {
  if (voterIds.length === 0) return "아직 투표한 사람이 없습니다.";
  return voterIds.map((id) => `<@${id}>`).join(" ");
}

function escapeMarkdownLinkText(value: string): string {
  return value.replace(/([\\[\]])/g, "\\$1");
}

function parseAudienceFilter(value: string): ContestAudienceFilter {
  if (value === "all" || value === "high-school" || value === "university") return value;
  throw new Error("지원하지 않는 참가대상 필터입니다.");
}

function normalizeContestTitle(title: string): string {
  return title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/제\s*\d+\s*회/g, "")
    .replace(/[\[\](){}<>「」『』【】'"“”‘’·•,:.!?~_\-–—/\\|]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function uniqueUserVotes(votes: ContestVote[]): ContestVote[] {
  const unique = new Map<string, ContestVote>();

  for (const vote of votes) {
    const key = normalizeContestTitle(vote.title) || vote.homepage || vote.url;
    const current = unique.get(key);
    if (!current || (!current.finalized && vote.finalized)) {
      unique.set(key, vote);
    }
  }

  return [...unique.values()];
}

function myVotesEmbeds(votes: ContestVote[]): EmbedBuilder[] {
  const lines = votes.map((vote, index) => {
    const link = vote.homepage || vote.url;
    const state = vote.finalized ? "✅ 참여 확정" : "🗳️ 투표 중";
    const period = vote.period ? ` · ${vote.period}` : "";
    return `**${index + 1}. [${vote.title}](${link})**\n${state}${period}`;
  });

  const chunks: string[] = [];
  let current = "";

  for (const line of lines) {
    const next = current ? `${current}\n\n${line}` : line;
    if (next.length > 3800) {
      if (current) chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);

  return chunks.slice(0, 10).map((description, index) => new EmbedBuilder()
    .setTitle(index === 0 ? "🗳️ 내가 투표한 공모전" : `🗳️ 내가 투표한 공모전 (${index + 1})`)
    .setDescription(description));
}

function prepCategoryName(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return `🏆 ${clean} 준비`.slice(0, 100);
}

async function createPrepRoom(source: TextChannel, vote: ContestVote) {
  const permissionOverwrites = source.permissionOverwrites.cache.map((overwrite) => ({
    id: overwrite.id,
    type: overwrite.type,
    allow: overwrite.allow.bitfield,
    deny: overwrite.deny.bitfield,
  }));

  const category = await source.guild.channels.create({
    name: prepCategoryName(vote.title),
    type: ChannelType.GuildCategory,
    permissionOverwrites,
  });
  const createdChannelIds: string[] = [];

  try {
    const info = await source.guild.channels.create({
      name: "📋・공모전-정보",
      type: ChannelType.GuildText,
      parent: category.id,
    });
    createdChannelIds.push(info.id);

    const infoMessage = await info.send({ embeds: [contestInfoEmbed(vote)] });
    await infoMessage.pin();

    const idea = await source.guild.channels.create({
      name: "💡・아이디어",
      type: ChannelType.GuildText,
      parent: category.id,
    });
    createdChannelIds.push(idea.id);

    const discussion = await source.guild.channels.create({
      name: "💬・토론",
      type: ChannelType.GuildText,
      parent: category.id,
    });
    createdChannelIds.push(discussion.id);

    const personal = await source.guild.channels.create({
      name: "🔒・개인정보",
      type: ChannelType.GuildText,
      parent: category.id,
    });
    createdChannelIds.push(personal.id);

    return {
      categoryId: category.id,
      infoChannelId: info.id,
      ideaChannelId: idea.id,
      discussionChannelId: discussion.id,
      personalChannelId: personal.id,
    };
  } catch (error) {
    for (const channelId of createdChannelIds.reverse()) {
      await source.guild.channels.delete(channelId, "공모전 준비방 생성 실패 롤백").catch(() => undefined);
    }
    await category.delete("공모전 준비방 생성 실패 롤백").catch(() => undefined);
    throw error;
  }
}

export async function handleContestCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return;
  }

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "filter") {
    await interaction.deferReply();
    try {
      const filter = parseAudienceFilter(interaction.options.getString("target", true));
      const state = await setContestAudienceFilter(interaction.guild.id, filter);
      const added = await syncContestFeed(interaction.client, state);
      const label = contestAudienceFilterLabel(filter);

      await interaction.editReply(
        `✅ 공모전 참가대상 필터를 **${label}** 기준으로 설정했습니다.\n` +
        "**일반인 / 누구나 / 제한없음** 대상 공모전은 모든 필터에서 포함됩니다.\n" +
        `기존에 올라온 공모전은 삭제하지 않고, 앞으로 새로 수집되는 공모전에 적용됩니다.${added > 0 ? `\n조건에 맞는 미게시 공모전 **${added}개**를 바로 추가했습니다.` : ""}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
      await interaction.editReply(`❌ 공모전 참가대상 필터 설정 실패\n\`${message}\``);
    }
    return;
  }

  if (subcommand === "my-votes") {
    await interaction.deferReply({ ephemeral: true });
    try {
      const votes = uniqueUserVotes(await listContestVotesByUser(interaction.guild.id, interaction.user.id));
      if (votes.length === 0) {
        await interaction.editReply("아직 투표한 공모전이 없습니다.");
        return;
      }

      const embeds = myVotesEmbeds(votes);
      await interaction.editReply({
        content: `내가 투표한 공모전은 **${votes.length}개**입니다.`,
        embeds,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
      await interaction.editReply(`❌ 투표한 공모전 조회 실패\n\`${message}\``);
    }
    return;
  }

  if (subcommand === "repost") {
    await interaction.deferReply({ ephemeral: true });
    try {
      const name = interaction.options.getString("name", true).trim();
      const contest = await repostContest(interaction.client, interaction.guild.id, name);
      await interaction.editReply(`✅ **${contest.title}** 공모전을 중복 기록과 상관없이 다시 게시했습니다.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
      await interaction.editReply(`❌ 공모전 재게시 실패\n\`${message}\``);
    }
    return;
  }

  if (subcommand !== "setup") return;

  await interaction.deferReply();

  try {
    const existing = await findContestFeed(interaction.guild.id);
    if (existing) {
      const filter = contestAudienceFilterLabel(existing.audienceFilter ?? "all");
      await interaction.editReply(`🏆 공모전 자동 수집 공간이 이미 설정되어 있습니다.\n<#${existing.channelId}>에서 새 공모전을 계속 확인합니다.\n현재 참가대상 필터: **${filter}**`);
      return;
    }

    const state = await createContestFeed(interaction.guild);
    const added = await syncContestFeed(interaction.client, state);

    await interaction.editReply(`✅ 공모전 자동 수집 공간을 만들었습니다.\n<#${state.channelId}>에 현재 진행 중인 IT 공모전 **${added}개**를 게시했고, 이후 **1시간마다** 새 공모전을 확인합니다.\n기본 참가대상 필터는 **전체**입니다.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    await interaction.editReply(`❌ 공모전 자동 수집 설정에 실패했습니다.\n\`${message}\``);
  }
}

export async function handleContestVoteButton(
  interaction: ButtonInteraction,
  deps: { findVote?: typeof findContestVote } = {},
): Promise<void> {
  if (!interaction.customId.startsWith("contest_vote:")) return;

  const voteId = interaction.customId.split(":")[1];
  if (!voteId) return;

  if (processingVotes.has(voteId)) {
    await interaction.reply({ content: "다른 투표를 처리 중입니다. 잠시 후 다시 눌러주세요.", ephemeral: true });
    return;
  }

  processingVotes.add(voteId);
  await interaction.deferUpdate();

  try {
    const vote = await (deps.findVote ?? findContestVote)(voteId);
    if (!vote || !interaction.guild || interaction.guildId !== vote.guildId) {
      await interaction.followUp({ content: "투표 정보를 찾을 수 없습니다.", ephemeral: true });
      return;
    }
    const holdReason = contestActionHoldReason(vote);
    if (holdReason) {
      await interaction.followUp({ content: "공고 마감일이 지났거나 확인되지 않아 투표와 준비 작업을 시작하지 않았습니다. 원문 공고를 확인해 주세요.", ephemeral: true });
      return;
    }

    const channel = await interaction.guild.channels.fetch(vote.channelId).catch(() => null);
    if (!(channel instanceof TextChannel)) {
      await interaction.followUp({ content: "투표가 진행된 채널을 찾을 수 없습니다.", ephemeral: true });
      return;
    }

    let eligibleVoterIds = vote.eligibleVoterIds;
    let majority = vote.majority;

    if (!eligibleVoterIds || majority === undefined) {
      const eligibleHumans = await getEligibleHumans(channel);
      eligibleVoterIds = [...eligibleHumans.keys()];
      majority = majorityOf(eligibleVoterIds.length);

      const migrated = await updateContestVote(vote.id, {
        eligibleVoterIds,
        majority,
      });
      if (!migrated) throw new Error("기존 투표의 참여 기준을 저장하지 못했습니다.");
    }

    const contestLink = vote.applicationUrl || vote.homepage || vote.url;

    if (!eligibleVoterIds.includes(interaction.user.id)) {
      await interaction.followUp({ content: "이 투표의 참여 대상이 아닙니다.", ephemeral: true });
      return;
    }

    if (vote.finalized) {
      await interaction.message.edit({
        embeds: [contestVoteEmbed(vote, vote.voterIds.length, majority, true, vote.planningStatus)],
        components: contestVoteComponents(vote.id, contestLink, true, vote.planningStatus, false, false, vote.homepage),
      });
      await interaction.followUp({ content: "이미 참여가 확정된 공모전입니다.", ephemeral: true });
      return;
    }

    if (vote.voterIds.includes(interaction.user.id)) {
      await interaction.followUp({
        content: `이미 투표했습니다. 현재 **${vote.voterIds.length}/${majority}명**이 투표했습니다.`,
        ephemeral: true,
      });
      return;
    }

    const voterIds = [...vote.voterIds, interaction.user.id];
    const reachedMajority = voterIds.length >= majority;
    let prepRoom: Awaited<ReturnType<typeof createPrepRoom>> | null = null;

    if (reachedMajority) {
      prepRoom = await createPrepRoom(channel, { ...vote, eligibleVoterIds, majority, voterIds });
    }

    const updated = await updateContestVote(vote.id, {
      eligibleVoterIds,
      majority,
      voterIds,
      finalized: reachedMajority,
      prepCategoryId: prepRoom?.categoryId,
    });
    if (!updated) throw new Error("투표 상태를 저장하지 못했습니다.");

    await interaction.message.edit({
      embeds: [contestVoteEmbed(updated, voterIds.length, majority, reachedMajority, updated.planningStatus)],
      components: contestVoteComponents(updated.id, updated.applicationUrl || updated.homepage || updated.url, reachedMajority, updated.planningStatus, false, false, updated.homepage),
    });

    const voteMessageUrl = `https://discord.com/channels/${updated.guildId}/${updated.channelId}/${updated.messageId}`;
    await channel.send({
      content: `@everyone\n<@${interaction.user.id}> 님이 **[${escapeMarkdownLinkText(updated.title)}](${voteMessageUrl})** 공모전에 투표했습니다.`,
      allowedMentions: { parse: ["everyone"], users: [interaction.user.id] },
    });

    if (!reachedMajority || !prepRoom) return;

    await channel.send({
      embeds: [new EmbedBuilder()
        .setTitle("✅ 공모전 참여 확정")
        .setDescription(`**${updated.title}** 공모전이 과반수 투표로 확정되었습니다.\n\n투표한 사람: ${voterMentions(voterIds)}\n투표 결과: **${voterIds.length}/${eligibleVoterIds.length}명**`)
        .addFields(
          { name: "공모전 정보", value: `<#${prepRoom.infoChannelId}>`, inline: true },
          { name: "아이디어", value: `<#${prepRoom.ideaChannelId}>`, inline: true },
          { name: "토론", value: `<#${prepRoom.discussionChannelId}>`, inline: true },
          { name: "개인정보", value: `<#${prepRoom.personalChannelId}>`, inline: true },
        )
        .setURL(updated.homepage || updated.url)],
    });
  } catch (error) {
    console.error(`공모전 투표 처리 실패 (${voteId})`, error);
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    await interaction.followUp({ content: `❌ 투표 처리에 실패했습니다.\n\`${message}\``, ephemeral: true }).catch(() => undefined);
  } finally {
    processingVotes.delete(voteId);
  }
}

export async function handleContestPlanButton(
  interaction: ButtonInteraction,
  deps?: {
    workflow: { store: SQLiteProjectWorkflowStore; enabled: boolean; isOwner: (userId: string) => boolean };
    schedule?: SQLiteContestScheduleStore;
    github?: { service?: ProjectGitHubSnapshotService; repository: string };
    findVote?: typeof findContestVote;
    researchPromotionRequired?: boolean;
    getResearchPromotionDigest?: (url: string) => string | undefined;
  },
): Promise<void> {
  if (!interaction.customId.startsWith("contest_plan:")) return;
  const voteId = interaction.customId.slice("contest_plan:".length);
  if (!voteId) return;
  if (processingPlans.has(voteId)) {
    await interaction.reply({ content: "이미 기획 요청을 처리 중입니다. 잠시 뒤 준비 공간을 확인해 주세요.", ephemeral: true });
    return;
  }

  processingPlans.add(voteId);
  await interaction.deferUpdate();
  try {
    const vote = await (deps?.findVote ?? findContestVote)(voteId);
    if (!vote || !interaction.guild || interaction.guildId !== vote.guildId
      || (interaction.message.id !== vote.messageId && interaction.message.id !== vote.deadlineReminderMessageId)) {
      await interaction.followUp({ content: "이 공고 카드의 기획 정보를 찾을 수 없습니다.", ephemeral: true });
      return;
    }
    const holdReason = contestActionHoldReason(vote);
    if (holdReason) {
      await interaction.followUp({ content: "공고 마감일이 지났거나 확인되지 않아 기획 workflow를 시작하지 않았습니다. 원문 공고를 확인해 주세요.", ephemeral: true });
      return;
    }
    // Historical cards can outlive a scope-policy change. Re-run the same publication gate
    // at the side-effect boundary so stale game/music/nonsoftware cards cannot create projects.
    const scopeDecision = classifyGuinyoonContest(vote);
    if (!isGuinyoonContestEligible(scopeDecision)) {
      await interaction.followUp({ content: "현재 GUINYOON 공모전 범위에 맞지 않아 기획 workflow를 시작하지 않았습니다.", ephemeral: true });
      return;
    }
    if (deps?.researchPromotionRequired && (!vote.researchDigest || deps.getResearchPromotionDigest?.(vote.url) !== vote.researchDigest)) {
      await interaction.followUp({ content: "현재 공고 revision의 공식자료 조사 결과가 없어 기획 workflow를 시작하지 않았습니다. 조사 완료 뒤 다시 시도해 주세요.", ephemeral: true });
      return;
    }
    if (vote.eligibleVoterIds && !vote.eligibleVoterIds.includes(interaction.user.id) && !deps?.workflow?.isOwner(interaction.user.id)) {
      await interaction.followUp({ content: "이 채널에서 공모전 기획을 시작할 수 있는 대상이 아닙니다.", ephemeral: true });
      return;
    }
    const source = await interaction.guild.channels.fetch(vote.channelId).catch(() => null);
    if (!(source instanceof TextChannel)) {
      await interaction.followUp({ content: "공고 채널을 찾지 못해 기획을 시작하지 못했습니다.", ephemeral: true });
      return;
    }

    if (!deps?.workflow?.enabled) {
      await interaction.followUp({ content: "통합 프로젝트 workflow가 비활성 상태라 기획을 시작하지 않았습니다. 이전 단일 GPT 초안 경로는 사용하지 않습니다.", ephemeral: true });
      return;
    }
    if (!deps.workflow.isOwner(interaction.user.id)) {
      await interaction.followUp({ content: "기획 workflow는 등록된 창업자 계정만 시작할 수 있습니다.", ephemeral: true });
      return;
    }
    const sourceSnapshot = createContestWorkflowSourceSnapshot(vote);
    const baseKey = `contest:${vote.guildId}:${vote.id}`;
    const priorWorkflow = deps.workflow.store.getByIdempotencyKey(baseKey);
    const runKey = contestPlanningRunKey(baseKey, priorWorkflow, sourceSnapshot.sha256);
    let workflow = deps.workflow.store.create({
      id: randomUUID(), idempotencyKey: runKey,
      ownerId: interaction.user.id, guildId: vote.guildId, title: vote.title,
      source: { kind: "contest", ref: vote.homepage || vote.url, filename: sourceSnapshot.filename, sha256: sourceSnapshot.sha256 },
    });
    if (runKey !== baseKey && priorWorkflow?.categoryId && priorWorkflow.id !== workflow.id) {
      // The first rubric-based run gets a fresh workflow identity. Delete only the prior run's
      // marker-verified Discord space; leave its durable workflow record as audit history.
      await new DiscordGuildProjectWorkflowPort(interaction.guild, source).deleteWorkflowSpace({
        workflowId: priorWorkflow.id,
        categoryId: priorWorkflow.categoryId,
        categoryName: projectWorkflowCategoryName(priorWorkflow.title, priorWorkflow.id),
      });
    }
    workflow = deps.workflow.store.attachSourceContext(workflow.id, interaction.user.id, workflow.version, {
      filename: sourceSnapshot.filename, text: sourceSnapshot.text, sha256: sourceSnapshot.sha256,
    });
    const space = await provisionProjectWorkflowSpace({
      store: deps.workflow.store,
      port: new DiscordGuildProjectWorkflowPort(interaction.guild, source),
      workflowId: workflow.id,
      guildId: vote.guildId,
      actorId: interaction.user.id,
    });
    workflow = space.workflow;
    let githubLinkStatus = "";
    if (deps.github?.repository) {
      if (!deps.github.service) {
        githubLinkStatus = "\n⚠️ GitHub 읽기 검수는 서버에서 꺼져 있어 저장소 자동 연결을 대기 중입니다.";
      } else {
      try {
        deps.github.service.bindProject({ workflowId: workflow.id, guildId: workflow.guildId,
          ownerId: workflow.ownerId, repository: deps.github.repository });
        githubLinkStatus = `\n🔗 GitHub 저장소 연결: **${deps.github.repository}**`;
      } catch (error) {
        const code = error instanceof Error && /^[a-z0-9_:-]{1,80}$/iu.test(error.message) ? error.message : "github_binding_failed";
        githubLinkStatus = `\n⚠️ GitHub 연결은 보류됐습니다. \`${code}\``;
      }
      }
    }
    const overview = await interaction.guild.channels.fetch(space.channels.overview).catch(() => null);
    if (!(overview instanceof TextChannel)) throw new Error("workflow_overview_channel_unavailable");
    let card = workflow.controlMessageId ? await overview.messages.fetch(workflow.controlMessageId).catch(() => null) : null;
    if (!card) {
      card = await overview.send({ ...projectWorkflowCard(workflow), allowedMentions: { parse: [] } });
      workflow = deps.workflow.store.setControlMessage(workflow.id, interaction.user.id, workflow.version, card.id);
    }
    await card.edit(projectWorkflowCard(workflow));
    await interaction.followUp({
      content: `✅ **${vote.title}** 프로젝트 작업공간을 열고 조사·이설/구인윤 검토를 시작했습니다.\n📁 ${space.categoryName}\n<#${space.channels.overview}>${githubLinkStatus}`,
      ephemeral: false,
      allowedMentions: { parse: [] },
    });
    return;
  } catch (error) {
    console.error(`공모전 workflow 시작 실패 (${voteId})`, error instanceof Error ? error.name : "unknown");
    const code = error instanceof Error && /^[a-z0-9_:-]{1,90}$/iu.test(error.message) ? error.message : "project_workflow_start_failed";
    await interaction.followUp({ content: `통합 기획 workflow를 시작하지 못했습니다. \`${code}\``, ephemeral: true }).catch(() => undefined);
    const vote = await findContestVote(voteId).catch(() => null);
    if (vote) await interaction.message.edit({
      embeds: [contestVoteEmbed(vote, vote.voterIds.length, vote.majority ?? 1, vote.finalized, vote.planningStatus)],
      components: contestVoteComponents(vote.id, vote.applicationUrl || vote.homepage || vote.url, vote.finalized, vote.planningStatus,
        Boolean(deps?.schedule?.get(vote.guildId, vote.id, interaction.user.id)), false, vote.homepage),
    }).catch(() => undefined);
  } finally {
    processingPlans.delete(voteId);
  }
}

/** Adds the new application button to still-open contest cards once; expired cards are left untouched. */
export async function ensureContestApplicationButtons(
  client: Client,
  schedule: SQLiteContestScheduleStore,
  ownerIds: readonly string[],
  now = new Date(),
): Promise<number> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  let updated = 0;
  for (const vote of await listContestVotes()) {
    const deadline = resolveContestDeadline(vote).deadlineDate;
    if (deadline && deadline < today) continue;
    const channel = await client.channels.fetch(vote.channelId).catch(() => null);
    if (!(channel instanceof TextChannel)) continue;
    const message = await channel.messages.fetch(vote.messageId).catch(() => null);
    const hasApplicationButton = message?.components.some((row) => "components" in row
      && row.components.some((component) => "customId" in component && component.customId === `contest_apply:${vote.id}`));
    if (!message || hasApplicationButton) continue;
    await message.edit({ components: contestVoteComponents(vote.id, vote.applicationUrl || vote.homepage || vote.url, vote.finalized,
      vote.planningStatus, ownerIds.some((ownerId) => Boolean(schedule.get(vote.guildId, vote.id, ownerId))), false, vote.homepage) });
    updated += 1;
  }
  return updated;
}

export async function handleContestApplicationButton(
  interaction: ButtonInteraction,
  deps: { store: SQLiteContestScheduleStore; isOwner: (userId: string) => boolean; findVote?: typeof findContestVote },
): Promise<boolean> {
  if (!interaction.customId.startsWith("contest_apply:")) return false;
  const contestId = interaction.customId.slice("contest_apply:".length);
  if (!contestId || !interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "공모전 서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return true;
  }
  if (!deps.isOwner(interaction.user.id)) {
    await interaction.reply({ content: "등록된 창업자만 개인 지원 일정을 추가할 수 있습니다.", ephemeral: true });
    return true;
  }
  await interaction.deferReply({ ephemeral: true });
  try {
    const contest = await (deps.findVote ?? findContestVote)(contestId);
    if (!contest || contest.guildId !== interaction.guildId) throw new Error("contest_not_found");
    const holdReason = contestActionHoldReason(contest);
    if (holdReason) throw new Error(`contest_action_held:${holdReason}`);
    const resolved = resolveContestDeadline(contest);
    const dateFromTimestamp = contest.deadlineAt ? new Date(contest.deadlineAt) : undefined;
    const deadlineDate = resolved.deadlineDate
      ?? (dateFromTimestamp && !Number.isNaN(dateFromTimestamp.getTime())
        ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(dateFromTimestamp)
        : undefined);
    const registered = deps.store.register({
      guildId: contest.guildId, contestId: contest.id, ownerId: interaction.user.id,
      title: contest.title, url: contest.applicationUrl || contest.homepage || contest.url, host: contest.host,
      deadlineDate, deadlineAt: contest.deadlineAt,
    });
    const channel = await ensureSharedScheduleChannel(interaction.guild);
    await refreshSharedSchedulePanel(channel, deps.store);
    await interaction.message.edit({
      embeds: [contestVoteEmbed(contest, contest.voterIds.length, contest.majority ?? 1, contest.finalized, contest.planningStatus)],
      components: contestVoteComponents(contest.id, contest.applicationUrl || contest.homepage || contest.url, contest.finalized,
        contest.planningStatus, true, false, contest.homepage),
    }).catch(() => undefined);
    await interaction.editReply(`✅ **${registered.title}** 지원 일정을 등록했습니다.\n${registered.deadlineDate ? `마감: **${registered.deadlineDate}**` : "마감 날짜는 확인이 필요합니다."}\n공용 <#${channel.id}> 달력에 반영했습니다.`);
  } catch (error) {
    const code = error instanceof Error && /^[a-z0-9_:-]{1,80}$/iu.test(error.message) ? error.message : "contest_schedule_failed";
    await interaction.editReply(`지원 일정 등록에 실패했습니다. \`${code}\``);
  }
  return true;
}
