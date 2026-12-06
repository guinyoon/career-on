import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { resolveProjectFromChannel, type ProjectContextDeps } from "../ux/project-context.js";
import { findProject, type StoredProject } from "./projects.js";
import {
  applyToRecruitment,
  closeRecruitment,
  createRecruitment,
  decideApplication,
  discardRecruitment,
  forgetUser,
  formatKst,
  isApplicationId,
  isRecruitmentId,
  leadView,
  MAX_NOTE_LENGTH,
  ownApplications,
  publicSummary,
  randomRecruitId,
  RecruitError,
  RETENTION_DAYS,
  setRecruitmentMessage,
  sweepRecruitments,
  TeamRecruitStore,
  validateRecruitmentInput,
  withdrawApplication,
  type BackendVerification,
  type IdSource,
  type RecruitState,
  type Recruitment,
} from "./team-recruit.js";
import { backendLinkLabel, resolveActorRef, verifyBackendProject } from "./team-recruit-backend.js";

/**
 * F-13 Discord surface: /recruit open|mine|forget, the public recruitment post and its buttons.
 * Everything personal (notes, applicant lists) is shown only in ephemeral replies to the lead or
 * to the applicant themself. Public posts carry counts only and never ping anyone.
 */

const PREFIX = "team_recruit:";
const SWEEP_INTERVAL_MS = 5 * 60_000;
const REVIEW_PAGE = 5;
const NO_MENTIONS = { parse: [] as [] };

export const recruitCommand = new SlashCommandBuilder()
  .setName("recruit")
  .setDescription("프로젝트 팀원을 모집하고 지원을 관리해요.")
  .addSubcommand((sub) => sub.setName("open").setDescription("프로젝트 채널에서 팀원 모집 글을 올려요 (프로젝트 리드)"))
  .addSubcommand((sub) => sub.setName("mine").setDescription("내 지원 현황을 봐요 (나에게만 보여요)"))
  .addSubcommand((sub) => sub.setName("forget").setDescription("이 서버에 저장된 내 모집·지원 기록을 모두 지워요"));

type Env = Record<string, string | undefined>;
type ChannelsLike = { channels: { fetch(id: string): Promise<unknown> } };

export type TeamRecruitDeps = {
  store?: TeamRecruitStore;
  clock?: () => number;
  env?: Env;
  fetchImpl?: typeof fetch;
  nextId?: IdSource;
  context?: ProjectContextDeps;
  findProject?: (id: string) => Promise<StoredProject | null>;
  /** Whether the user may manage the project's category (ManageChannels + ViewChannel). */
  canLead?: (interaction: { guild: unknown; user: unknown }, project: StoredProject) => Promise<boolean>;
  /** Re-renders the public post. Default: fetch the message through the client and edit it. */
  refreshPost?: (client: ChannelsLike | null, recruitment: Recruitment, state: RecruitState) => Promise<void>;
};

let defaultStore: TeamRecruitStore | null = null;
const storeOf = (deps: TeamRecruitDeps) => deps.store ?? (defaultStore ??= new TeamRecruitStore());
const nowOf = (deps: TeamRecruitDeps) => (deps.clock ?? Date.now)();

// ---------- custom ids ----------

export type RecruitCustomId =
  | { action: "open"; projectId: string }
  | { action: "apply" | "withdraw" | "review" | "close" | "role"; recruitmentId: string }
  | { action: "note"; recruitmentId: string; roleIndex: number }
  | { action: "decide"; recruitmentId: string; applicationId: string; decision: "accept" | "decline" };

export function buildRecruitId(id: RecruitCustomId): string {
  switch (id.action) {
    case "open": return `${PREFIX}open:${id.projectId}`;
    case "note": return `${PREFIX}note:${id.recruitmentId}:${id.roleIndex}`;
    case "decide": return `${PREFIX}decide:${id.recruitmentId}:${id.applicationId}:${id.decision}`;
    default: return `${PREFIX}${id.action}:${id.recruitmentId}`;
  }
}

export function parseRecruitId(customId: string): RecruitCustomId | null {
  if (!customId.startsWith(PREFIX)) return null;
  const parts = customId.slice(PREFIX.length).split(":");
  const [action, first, second, third] = parts;
  if (action === "open" && parts.length === 2 && first && /^[A-Za-z0-9_-]{1,80}$/u.test(first)) return { action, projectId: first };
  if (!first || !isRecruitmentId(first)) return null;
  if ((action === "apply" || action === "withdraw" || action === "review" || action === "close" || action === "role") && parts.length === 2) {
    return { action, recruitmentId: first };
  }
  if (action === "note" && parts.length === 3 && second && /^\d$/u.test(second)) {
    return { action, recruitmentId: first, roleIndex: Number(second) };
  }
  if (action === "decide" && parts.length === 4 && second && isApplicationId(second) && (third === "accept" || third === "decline")) {
    return { action, recruitmentId: first, applicationId: second, decision: third };
  }
  return null;
}

// ---------- views ----------

function verificationLabel(value: BackendVerification): string {
  switch (value) {
    case "verified": return "확인됨";
    case "unverified": return "확인 못 함";
    case "not_configured": return "백엔드 연결 설정 없음";
    case "none": return "";
  }
}

const closeReasonLabel = { deadline: "마감 시각 도래", lead: "리드가 마감", full: "인원 충족" } as const;

/** Public post: no applicant identities, roles of applicants or notes. */
export function recruitPostPayload(recruitment: Recruitment, state: RecruitState) {
  const summary = publicSummary(state, recruitment);
  const closed = recruitment.status === "closed";
  const lines = [
    `${closed ? "🔒" : "📣"} **팀원 모집**${closed ? " (마감)" : ""}`,
    `리드: <@${recruitment.leadUserId}>`,
    `역할: ${recruitment.roles.join(", ")}`,
    `필요 기술: ${recruitment.skills.length ? recruitment.skills.join(", ") : "제한 없음"}`,
    `모집 인원: ${recruitment.slots === null ? "제한 없음" : `${recruitment.slots}명`}`,
    `마감: ${formatKst(recruitment.deadlineAt)}`,
    `백엔드 프로젝트: ${recruitment.backendProjectId ? `${recruitment.backendProjectId} (${verificationLabel(recruitment.backendVerification)})` : "미지정"}`,
    `지원 ${summary.applicants}명 · 합류 ${summary.accepted}명`,
  ];
  if (closed && recruitment.closedReason) lines.push(`마감 사유: ${closeReasonLabel[recruitment.closedReason]}`);
  lines.push(`-# 지원 메모는 리드만 봐요. 마감 ${RETENTION_DAYS}일 뒤 모집·지원 기록은 자동 삭제돼요.`);
  const id = recruitment.id;
  return {
    content: lines.join("\n"),
    allowedMentions: NO_MENTIONS,
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(buildRecruitId({ action: "apply", recruitmentId: id })).setLabel("지원하기").setStyle(ButtonStyle.Primary).setDisabled(closed),
      new ButtonBuilder().setCustomId(buildRecruitId({ action: "withdraw", recruitmentId: id })).setLabel("내 지원 취소·삭제").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(buildRecruitId({ action: "review", recruitmentId: id })).setLabel("지원자 보기 (리드)").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(buildRecruitId({ action: "close", recruitmentId: id })).setLabel("모집 마감 (리드)").setStyle(ButtonStyle.Danger).setDisabled(closed),
    )],
  };
}

/** Ephemeral lead panel. Notes appear only here. */
export function reviewPanelPayload(view: ReturnType<typeof leadView>) {
  const { recruitment, pending, accepted, declined } = view;
  const shown = pending.slice(0, REVIEW_PAGE);
  const lines = [`🗂️ **지원자 검토** · 대기 ${pending.length}명 · 합류 ${accepted.length}명 · 거절 ${declined}명`];
  if (!pending.length) lines.push("대기 중인 지원자가 없어요.");
  shown.forEach((application, index) => {
    lines.push(`${index + 1}. <@${application.userId}> · ${application.role}${application.note ? `\n   > ${application.note.replace(/\n/gu, " ")}` : ""}`);
  });
  if (pending.length > shown.length) lines.push(`… 외 ${pending.length - shown.length}명은 결정한 뒤 다시 표시돼요.`);
  if (accepted.length) lines.push(`합류: ${accepted.map((item) => `<@${item.userId}>(${item.role})`).join(", ")}`);
  lines.push("-# 이 화면과 메모는 리드에게만 보여요. 결정하면 메모는 지워져요.");
  return {
    content: lines.join("\n").slice(0, 2000),
    allowedMentions: NO_MENTIONS,
    components: shown.map((application, index) => new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(buildRecruitId({ action: "decide", recruitmentId: recruitment.id, applicationId: application.id, decision: "accept" }))
        .setLabel(`${index + 1}번 수락`).setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(buildRecruitId({ action: "decide", recruitmentId: recruitment.id, applicationId: application.id, decision: "decline" }))
        .setLabel(`${index + 1}번 거절`).setStyle(ButtonStyle.Secondary),
    )),
  };
}

function textRow(id: string, label: string, placeholder: string, required: boolean, style = TextInputStyle.Short, maxLength = 200) {
  return new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder()
    .setCustomId(id).setLabel(label).setPlaceholder(placeholder).setRequired(required).setStyle(style).setMaxLength(maxLength));
}

export function openModal(projectId: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(buildRecruitId({ action: "open", projectId }))
    .setTitle("팀원 모집 글 쓰기")
    .addComponents(
      textRow("roles", "모집 역할 (쉼표·줄바꿈 구분)", "예: 프론트엔드, 디자이너", true, TextInputStyle.Paragraph, 450),
      textRow("skills", "필요 기술 (선택)", "예: React, Figma", false, TextInputStyle.Paragraph, 650),
      textRow("deadline", "마감 (KST)", "예: 2026-12-20 또는 2026-12-20 18:00", true, TextInputStyle.Short, 16),
      textRow("slots", "모집 인원 (선택, 1~20)", "비우면 제한 없음", false, TextInputStyle.Short, 2),
      textRow("backend_project", "백엔드 프로젝트 id (선택)", "예: PRJ-1", false, TextInputStyle.Short, 80),
    );
}

export function noteModal(recruitmentId: string, roleIndex: number, role: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(buildRecruitId({ action: "note", recruitmentId, roleIndex }))
    .setTitle(`지원하기 · ${role}`.slice(0, 45))
    .addComponents(textRow("note", "한 줄 소개 (선택, 리드만 봐요)", "연락처는 적지 마세요", false, TextInputStyle.Paragraph, MAX_NOTE_LENGTH));
}

// ---------- helpers ----------

async function defaultCanLead(interaction: { guild: unknown; user: unknown }, project: StoredProject): Promise<boolean> {
  const guild = interaction.guild as { channels?: { fetch(id: string): Promise<any> } } | null;
  const category = await guild?.channels?.fetch(project.categoryId).catch(() => null);
  return category?.type === ChannelType.GuildCategory
    && (category.permissionsFor(interaction.user)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels]) ?? false);
}

export async function defaultRefreshPost(client: ChannelsLike | null, recruitment: Recruitment, state: RecruitState): Promise<void> {
  if (!client || !recruitment.messageId) return;
  const channel = await client.channels.fetch(recruitment.channelId).catch(() => null) as
    { messages?: { fetch(id: string): Promise<{ edit(payload: unknown): Promise<unknown> } | null> } } | null;
  const message = await channel?.messages?.fetch(recruitment.messageId).catch(() => null);
  await message?.edit(recruitPostPayload(recruitment, state)).catch(() => undefined);
}

async function refresh(deps: TeamRecruitDeps, client: ChannelsLike | null, recruitmentId: string): Promise<void> {
  try {
    const state = await storeOf(deps).read();
    const recruitment = state.recruitments.find((item) => item.id === recruitmentId);
    if (recruitment) await (deps.refreshPost ?? defaultRefreshPost)(client, recruitment, state);
  } catch (error) {
    console.warn("팀원 모집 글 갱신 실패", error instanceof Error ? error.message : error);
  }
}

const ephemeral = (content: string) => ({ content, ephemeral: true as const, allowedMentions: NO_MENTIONS });

function errorText(error: unknown): string {
  if (error instanceof RecruitError) return `❌ ${error.message}`;
  throw error;
}

const clientOf = (interaction: { client?: unknown }) => (interaction.client as ChannelsLike | undefined) ?? null;

// ---------- slash command ----------

export async function handleRecruitCommand(interaction: ChatInputCommandInteraction, deps: TeamRecruitDeps = {}): Promise<void> {
  if (!interaction.inGuild() || !interaction.guildId) {
    await interaction.reply(ephemeral("서버 안에서만 사용할 수 있어요."));
    return;
  }
  const guildId = interaction.guildId;
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "open") {
    const project = await resolveProjectFromChannel(interaction, deps.context);
    if (!project) {
      await interaction.reply(ephemeral("ℹ️ 프로젝트 채널 안에서 실행해 주세요. 모집 글은 그 프로젝트에 연결돼요."));
      return;
    }
    if (!await (deps.canLead ?? defaultCanLead)(interaction, project)) {
      await interaction.reply(ephemeral("이 프로젝트의 채널 관리 권한이 있는 리드만 모집 글을 올릴 수 있어요."));
      return;
    }
    await interaction.showModal(openModal(project.id));
    return;
  }
  if (subcommand === "mine") {
    const state = await storeOf(deps).read();
    const own = ownApplications(state, guildId, interaction.user.id);
    const statusLabel = { pending: "검토 대기", accepted: "합류", declined: "거절" } as const;
    const lines = own.length
      ? own.map(({ application, recruitment }) => {
          const membership = state.memberships.find((item) => item.recruitmentId === application.recruitmentId && item.userId === application.userId);
          const where = recruitment ? `${recruitment.roles.join("/")} 모집 · 마감 ${formatKst(recruitment.deadlineAt)}` : "정리된 모집";
          return `• ${application.role} · ${statusLabel[application.status]} · ${where}${membership ? `\n  ${backendLinkLabel(membership.backendLink.status)}` : ""}`;
        })
      : ["지원 기록이 없어요."];
    lines.push("-# 취소는 모집 글의 [내 지원 취소·삭제], 전부 지우기는 /recruit forget");
    await interaction.reply(ephemeral(lines.join("\n").slice(0, 2000)));
    return;
  }
  if (subcommand === "forget") {
    const removed = await storeOf(deps).update((state) => forgetUser(state, guildId, interaction.user.id));
    await interaction.reply(ephemeral(
      `🧹 지웠어요: 지원 ${removed.applications}건 · 팀원 기록 ${removed.memberships}건 · 내가 연 모집 ${removed.recruitments}건`,
    ));
  }
}

// ---------- modals ----------

async function handleOpenModal(interaction: ModalSubmitInteraction, projectId: string, deps: TeamRecruitDeps) {
  const guildId = interaction.guildId;
  const project = await (deps.findProject ?? findProject)(projectId);
  if (!guildId || !project || project.guildId !== guildId) {
    await interaction.reply(ephemeral("❌ 프로젝트를 찾을 수 없어요."));
    return;
  }
  if (!await (deps.canLead ?? defaultCanLead)(interaction, project)) {
    await interaction.reply(ephemeral("이 프로젝트의 채널 관리 권한이 있는 리드만 모집 글을 올릴 수 있어요."));
    return;
  }
  const channel = interaction.channel as { id: string; send?: (payload: unknown) => Promise<{ id: string }> } | null;
  if (!channel?.send) {
    await interaction.reply(ephemeral("❌ 이 채널에는 모집 글을 올릴 수 없어요."));
    return;
  }
  const field = (name: string) => interaction.fields.getTextInputValue(name) ?? "";
  const input = {
    guildId,
    localProjectId: project.id,
    channelId: channel.id,
    leadUserId: interaction.user.id,
    roles: field("roles"),
    skills: field("skills"),
    deadline: field("deadline"),
    slots: field("slots"),
    backendProjectId: field("backend_project"),
  };
  let valid: ReturnType<typeof validateRecruitmentInput>;
  try {
    valid = validateRecruitmentInput(input, nowOf(deps));
  } catch (error) {
    await interaction.reply(ephemeral(errorText(error)));
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  let verification: BackendVerification = "none";
  if (valid.backendProjectId) {
    const status = await verifyBackendProject(valid.backendProjectId, { env: deps.env, fetchImpl: deps.fetchImpl });
    if (status === "not_found") {
      await interaction.editReply({ content: "❌ 백엔드 프로젝트를 찾을 수 없거나 이 봇에 조회 권한이 없어요. id를 확인하거나 비워 두세요." });
      return;
    }
    verification = status;
  }
  const store = storeOf(deps);
  let recruitment: Recruitment;
  try {
    recruitment = await store.update((state) => createRecruitment(state, input, verification, nowOf(deps), deps.nextId ?? randomRecruitId));
  } catch (error) {
    await interaction.editReply({ content: errorText(error) });
    return;
  }
  try {
    const state = await store.read();
    const message = await channel.send(recruitPostPayload(recruitment, state));
    await store.update((current) => setRecruitmentMessage(current, guildId, recruitment.id, message.id));
  } catch (error) {
    await store.update((state) => discardRecruitment(state, guildId, recruitment.id));
    console.warn("팀원 모집 글 게시 실패", error instanceof Error ? error.message : error);
    await interaction.editReply({ content: "❌ 모집 글을 올리지 못했어요. 봇의 채널 권한을 확인해 주세요." });
    return;
  }
  const backendNote = recruitment.backendProjectId
    ? `\n백엔드 프로젝트 ${recruitment.backendProjectId}: ${verificationLabel(recruitment.backendVerification)}. 팀원 등록은 /v1 경로가 생길 때까지 로컬에 '연결 대기'로 남아요.`
    : "";
  await interaction.editReply({ content: `✅ 모집 글을 올렸어요. 마감 ${formatKst(recruitment.deadlineAt)}.${backendNote}` });
}

async function handleNoteModal(interaction: ModalSubmitInteraction, recruitmentId: string, roleIndex: number, deps: TeamRecruitDeps) {
  const guildId = interaction.guildId;
  if (!guildId) return;
  const note = interaction.fields.getTextInputValue("note") ?? "";
  let message: string;
  try {
    const result = await storeOf(deps).update((state) => {
      const recruitment = state.recruitments.find((item) => item.id === recruitmentId && item.guildId === guildId);
      const role = recruitment?.roles[roleIndex] ?? "";
      return applyToRecruitment(state, { guildId, recruitmentId, userId: interaction.user.id, role, note }, nowOf(deps), deps.nextId ?? randomRecruitId);
    });
    message = result.updated
      ? `✏️ 지원 내용을 바꿨어요 (${result.application.role}). 메모는 리드만 봐요.`
      : `✅ ${result.application.role}(으)로 지원했어요. 메모는 리드만 보고, 결정되면 지워져요. 현황은 /recruit mine`;
  } catch (error) {
    await interaction.reply(ephemeral(errorText(error)));
    return;
  }
  await interaction.reply(ephemeral(message));
  await refresh(deps, clientOf(interaction), recruitmentId);
}

export async function handleRecruitModal(interaction: ModalSubmitInteraction, deps: TeamRecruitDeps = {}): Promise<boolean> {
  const parsed = parseRecruitId(interaction.customId);
  if (!parsed) return false;
  if (parsed.action === "open") await handleOpenModal(interaction, parsed.projectId, deps);
  else if (parsed.action === "note") await handleNoteModal(interaction, parsed.recruitmentId, parsed.roleIndex, deps);
  else return false;
  return true;
}

// ---------- buttons & select ----------

export async function handleRecruitButton(interaction: ButtonInteraction, deps: TeamRecruitDeps = {}): Promise<boolean> {
  const parsed = parseRecruitId(interaction.customId);
  if (!parsed || parsed.action === "open" || parsed.action === "note" || parsed.action === "role") return false;
  const guildId = interaction.guildId;
  if (!guildId) return true;
  const store = storeOf(deps);
  const userId = interaction.user.id;
  try {
    if (parsed.action === "apply") {
      const state = await store.read();
      const recruitment = state.recruitments.find((item) => item.id === parsed.recruitmentId && item.guildId === guildId);
      if (!recruitment) throw new RecruitError("not_found", "모집 글을 찾을 수 없어요. 이미 정리되었을 수 있어요.");
      if (recruitment.status === "closed" || Date.parse(recruitment.deadlineAt) <= nowOf(deps)) throw new RecruitError("closed", "마감된 모집이에요.");
      if (recruitment.leadUserId === userId) throw new RecruitError("lead_cannot_apply", "모집한 리드는 지원할 수 없어요.");
      if (recruitment.roles.length === 1) {
        await interaction.showModal(noteModal(recruitment.id, 0, recruitment.roles[0]!));
        return true;
      }
      await interaction.reply({
        ...ephemeral("지원할 역할을 골라 주세요."),
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder()
          .setCustomId(buildRecruitId({ action: "role", recruitmentId: recruitment.id }))
          .setPlaceholder("역할 선택")
          .addOptions(recruitment.roles.map((role, index) => ({ label: role, value: String(index) }))))],
      });
      return true;
    }
    if (parsed.action === "withdraw") {
      const result = await store.update((state) => withdrawApplication(state, guildId, parsed.recruitmentId, userId));
      await interaction.reply(ephemeral(result.removed
        ? `🗑️ 내 지원 기록을 삭제했어요.${result.wasAccepted ? " 팀원 기록도 함께 지웠어요." : ""}`
        : "이 모집에 남은 내 지원 기록이 없어요."));
      if (result.removed) await refresh(deps, clientOf(interaction), parsed.recruitmentId);
      return true;
    }
    if (parsed.action === "review") {
      const view = leadView(await store.read(), guildId, parsed.recruitmentId, userId);
      await interaction.reply({ ...reviewPanelPayload(view), ephemeral: true });
      return true;
    }
    if (parsed.action === "close") {
      const result = await store.update((state) => closeRecruitment(state, guildId, parsed.recruitmentId, userId, nowOf(deps)));
      await interaction.reply(ephemeral(result.changed ? "🔒 모집을 마감했어요. 대기 중인 지원자는 계속 결정할 수 있어요." : "이미 마감된 모집이에요."));
      if (result.changed) await refresh(deps, clientOf(interaction), parsed.recruitmentId);
      return true;
    }
    if (parsed.action === "decide") {
      const env = deps.env ?? process.env;
      const result = await store.update((state) => {
        const applicant = state.applications.find((item) => item.id === parsed.applicationId)?.userId;
        const actorRef = applicant && parsed.decision === "accept" ? resolveActorRef(guildId, applicant, env) : null;
        return decideApplication(state, {
          guildId, recruitmentId: parsed.recruitmentId, applicationId: parsed.applicationId,
          actorUserId: userId, decision: parsed.decision, actorRef,
        }, nowOf(deps));
      });
      const view = leadView(await store.read(), guildId, parsed.recruitmentId, userId);
      const panel = reviewPanelPayload(view);
      const outcome = {
        accepted: `✅ <@${result.application.userId}> 합류 확정.${result.membership ? ` ${backendLinkLabel(result.membership.backendLink.status)}.` : ""}${result.closedAsFull ? " 인원이 차서 모집을 마감했어요." : ""}`,
        already_accepted: "ℹ️ 이미 합류가 확정된 지원자예요. 팀원 기록은 그대로예요.",
        declined: `거절했어요. 메모는 지웠어요.`,
        already_declined: "ℹ️ 이미 거절한 지원자예요.",
      }[result.outcome];
      await interaction.update({ ...panel, content: `${outcome}\n${panel.content}`.slice(0, 2000) });
      await refresh(deps, clientOf(interaction), parsed.recruitmentId);
      return true;
    }
  } catch (error) {
    await interaction.reply(ephemeral(errorText(error)));
    return true;
  }
  return false;
}

export async function handleRecruitSelect(interaction: StringSelectMenuInteraction, deps: TeamRecruitDeps = {}): Promise<boolean> {
  const parsed = parseRecruitId(interaction.customId);
  if (!parsed || parsed.action !== "role") return false;
  const index = Number(interaction.values[0]);
  const state = await storeOf(deps).read();
  const recruitment = state.recruitments.find((item) => item.id === parsed.recruitmentId && item.guildId === interaction.guildId);
  const role = recruitment?.roles[index];
  if (!recruitment || role === undefined || !Number.isInteger(index)) {
    await interaction.reply(ephemeral("❌ 모집 글이나 역할을 찾을 수 없어요."));
    return true;
  }
  await interaction.showModal(noteModal(recruitment.id, index, role));
  return true;
}

// ---------- deadline & retention ----------

export async function runTeamRecruitSweep(deps: TeamRecruitDeps = {}, client: ChannelsLike | null = null) {
  const result = await storeOf(deps).update((state) => sweepRecruitments(state, nowOf(deps)));
  if (result.closed.length) {
    const state = await storeOf(deps).read();
    for (const recruitment of result.closed) {
      const current = state.recruitments.find((item) => item.id === recruitment.id);
      if (current) await (deps.refreshPost ?? defaultRefreshPost)(client, current, state).catch(() => undefined);
    }
  }
  return { closed: result.closed.length, purged: result.purged };
}

/** Closes expired recruitments and purges old ones every five minutes (and once at start). */
export function startTeamRecruitScheduler(client: ChannelsLike, deps: TeamRecruitDeps = {}): NodeJS.Timeout {
  const tick = () => {
    runTeamRecruitSweep(deps, client).catch((error) => console.warn("팀원 모집 정리 실패", error instanceof Error ? error.message : error));
  };
  tick();
  const timer = setInterval(tick, SWEEP_INTERVAL_MS);
  timer.unref?.();
  return timer;
}
