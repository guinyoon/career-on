import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
  ModalBuilder,
  ModalSubmitInteraction,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  TextInputBuilder,
  TextInputStyle,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import { config } from "../config.js";
import { GitHubWebhookService } from "./github.js";
import {
  findGitHubAccount,
  GitHubUserService,
  linkGitHubAccount,
  listGitHubAccounts,
  type GitHubAccountLink,
  unlinkGitHubAccount,
} from "./github-user.js";
import {
  classifyGitHubError,
  defaultGitHubDirectory,
  DEFAULT_LOOKUP_TIMEOUT_MS,
  githubFailureText,
  withTimeout,
  type GitHubDirectory,
  type GitHubLookupFailure,
} from "./project-experience/github-directory.js";
import {
  findProject,
  listProjects,
  projectRepositories,
  repositoryRoleLabel,
  type StoredProject,
} from "./projects.js";

export type ProjectGitHubAction = "connect" | "profile" | "join" | "disconnect";

export type GitHubAccountActionPlan =
  | { kind: "connect" }
  | { kind: "connect_required" }
  | { kind: "not_linked" }
  | { kind: "join"; username: string }
  | { kind: "profile"; username: string }
  | { kind: "disconnect"; username: string };

export function buildProjectGitHubId(action: ProjectGitHubAction, projectId: string): string {
  return `project_github:${action}:${projectId}`;
}

export function parseProjectGitHubId(customId: string): {
  action: ProjectGitHubAction;
  projectId: string;
} | null {
  const match = /^project_github:(connect|profile|join|disconnect):([A-Za-z0-9_-]+)$/.exec(customId);
  return match
    ? { action: match[1] as ProjectGitHubAction, projectId: match[2]! }
    : null;
}

export function buildGitHubConnectModalId(projectId: string): string {
  return `project_github_connect_modal:${projectId}`;
}

export function parseGitHubConnectModalId(customId: string): { projectId: string } | null {
  const match = /^project_github_connect_modal:([A-Za-z0-9_-]+)$/.exec(customId);
  return match ? { projectId: match[1]! } : null;
}

export function normalizeGitHubUsername(value: string): string {
  const username = value.trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(username)) {
    throw new Error("올바른 GitHub 사용자명을 입력해주세요.");
  }
  return username;
}

export function githubJoinUsername(link: GitHubAccountLink | null): string | null {
  return link?.githubLogin ?? null;
}

export function githubAccountActionPlan(
  action: ProjectGitHubAction,
  link: GitHubAccountLink | null,
): GitHubAccountActionPlan {
  if (action === "connect") return { kind: "connect" };
  if (!link) return action === "disconnect" ? { kind: "not_linked" } : { kind: "connect_required" };
  if (action === "join") return { kind: "join", username: link.githubLogin };
  if (action === "profile") return { kind: "profile", username: link.githubLogin };
  return { kind: "disconnect", username: link.githubLogin };
}

export function findDuplicateGitHubAccount(
  links: GitHubAccountLink[],
  guildId: string,
  discordUserId: string,
  githubLogin: string,
): GitHubAccountLink | null {
  const normalized = githubLogin.trim().toLowerCase();
  return links.find((link) =>
    link.guildId === guildId
    && link.discordUserId !== discordUserId
    && link.githubLogin.toLowerCase() === normalized,
  ) ?? null;
}

function repositoryLink(label: string, url: string): ButtonBuilder {
  return new ButtonBuilder()
    .setLabel(label)
    .setEmoji("🐙")
    .setStyle(ButtonStyle.Link)
    .setURL(url);
}

function repositoryLinks(project: StoredProject, limit: number): ButtonBuilder[] {
  return projectRepositories(project)
    .slice(0, limit)
    .map((repository) => repositoryLink(repositoryRoleLabel(repository), repository.url));
}

export function githubAccountPanel(project: StoredProject, link: GitHubAccountLink | null) {
  if (!link) {
    return {
      content: [
        `🐙 **${project.name} GitHub**`,
        "GitHub 계정 연결이 필요합니다.",
        "한 번 연결하면 이 서버의 다른 프로젝트에서도 같은 계정을 재사용합니다.",
      ].join("\n"),
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(buildProjectGitHubId("connect", project.id))
            .setLabel("GitHub 계정 연결")
            .setEmoji("🔗")
            .setStyle(ButtonStyle.Primary),
          ...repositoryLinks(project, 4),
        ),
      ],
      ephemeral: true as const,
    };
  }

  return {
    content: [
      `🐙 **${project.name} GitHub**`,
      `연결 계정: **@${link.githubLogin}**`,
      `Organization: **${project.organization}**`,
      "프로젝트 참여 시 이 계정을 그대로 사용합니다.",
    ].join("\n"),
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(buildProjectGitHubId("join", project.id))
          .setLabel("Organization 참여")
          .setEmoji("🚀")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(buildProjectGitHubId("profile", project.id))
          .setLabel("내 프로필")
          .setEmoji("👤")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(buildProjectGitHubId("disconnect", project.id))
          .setLabel("연결 해제")
          .setEmoji("🔌")
          .setStyle(ButtonStyle.Danger),
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(...repositoryLinks(project, 5)),
    ],
    ephemeral: true as const,
  };
}

async function resolveProject(projectId: string, guildId: string | null): Promise<StoredProject | null> {
  if (!guildId) return null;
  const project = await findProject(projectId);
  return project?.guildId === guildId ? project : null;
}

async function inviteStoredAccount(
  interaction: ButtonInteraction,
  project: StoredProject,
  username: string,
): Promise<void> {
  await interaction.deferReply({ ephemeral: true });
  try {
    await new GitHubWebhookService(config.githubToken).inviteOrganizationMember(project.organization, username);
    await interaction.editReply(
      `✅ GitHub **@${username}** 계정으로 **${project.organization}** Organization 초대를 보냈습니다.\nGitHub 알림 또는 이메일에서 초대를 수락하면 합류가 완료됩니다.`,
    );
  } catch (error) {
    console.error(`GitHub Organization 초대 실패 (${project.organization}/@${username})`, error);
    await interaction.editReply(
      "❌ Organization 초대에 실패했습니다. 이미 멤버/초대 대기 중인지 또는 관리자 GitHub 권한 설정을 확인해주세요.",
    );
  }
}

async function showLinkedProfile(
  interaction: ButtonInteraction,
  username: string,
): Promise<void> {
  await interaction.deferReply({ ephemeral: true });
  try {
    const profile = await new GitHubUserService(config.githubToken).getProfile(username);
    const details = [
      profile.bio?.trim() || null,
      profile.company ? `🏢 ${profile.company}` : null,
      profile.location ? `📍 ${profile.location}` : null,
    ].filter((value): value is string => Boolean(value));

    const embed = new EmbedBuilder()
      .setTitle(profile.name?.trim() ? `${profile.name.trim()} · @${profile.login}` : `@${profile.login}`)
      .setURL(profile.htmlUrl)
      .setThumbnail(profile.avatarUrl)
      .setDescription(details.join("\n").slice(0, 4096) || "연결된 GitHub 프로필입니다.")
      .addFields(
        { name: "📦 공개 저장소", value: String(profile.publicRepos), inline: true },
        { name: "👤 팔로워", value: String(profile.followers), inline: true },
        { name: "➡️ 팔로잉", value: String(profile.following), inline: true },
      );

    await interaction.editReply({ embeds: [embed] });
  } catch (error) {
    console.error(`GitHub 프로필 조회 실패 (@${username})`, error);
    await interaction.editReply("❌ GitHub 프로필을 불러오지 못했습니다. 다시 시도해주세요.");
  }
}

export async function handleProjectGitHubButton(interaction: ButtonInteraction): Promise<boolean> {
  const parsed = parseProjectGitHubId(interaction.customId);
  if (!parsed) return false;

  const project = await resolveProject(parsed.projectId, interaction.guildId);
  if (!project || !interaction.guildId) {
    await interaction.reply({ content: "연결 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  const link = await findGitHubAccount(interaction.guildId, interaction.user.id);
  const plan = githubAccountActionPlan(parsed.action, link);

  if (plan.kind === "connect") {
    await openGitHubConnectPicker(interaction, project.id);
    return true;
  }

  if (plan.kind === "connect_required") {
    await interaction.reply({
      content: "GitHub 계정 연결이 먼저 필요합니다. GitHub 패널에서 `GitHub 계정 연결`을 눌러주세요.",
      ephemeral: true,
    });
    return true;
  }

  if (plan.kind === "not_linked") {
    await interaction.reply({ content: "현재 연결된 GitHub 계정이 없습니다.", ephemeral: true });
    return true;
  }

  if (plan.kind === "join") {
    await inviteStoredAccount(interaction, project, plan.username);
    return true;
  }

  if (plan.kind === "profile") {
    await showLinkedProfile(interaction, plan.username);
    return true;
  }

  await unlinkGitHubAccount(interaction.guildId, interaction.user.id);
  await interaction.reply({
    ...githubAccountPanel(project, null),
    content: `✅ GitHub **@${plan.username}** 연결을 해제했습니다.\n\n${githubAccountPanel(project, null).content}`,
  });
  return true;
}

export async function handleGitHubConnectModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  const parsed = parseGitHubConnectModalId(interaction.customId);
  if (!parsed) return false;

  const project = await resolveProject(parsed.projectId, interaction.guildId);
  if (!project || !interaction.guildId) {
    await interaction.reply({ content: "연결 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  await interaction.deferReply({ ephemeral: true });
  const outcome = await connectGitHubUsername(
    interaction.guildId,
    interaction.user.id,
    interaction.fields.getTextInputValue("github_username"),
  );
  if (!outcome.ok) {
    await interaction.editReply(outcome.message);
    return true;
  }
  const panel = githubAccountPanel(project, outcome.link);
  await interaction.editReply({
    ...panel,
    content: `✅ GitHub **@${outcome.link.githubLogin}** 계정을 연결했어요.\n앞으로 이 서버의 프로젝트 참여에 이 계정을 다시 써요.\n\n${panel.content}`,
  });
  return true;
}

export async function handleLegacyProjectJoinButton(interaction: ButtonInteraction): Promise<boolean> {
  const match = /^project_join:([A-Za-z0-9_-]+)$/.exec(interaction.customId);
  if (!match) return false;

  const project = await resolveProject(match[1]!, interaction.guildId);
  if (!project || !interaction.guildId) {
    await interaction.reply({ content: "연결 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  const link = await findGitHubAccount(interaction.guildId, interaction.user.id);
  const username = githubJoinUsername(link);
  if (!username) {
    await interaction.reply({
      content: "GitHub 계정 연결이 먼저 필요합니다. 프로젝트 허브의 `GitHub` → `GitHub 계정 연결`을 눌러주세요.",
      ephemeral: true,
    });
    return true;
  }

  await inviteStoredAccount(interaction, project, username);
  return true;
}

// ---------------------------------------------------------------------------
// X-9: connect a GitHub account by picking a candidate instead of typing.
// ---------------------------------------------------------------------------

export const GITHUB_CONNECT_PREFIX = "github_connect:";
/** Scope used when the picker is opened from `/github connect` rather than a project hub. */
export const GITHUB_CONNECT_SERVER_SCOPE = "server";
const CANDIDATE_LIMIT = 25;
const MAX_ORGANIZATIONS = 3;

export type GitHubConnectAction = "pick" | "manual" | "modal";

export function buildGitHubConnectId(action: GitHubConnectAction, scope: string): string {
  return `${GITHUB_CONNECT_PREFIX}${action}:${scope}`;
}

export function parseGitHubConnectId(customId: string): { action: GitHubConnectAction; scope: string } | null {
  const match = /^github_connect:(pick|manual|modal):([A-Za-z0-9_-]+)$/.exec(customId);
  return match ? { action: match[1] as GitHubConnectAction, scope: match[2]! } : null;
}

export type GitHubConnectDeps = {
  directory: () => GitHubDirectory | null;
  timeoutMs: number;
  listProjects: () => Promise<StoredProject[]>;
  findProject: (id: string) => Promise<StoredProject | null>;
  listAccounts: (guildId: string) => Promise<GitHubAccountLink[]>;
  findAccount: (guildId: string, discordUserId: string) => Promise<GitHubAccountLink | null>;
  linkAccount: (guildId: string, discordUserId: string, githubLogin: string) => Promise<GitHubAccountLink>;
};

const defaultConnectDeps: GitHubConnectDeps = {
  directory: defaultGitHubDirectory,
  timeoutMs: DEFAULT_LOOKUP_TIMEOUT_MS,
  listProjects,
  findProject,
  listAccounts: (guildId) => listGitHubAccounts(guildId),
  findAccount: findGitHubAccount,
  linkAccount: linkGitHubAccount,
};

function connectDeps(overrides: Partial<GitHubConnectDeps> = {}): GitHubConnectDeps {
  return { ...defaultConnectDeps, ...overrides };
}

function normalizeHandle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function editDistance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j]!;
      previous[j] = Math.min(
        above + 1,
        previous[j - 1]! + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return previous[b.length]!;
}

/** 0..1 resemblance between a GitHub login and a Discord name (ASCII letters/digits only). */
export function loginSimilarity(login: string, name: string): number {
  const a = normalizeHandle(login);
  const b = normalizeHandle(name);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a))) return 0.8;
  const ratio = 1 - editDistance(a, b) / Math.max(a.length, b.length);
  return ratio >= 0.6 ? Number((ratio * 0.7).toFixed(3)) : 0;
}

export type GitHubLoginCandidate = { login: string; score: number };

/**
 * Orders organization members by resemblance to the Discord names; members already linked
 * to another Discord user are left out. Remaining members fill the list alphabetically.
 */
export function rankGitHubLoginCandidates(
  members: string[],
  names: Array<string | null | undefined>,
  excluded: Iterable<string> = [],
  limit = CANDIDATE_LIMIT,
): GitHubLoginCandidate[] {
  const skip = new Set([...excluded].map((login) => login.toLowerCase()));
  const cleanNames = names.filter((name): name is string => Boolean(name?.trim()));
  const unique = [...new Map(members.map((login) => [login.toLowerCase(), login])).values()]
    .filter((login) => !skip.has(login.toLowerCase()));
  return unique
    .map((login) => ({ login, score: Math.max(0, ...cleanNames.map((name) => loginSimilarity(login, name))) }))
    .sort((left, right) => right.score - left.score || left.login.localeCompare(right.login))
    .slice(0, limit);
}

export type GitHubConnectPickerInput = {
  scope: string;
  organizations: string[];
  candidates: GitHubLoginCandidate[];
  current: string | null;
  /** Why candidates could not be listed; the panel then offers manual input only. */
  notice?: string;
};

type ConnectRow = ActionRowBuilder<MessageActionRowComponentBuilder>;

export function githubConnectPickerPanel(input: GitHubConnectPickerInput): { content: string; components: ConnectRow[] } {
  const manual = new ButtonBuilder()
    .setCustomId(buildGitHubConnectId("manual", input.scope))
    .setLabel("직접 입력")
    .setEmoji("✍️")
    .setStyle(ButtonStyle.Secondary);
  const lines = ["🐙 **GitHub 계정 연결**"];
  if (input.current) lines.push(`지금 연결된 계정: **@${input.current}** · 다른 계정을 고르면 바뀌어요.`);

  if (input.candidates.length === 0) {
    lines.push(`⚠️ ${input.notice ?? "고를 수 있는 GitHub 계정 후보가 없어요."}`);
    lines.push("**✍️ 직접 입력**을 눌러 GitHub 사용자명을 적어 주세요. 적으면 바로 GitHub에서 확인해 드려요.");
    return {
      content: lines.join("\n"),
      components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(manual)],
    };
  }

  lines.push(`**${input.organizations.join(", ")}** 멤버 중에서 내 계정을 골라 주세요. Discord 이름과 비슷한 계정이 위에 있어요.`);
  lines.push("목록에 없으면 **✍️ 직접 입력**을 눌러 주세요.");
  const select = new StringSelectMenuBuilder()
    .setCustomId(buildGitHubConnectId("pick", input.scope))
    .setPlaceholder("내 GitHub 계정 고르기")
    .addOptions(input.candidates.map((candidate) => ({
      label: `@${candidate.login}`.slice(0, 100),
      value: candidate.login,
      description: candidate.score > 0 ? "Discord 이름과 비슷해요" : "Organization 멤버",
      ...(candidate.score > 0 ? { emoji: "⭐" } : {}),
    })));
  return {
    content: lines.join("\n"),
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(select),
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(manual),
    ],
  };
}

type NamedInteraction = {
  guildId: string | null;
  user: { id: string; username: string; globalName?: string | null };
  member?: unknown;
};

function discordNames(interaction: NamedInteraction): string[] {
  const member = interaction.member as { displayName?: string; nick?: string | null } | null | undefined;
  return [member?.displayName, member?.nick, interaction.user.globalName, interaction.user.username]
    .filter((name): name is string => Boolean(name));
}

async function scopeOrganizations(
  scope: string,
  guildId: string,
  deps: GitHubConnectDeps,
): Promise<{ organizations: string[]; project: StoredProject | null }> {
  if (scope !== GITHUB_CONNECT_SERVER_SCOPE) {
    const project = await deps.findProject(scope);
    if (project?.guildId === guildId) return { organizations: [project.organization], project };
  }
  const projects = (await deps.listProjects()).filter((project) => project.guildId === guildId);
  const organizations = [...new Map(projects.map((project) => [project.organization.toLowerCase(), project.organization])).values()];
  return { organizations: organizations.slice(0, MAX_ORGANIZATIONS), project: null };
}

/** Builds the candidate picker for the user (no side effects besides read-only GitHub calls). */
export async function buildGitHubConnectPicker(
  interaction: NamedInteraction,
  scope: string,
  overrides: Partial<GitHubConnectDeps> = {},
): Promise<ReturnType<typeof githubConnectPickerPanel>> {
  const deps = connectDeps(overrides);
  const guildId = interaction.guildId ?? "";
  const current = (await deps.findAccount(guildId, interaction.user.id))?.githubLogin ?? null;
  const { organizations } = await scopeOrganizations(scope, guildId, deps);
  const base = { scope, organizations, current };

  const directory = deps.directory();
  if (!directory) return githubConnectPickerPanel({ ...base, candidates: [], notice: githubFailureText("no_token") });
  if (organizations.length === 0) {
    return githubConnectPickerPanel({
      ...base,
      candidates: [],
      notice: "이 서버에는 아직 GitHub Organization이 연결된 프로젝트가 없어서 후보를 찾을 수 없어요.",
    });
  }

  const members: string[] = [];
  let failure: GitHubLookupFailure | null = null;
  for (const organization of organizations) {
    try {
      members.push(...await withTimeout(directory.listOrganizationMembers(organization), deps.timeoutMs));
    } catch (error) {
      console.warn(`GitHub Organization 멤버 조회 실패 (${organization})`, error);
      failure = classifyGitHubError(error);
    }
  }
  const links = await deps.listAccounts(guildId);
  const taken = links.filter((link) => link.discordUserId !== interaction.user.id).map((link) => link.githubLogin);
  const candidates = rankGitHubLoginCandidates(members, discordNames(interaction), taken);
  const notice = candidates.length === 0
    ? failure ? githubFailureText(failure) : "Organization 멤버 중 고를 수 있는 계정이 없어요."
    : undefined;
  return githubConnectPickerPanel({ ...base, candidates, ...(notice ? { notice } : {}) });
}

/** Opens the ephemeral picker (from the hub button or `/github connect` without a username). */
export async function openGitHubConnectPicker(
  interaction: ButtonInteraction | ChatInputCommandInteraction,
  scope: string,
  overrides: Partial<GitHubConnectDeps> = {},
): Promise<void> {
  await interaction.deferReply({ ephemeral: true });
  await interaction.editReply(await buildGitHubConnectPicker(interaction, scope, overrides));
}

export type GitHubConnectOutcome =
  | { ok: true; link: GitHubAccountLink; name: string | null }
  | { ok: false; message: string };

/** Validates a username against GitHub right away and links it when it exists and is free. */
export async function connectGitHubUsername(
  guildId: string,
  discordUserId: string,
  raw: string,
  overrides: Partial<GitHubConnectDeps> = {},
): Promise<GitHubConnectOutcome> {
  const deps = connectDeps(overrides);
  let username: string;
  try {
    username = normalizeGitHubUsername(raw);
  } catch {
    return { ok: false, message: "❌ GitHub 사용자명 형식이 아니에요. 영문·숫자·하이픈(-)으로 39자 이내여야 해요." };
  }

  const directory = deps.directory();
  if (!directory) {
    return { ok: false, message: `❌ ${githubFailureText("no_token")} 그래서 사용자명을 확인할 수 없어요. 관리자에게 GITHUB_TOKEN 설정을 요청해 주세요.` };
  }

  let user: { login: string; name: string | null };
  try {
    user = await withTimeout(directory.getUser(username), deps.timeoutMs);
  } catch (error) {
    const kind = classifyGitHubError(error);
    if (kind === "not_found") {
      return { ok: false, message: `❌ GitHub에서 **@${username}** 사용자를 찾을 수 없어요. 철자를 확인해 주세요.` };
    }
    console.warn(`GitHub 사용자 확인 실패 (@${username})`, error);
    return { ok: false, message: `❌ ${githubFailureText(kind)} 잠시 뒤 다시 시도해 주세요.` };
  }

  const duplicate = findDuplicateGitHubAccount(await deps.listAccounts(guildId), guildId, discordUserId, user.login);
  if (duplicate) {
    return { ok: false, message: `❌ **@${user.login}** 계정은 이 서버의 다른 Discord 사용자에게 이미 연결되어 있어요.` };
  }
  return { ok: true, link: await deps.linkAccount(guildId, discordUserId, user.login), name: user.name };
}

async function connectedPayload(
  outcome: GitHubConnectOutcome,
  scope: string,
  guildId: string,
  deps: GitHubConnectDeps,
): Promise<{ content: string; components: ConnectRow[] }> {
  if (!outcome.ok) return { content: outcome.message, components: [] };
  const who = outcome.name ? `**@${outcome.link.githubLogin}** (${outcome.name})` : `**@${outcome.link.githubLogin}**`;
  const head = `✅ GitHub ${who} 계정을 연결했어요.`;
  const { project } = scope === GITHUB_CONNECT_SERVER_SCOPE
    ? { project: null }
    : await scopeOrganizations(scope, guildId, deps);
  if (project) {
    const panel = githubAccountPanel(project, outcome.link);
    return { content: `${head}\n\n${panel.content}`, components: panel.components as unknown as ConnectRow[] };
  }
  return {
    content: `${head}\n이제 프로젝트 저장소에 커밋하면 연결 사용자 로그에 Discord 계정이 함께 보여요.`,
    components: [],
  };
}

function connectModalFor(scope: string, title: string): ModalBuilder {
  const username = new TextInputBuilder()
    .setCustomId("github_username")
    .setLabel("GitHub 사용자명")
    .setPlaceholder("예: sunwoo162 (github.com/ 뒤의 이름)")
    .setMinLength(1)
    .setMaxLength(39)
    .setRequired(true)
    .setStyle(TextInputStyle.Short);
  return new ModalBuilder()
    .setCustomId(buildGitHubConnectId("modal", scope))
    .setTitle(title.slice(0, 45))
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(username));
}

export async function handleGitHubConnectButton(
  interaction: ButtonInteraction,
  overrides: Partial<GitHubConnectDeps> = {},
): Promise<boolean> {
  const parsed = parseGitHubConnectId(interaction.customId);
  if (!parsed || parsed.action !== "manual") return false;
  const deps = connectDeps(overrides);
  const project = parsed.scope === GITHUB_CONNECT_SERVER_SCOPE ? null : await deps.findProject(parsed.scope);
  await interaction.showModal(connectModalFor(parsed.scope, project ? `${project.name} · GitHub 연결` : "GitHub 계정 연결"));
  return true;
}

export async function handleGitHubConnectSelect(
  interaction: StringSelectMenuInteraction,
  overrides: Partial<GitHubConnectDeps> = {},
): Promise<boolean> {
  const parsed = parseGitHubConnectId(interaction.customId);
  if (!parsed || parsed.action !== "pick") return false;
  if (!interaction.guildId) {
    await interaction.reply({ content: "서버 안에서만 쓸 수 있어요.", ephemeral: true });
    return true;
  }
  const deps = connectDeps(overrides);
  await interaction.deferUpdate();
  const outcome = await connectGitHubUsername(interaction.guildId, interaction.user.id, interaction.values[0] ?? "", deps);
  await interaction.editReply(await connectedPayload(outcome, parsed.scope, interaction.guildId, deps));
  return true;
}

export async function handleGitHubConnectScopedModal(
  interaction: ModalSubmitInteraction,
  overrides: Partial<GitHubConnectDeps> = {},
): Promise<boolean> {
  const parsed = parseGitHubConnectId(interaction.customId);
  if (!parsed || parsed.action !== "modal") return false;
  if (!interaction.guildId) {
    await interaction.reply({ content: "서버 안에서만 쓸 수 있어요.", ephemeral: true });
    return true;
  }
  const deps = connectDeps(overrides);
  if (interaction.isFromMessage()) await interaction.deferUpdate();
  else await interaction.deferReply({ ephemeral: true });
  const outcome = await connectGitHubUsername(
    interaction.guildId,
    interaction.user.id,
    interaction.fields.getTextInputValue("github_username"),
    deps,
  );
  await interaction.editReply(await connectedPayload(outcome, parsed.scope, interaction.guildId, deps));
  return true;
}
