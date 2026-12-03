import { randomBytes } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  Guild,
  ModalBuilder,
  ModalSubmitInteraction,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  TextInputBuilder,
  TextInputStyle,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import { parseGitHubRepository } from "../github.js";
import {
  assignRepositorySlots,
  sameRepository,
  type ProjectRepository,
  type ProjectRepositoryRole,
} from "../projects.js";
import {
  classifyGitHubError,
  defaultGitHubDirectory,
  DEFAULT_LOOKUP_TIMEOUT_MS,
  githubFailureText,
  withTimeout,
  type GitHubDirectory,
  type GitHubLookupFailure,
  type RepositoryChoice,
} from "./github-directory.js";
import {
  canProvisionProject,
  createProjectExperience,
  MAX_PROJECT_REPOSITORIES,
  projectSetupInputFromRepositories,
  projectSetupWarningLabel,
  validateProjectName,
  type ProjectSetupInput,
  type ProjectSetupResult,
} from "./project-setup.js";
import { projectSettingsPanel } from "./project-settings.js";

/**
 * `/project create` without typing URLs (X-9).
 *
 * 1. Modal: project name only.
 * 2. Ephemeral select of public Organization repositories the bot token can see (1..2).
 *    More than 25 → 🔎 search modal. No token / API error / timeout → ✍️ manual URL modal.
 * 3. Confirm: optional role per repository (frontend/backend/other), then create.
 * 4. Result shows the existing Notion/Figma settings buttons (both optional).
 *
 * State lives in an in-memory session (15 minutes). Clicking after expiry or a bot
 * restart clears the stale components and asks to run the command again.
 */

export const PROJECT_CREATE_PREFIX = "project_create:";
export const PROJECT_CREATE_NAME_MODAL_ID = "project_create:name";
export const PROJECT_CREATE_SESSION_TTL_MS = 15 * 60_000;
const SELECT_LIMIT = 25;

export type ProjectCreateAction =
  | "repos"
  | "role"
  | "search"
  | "search_modal"
  | "manual"
  | "manual_modal"
  | "confirm"
  | "back"
  | "cancel";

export function buildProjectCreateId(action: ProjectCreateAction, sessionId: string, index?: number): string {
  return index === undefined
    ? `${PROJECT_CREATE_PREFIX}${action}:${sessionId}`
    : `${PROJECT_CREATE_PREFIX}${action}:${sessionId}:${index}`;
}

export function parseProjectCreateId(customId: string): {
  action: ProjectCreateAction;
  sessionId: string;
  index?: number;
} | null {
  const match = /^project_create:(repos|role|search|search_modal|manual|manual_modal|confirm|back|cancel):([a-f0-9]{8,32})(?::(\d))?$/.exec(customId);
  if (!match) return null;
  return {
    action: match[1] as ProjectCreateAction,
    sessionId: match[2]!,
    ...(match[3] !== undefined ? { index: Number(match[3]) } : {}),
  };
}

export type ProjectCreateSession = {
  id: string;
  guildId: string;
  userId: string;
  name: string;
  /** Public Organization repositories the token can see; null when the lookup was not possible. */
  choices: RepositoryChoice[] | null;
  lookupFailure: GitHubLookupFailure | "no_org_repos" | null;
  query: string;
  selected: ProjectRepository[];
  creating: boolean;
  expiresAt: number;
};

export class ProjectCreateSessions {
  private readonly sessions = new Map<string, ProjectCreateSession>();

  constructor(
    private readonly ttlMs = PROJECT_CREATE_SESSION_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  create(input: Pick<ProjectCreateSession, "guildId" | "userId" | "name">): ProjectCreateSession {
    this.sweep();
    const session: ProjectCreateSession = {
      ...input,
      id: randomBytes(6).toString("hex"),
      choices: null,
      lookupFailure: null,
      query: "",
      selected: [],
      creating: false,
      expiresAt: this.now() + this.ttlMs,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  get(id: string): ProjectCreateSession | null {
    const session = this.sessions.get(id);
    if (!session) return null;
    if (session.expiresAt <= this.now()) {
      this.sessions.delete(id);
      return null;
    }
    session.expiresAt = this.now() + this.ttlMs;
    return session;
  }

  delete(id: string): void {
    this.sessions.delete(id);
  }

  get size(): number {
    return this.sessions.size;
  }

  private sweep(): void {
    const now = this.now();
    for (const [id, session] of this.sessions) if (session.expiresAt <= now) this.sessions.delete(id);
  }
}

export type ProjectCreateDeps = {
  directory: () => GitHubDirectory | null;
  createProject: (guild: Guild, input: ProjectSetupInput) => Promise<ProjectSetupResult>;
  sessions: ProjectCreateSessions;
  timeoutMs: number;
};

const defaultDeps: ProjectCreateDeps = {
  directory: defaultGitHubDirectory,
  createProject: createProjectExperience,
  sessions: new ProjectCreateSessions(),
  timeoutMs: DEFAULT_LOOKUP_TIMEOUT_MS,
};

function resolveDeps(overrides: Partial<ProjectCreateDeps> = {}): ProjectCreateDeps {
  return { ...defaultDeps, ...overrides };
}

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
export type ProjectCreatePanel = { content: string; components: Row[] };

const EXPIRED_TEXT = "⌛ 선택 시간이 지났어요. `/project create`를 다시 실행해 주세요.";

export function guessRepositoryRole(repo: string): ProjectRepositoryRole {
  const name = repo.toLowerCase();
  const tokens = name.split(/[^a-z0-9]+/).filter(Boolean);
  const has = (words: string[]) => tokens.some((token) => words.includes(token));
  if (name.includes("frontend") || has(["fe", "front", "web", "client", "ui", "app"])) return "frontend";
  if (name.includes("backend") || has(["be", "back", "server", "api"])) return "backend";
  return "other";
}

export function filterRepositoryChoices(choices: RepositoryChoice[], query: string): RepositoryChoice[] {
  const q = query.trim().toLowerCase();
  if (!q) return choices;
  return choices.filter((choice) => `${choice.owner}/${choice.repo}`.toLowerCase().includes(q));
}

function toProjectRepository(choice: Pick<RepositoryChoice, "owner" | "repo" | "url">, role: ProjectRepositoryRole): ProjectRepository {
  return { owner: choice.owner, repo: choice.repo, url: choice.url, role };
}

function button(id: string, label: string, style: ButtonStyle, emoji?: string): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  return emoji ? built.setEmoji(emoji) : built;
}

function row(...components: MessageActionRowComponentBuilder[]): Row {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

function cancelButton(session: ProjectCreateSession): ButtonBuilder {
  return button(buildProjectCreateId("cancel", session.id), "취소", ButtonStyle.Secondary);
}

function manualButton(session: ProjectCreateSession): ButtonBuilder {
  return button(buildProjectCreateId("manual", session.id), "직접 입력", ButtonStyle.Secondary, "✍️");
}

function lookupFailureText(failure: ProjectCreateSession["lookupFailure"]): string {
  if (failure === "no_org_repos") {
    return "봇의 GitHub 토큰으로 볼 수 있는 공개 Organization 저장소가 없어요.";
  }
  return failure ? githubFailureText(failure) : "";
}

export function manualFallbackPanel(session: ProjectCreateSession): ProjectCreatePanel {
  return {
    content: [
      `🧩 **${session.name}** 프로젝트 만들기`,
      `⚠️ ${lookupFailureText(session.lookupFailure)}`,
      "대신 **✍️ 직접 입력**을 눌러 공개 GitHub 저장소 주소를 붙여 넣어 주세요. 1개만 넣어도 돼요.",
    ].join("\n"),
    components: [row(manualButton(session), cancelButton(session))],
  };
}

export function repositoryPickerPanel(session: ProjectCreateSession): ProjectCreatePanel {
  const choices = session.choices ?? [];
  if (choices.length === 0) return manualFallbackPanel(session);

  const matches = filterRepositoryChoices(choices, session.query);
  const noMatch = session.query && matches.length === 0;
  const pool = noMatch ? choices : matches;
  const visible = pool.slice(0, SELECT_LIMIT);

  const lines = [
    `🧩 **${session.name}** 프로젝트에 연결할 GitHub 저장소를 골라 주세요.`,
    `1개만 골라도 되고, 프론트엔드·백엔드처럼 ${MAX_PROJECT_REPOSITORIES}개까지 고를 수 있어요.`,
  ];
  if (noMatch) lines.push(`🔎 '${session.query}'와 맞는 저장소가 없어서 전체 목록을 보여 드려요.`);
  else if (session.query) lines.push(`🔎 '${session.query}' 검색 결과 ${matches.length}개${matches.length > SELECT_LIMIT ? " 중 25개" : ""}예요.`);
  else if (choices.length > SELECT_LIMIT) {
    lines.push(`저장소가 ${choices.length}개라 최근에 작업한 25개만 보여요. 목록에 없으면 **🔎 검색**을 눌러 주세요.`);
  }
  lines.push("목록에 없는 공개 저장소는 **✍️ 직접 입력**으로 넣을 수 있어요.");

  const select = new StringSelectMenuBuilder()
    .setCustomId(buildProjectCreateId("repos", session.id))
    .setPlaceholder("저장소 선택 (1~2개)")
    .setMinValues(1)
    .setMaxValues(Math.min(MAX_PROJECT_REPOSITORIES, visible.length))
    .addOptions(visible.map((choice) => ({
      label: `${choice.owner}/${choice.repo}`.slice(0, 100),
      value: String(choices.indexOf(choice)),
      description: `🌐 공개${choice.description ? ` · ${choice.description}` : ""}`.slice(0, 100),
    })));

  const buttons: ButtonBuilder[] = [];
  if (choices.length > SELECT_LIMIT || session.query) {
    buttons.push(button(buildProjectCreateId("search", session.id), "검색", ButtonStyle.Primary, "🔎"));
  }
  buttons.push(manualButton(session), cancelButton(session));

  return { content: lines.join("\n"), components: [row(select), row(...buttons)] };
}

const ROLE_COPY: Record<ProjectRepositoryRole, string> = {
  frontend: "프론트엔드",
  backend: "백엔드",
  other: "기타",
};

export function confirmPanel(session: ProjectCreateSession, problem?: string): ProjectCreatePanel {
  const repositories = session.selected;
  const slots = repositories.length > 0 ? assignRepositorySlots(repositories) : null;
  const single = slots ? sameRepository(slots.frontend, slots.backend) : false;
  const logOf = (repository: ProjectRepository): string => {
    if (!slots) return "";
    if (single) return "💻・frontend-log";
    return sameRepository(repository, slots.frontend) ? "💻・frontend-log" : "🛠・backend-log";
  };

  const lines = [
    `🧩 **${session.name}** 프로젝트를 이렇게 만들어요.`,
    ...repositories.map((repository) =>
      `• \`${repository.owner}/${repository.repo}\` · 역할: ${ROLE_COPY[repository.role]} · 로그: ${logOf(repository)}`),
    "역할이 다르면 아래에서 바꿔 주세요. 그대로 두어도 괜찮아요.",
    "Notion·Figma는 만든 뒤 나오는 설정 버튼으로 연결할 수 있어요 (선택).",
  ];
  if (problem) lines.push(`\n❌ ${problem}`);

  const roleRows = repositories.map((repository, index) => row(
    new StringSelectMenuBuilder()
      .setCustomId(buildProjectCreateId("role", session.id, index))
      .setPlaceholder(`${repository.repo} 역할`.slice(0, 150))
      .addOptions((["frontend", "backend", "other"] as const).map((role) => ({
        label: `${repository.repo.slice(0, 60)} → ${ROLE_COPY[role]}`,
        value: role,
        default: repository.role === role,
      }))),
  ));

  return {
    content: lines.join("\n"),
    components: [
      ...roleRows,
      row(
        button(buildProjectCreateId("confirm", session.id), "프로젝트 만들기", ButtonStyle.Success, "✅")
          .setDisabled(repositories.length === 0 || Boolean(problem)),
        button(buildProjectCreateId("back", session.id), "다시 고르기", ButtonStyle.Secondary, "↩️"),
        cancelButton(session),
      ),
    ],
  };
}

export function selectionProblem(repositories: ProjectRepository[]): string | undefined {
  if (repositories.length === 0) return "저장소를 하나 이상 골라 주세요.";
  const owner = repositories[0]!.owner.toLowerCase();
  if (repositories.some((repository) => repository.owner.toLowerCase() !== owner)) {
    return "저장소는 모두 같은 GitHub Organization 아래에 있어야 해요. 다시 골라 주세요.";
  }
  return undefined;
}

export function projectNameModal(suggestion?: string): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId("name")
    .setLabel("프로젝트 이름")
    .setPlaceholder("예: Rain GJ")
    .setMinLength(2)
    .setMaxLength(50)
    .setRequired(true)
    .setStyle(TextInputStyle.Short);
  if (suggestion?.trim()) input.setValue(suggestion.trim().slice(0, 50));
  return new ModalBuilder()
    .setCustomId(PROJECT_CREATE_NAME_MODAL_ID)
    .setTitle("이설 프로젝트 만들기")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

function searchModal(session: ProjectCreateSession): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId("query")
    .setLabel("저장소 이름 일부")
    .setPlaceholder("예: rain-gj 또는 front")
    .setMaxLength(100)
    .setRequired(false)
    .setStyle(TextInputStyle.Short);
  if (session.query) input.setValue(session.query);
  return new ModalBuilder()
    .setCustomId(buildProjectCreateId("search_modal", session.id))
    .setTitle("저장소 검색")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

function manualModal(session: ProjectCreateSession): ModalBuilder {
  const first = new TextInputBuilder()
    .setCustomId("repo1")
    .setLabel("저장소 1 (GitHub 주소)")
    .setPlaceholder("https://github.com/org/frontend")
    .setRequired(true)
    .setStyle(TextInputStyle.Short);
  const second = new TextInputBuilder()
    .setCustomId("repo2")
    .setLabel("저장소 2 (선택)")
    .setPlaceholder("https://github.com/org/backend")
    .setRequired(false)
    .setStyle(TextInputStyle.Short);
  return new ModalBuilder()
    .setCustomId(buildProjectCreateId("manual_modal", session.id))
    .setTitle("저장소 직접 입력")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(first),
      new ActionRowBuilder<TextInputBuilder>().addComponents(second),
    );
}

/** Parses manually typed URLs into 1..2 repositories with guessed roles. */
export function parseManualRepositories(first: string, second: string): ProjectRepository[] {
  const values = [first, second].map((value) => value.trim()).filter(Boolean);
  if (values.length === 0) throw new Error("저장소 주소를 하나 이상 입력해 주세요.");
  const parsed = values.map((value) => parseGitHubRepository(value));
  const unique = parsed.filter((item, index) => parsed.findIndex((other) => sameRepository(other, item)) === index);
  if (unique.length === 1) return [toProjectRepository(unique[0]!, guessRepositoryRole(unique[0]!.repo))];
  return unique.map((item, index) => {
    const guessed = guessRepositoryRole(item.repo);
    return toProjectRepository(item, guessed === "other" ? (index === 0 ? "frontend" : "backend") : guessed);
  });
}

/** `/project create`: opens the name-only modal. */
export async function showProjectCreateNameModal(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !canProvisionProject(interaction.guild, interaction.user.id)) {
    await interaction.reply({ content: "프로젝트를 만들려면 서버의 채널 관리 권한이 필요해요.", ephemeral: true });
    return;
  }
  await interaction.showModal(projectNameModal());
}

type ComponentInteraction = ButtonInteraction | StringSelectMenuInteraction;

async function requireProjectCreatePermission(
  interaction: ComponentInteraction | ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.guild && canProvisionProject(interaction.guild, interaction.user.id)) return true;
  await interaction.reply({ content: "프로젝트를 만들려면 채널 관리 권한이 필요해요.", ephemeral: true });
  return false;
}

async function rejectStale(interaction: ComponentInteraction | ModalSubmitInteraction): Promise<void> {
  if (interaction.isModalSubmit()) {
    await interaction.reply({ content: EXPIRED_TEXT, ephemeral: true });
    return;
  }
  await interaction.update({ content: EXPIRED_TEXT, components: [] });
}

async function updateFromModal(interaction: ModalSubmitInteraction, panel: ProjectCreatePanel): Promise<void> {
  if (interaction.isFromMessage()) await interaction.update(panel);
  else await interaction.reply({ ...panel, ephemeral: true });
}

function sessionFor(
  deps: ProjectCreateDeps,
  sessionId: string,
  interaction: { guildId: string | null; user: { id: string } },
): ProjectCreateSession | null {
  const session = deps.sessions.get(sessionId);
  if (!session) return null;
  if (session.guildId !== interaction.guildId || session.userId !== interaction.user.id) return null;
  return session;
}

/** Loads Organization repositories into the session, recording why when it cannot. */
export async function loadRepositoryChoices(session: ProjectCreateSession, deps: ProjectCreateDeps): Promise<void> {
  const directory = deps.directory();
  if (!directory) {
    session.choices = null;
    session.lookupFailure = "no_token";
    return;
  }
  try {
    const all = await withTimeout(directory.listRepositories(), deps.timeoutMs);
    const organizationRepos = all.filter((choice) => choice.ownerType === "Organization" && choice.private === false);
    session.choices = organizationRepos;
    session.lookupFailure = organizationRepos.length === 0 ? "no_org_repos" : null;
  } catch (error) {
    console.warn("GitHub 저장소 목록 조회 실패", error);
    session.choices = null;
    session.lookupFailure = classifyGitHubError(error);
  }
}

function pickerOrFallback(session: ProjectCreateSession): ProjectCreatePanel {
  return session.choices && session.choices.length > 0 ? repositoryPickerPanel(session) : manualFallbackPanel(session);
}

export async function handleProjectCreateModal(
  interaction: ModalSubmitInteraction,
  overrides: Partial<ProjectCreateDeps> = {},
): Promise<boolean> {
  if (!interaction.customId.startsWith(PROJECT_CREATE_PREFIX)) return false;
  if (!await requireProjectCreatePermission(interaction)) return true;
  const deps = resolveDeps(overrides);

  if (interaction.customId === PROJECT_CREATE_NAME_MODAL_ID) {
    if (!interaction.guildId) {
      await interaction.reply({ content: "서버 안에서만 쓸 수 있어요.", ephemeral: true });
      return true;
    }
    let name: string;
    try {
      name = validateProjectName(interaction.fields.getTextInputValue("name"));
    } catch (error) {
      await interaction.reply({ content: `❌ ${(error as Error).message}`, ephemeral: true });
      return true;
    }
    await interaction.deferReply({ ephemeral: true });
    const session = deps.sessions.create({ guildId: interaction.guildId, userId: interaction.user.id, name });
    await loadRepositoryChoices(session, deps);
    await interaction.editReply(pickerOrFallback(session));
    return true;
  }

  const parsed = parseProjectCreateId(interaction.customId);
  if (!parsed) return false;
  const session = sessionFor(deps, parsed.sessionId, interaction);
  if (!session) {
    await rejectStale(interaction);
    return true;
  }

  if (parsed.action === "search_modal") {
    session.query = interaction.fields.getTextInputValue("query").trim();
    await updateFromModal(interaction, repositoryPickerPanel(session));
    return true;
  }

  if (parsed.action === "manual_modal") {
    try {
      session.selected = parseManualRepositories(
        interaction.fields.getTextInputValue("repo1"),
        interaction.fields.getTextInputValue("repo2"),
      );
    } catch (error) {
      await interaction.reply({
        content: `❌ ${(error as Error).message}\n**✍️ 직접 입력**을 다시 눌러 주소를 고쳐 주세요.`,
        ephemeral: true,
      });
      return true;
    }
    await updateFromModal(interaction, confirmPanel(session, selectionProblem(session.selected)));
    return true;
  }
  return false;
}

export async function handleProjectCreateSelect(
  interaction: StringSelectMenuInteraction,
  overrides: Partial<ProjectCreateDeps> = {},
): Promise<boolean> {
  const parsed = parseProjectCreateId(interaction.customId);
  if (!parsed || (parsed.action !== "repos" && parsed.action !== "role")) return false;
  if (!await requireProjectCreatePermission(interaction)) return true;
  const deps = resolveDeps(overrides);
  const session = sessionFor(deps, parsed.sessionId, interaction);
  if (!session) {
    await rejectStale(interaction);
    return true;
  }

  if (parsed.action === "repos") {
    const choices = session.choices ?? [];
    const picked = interaction.values
      .map((value) => choices[Number(value)])
      .filter((choice): choice is RepositoryChoice => choice?.ownerType === "Organization" && choice.private === false)
      .slice(0, MAX_PROJECT_REPOSITORIES);
    session.selected = picked.map((choice) => toProjectRepository(choice, guessRepositoryRole(choice.repo)));
    if (session.selected.length === 2 && session.selected.every((repository) => repository.role === "other")) {
      session.selected[0]!.role = "frontend";
      session.selected[1]!.role = "backend";
    }
    await interaction.update(confirmPanel(session, selectionProblem(session.selected)));
    return true;
  }

  const target = parsed.index !== undefined ? session.selected[parsed.index] : undefined;
  const role = interaction.values[0];
  if (target && (role === "frontend" || role === "backend" || role === "other")) target.role = role;
  await interaction.update(confirmPanel(session, selectionProblem(session.selected)));
  return true;
}

export function createdPanel(result: ProjectSetupResult): ProjectCreatePanel {
  const repositories = result.project.repositories ?? [];
  const warningText = result.warnings.length
    ? `⚠️ 추가 설정이 필요해요: ${result.warnings.map(projectSetupWarningLabel).join(", ")}\n프로젝트는 만들어졌고, 📌・프로젝트 채널의 허브에서 상태를 볼 수 있어요.`
    : "✅ 가능한 연동을 모두 자동으로 설정했어요.";
  const settings = projectSettingsPanel(result.project);
  return {
    content: [
      `✅ **${result.project.name}** 프로젝트를 만들었어요.`,
      repositories.length ? `저장소: ${repositories.map((item) => `\`${item.owner}/${item.repo}\``).join(", ")}` : null,
      warningText,
      "📄 Notion · 🎨 Figma도 쓰려면 아래 버튼으로 링크를 붙여 넣어 주세요. 안 써도 괜찮아요.",
    ].filter((line): line is string => Boolean(line)).join("\n"),
    components: settings.components as unknown as Row[],
  };
}

export async function handleProjectCreateButton(
  interaction: ButtonInteraction,
  overrides: Partial<ProjectCreateDeps> = {},
): Promise<boolean> {
  const parsed = parseProjectCreateId(interaction.customId);
  if (!parsed) return false;
  if (parsed.action !== "cancel" && !await requireProjectCreatePermission(interaction)) return true;
  const deps = resolveDeps(overrides);
  const session = sessionFor(deps, parsed.sessionId, interaction);
  if (!session) {
    await rejectStale(interaction);
    return true;
  }

  if (parsed.action === "search") {
    await interaction.showModal(searchModal(session));
    return true;
  }
  if (parsed.action === "manual") {
    await interaction.showModal(manualModal(session));
    return true;
  }
  if (parsed.action === "cancel") {
    deps.sessions.delete(session.id);
    await interaction.update({ content: "프로젝트 만들기를 취소했어요.", components: [] });
    return true;
  }
  if (parsed.action === "back") {
    session.selected = [];
    await interaction.update(pickerOrFallback(session));
    return true;
  }
  if (parsed.action !== "confirm") return false;

  if (session.creating) {
    await interaction.reply({ content: "⏳ 이미 만들고 있어요. 잠시만 기다려 주세요.", ephemeral: true });
    return true;
  }
  if (!interaction.guild) {
    await interaction.reply({ content: "서버 안에서만 쓸 수 있어요.", ephemeral: true });
    return true;
  }

  let input: ProjectSetupInput;
  try {
    input = projectSetupInputFromRepositories(session.name, session.selected);
  } catch (error) {
    await interaction.update(confirmPanel(session, (error as Error).message));
    return true;
  }

  session.creating = true;
  await interaction.update({
    content: `⏳ **${session.name}** 프로젝트를 만들고 있어요. 채널과 GitHub 연동을 준비하느라 조금 걸려요.`,
    components: [],
  });
  try {
    const result = await deps.createProject(interaction.guild, input);
    deps.sessions.delete(session.id);
    await interaction.editReply(createdPanel(result));
  } catch (error) {
    session.creating = false;
    console.error("프로젝트 자동 생성 실패", error);
    const message = error instanceof Error ? error.message : "프로젝트를 만드는 중 오류가 났어요.";
    await interaction.editReply({
      content: `❌ 프로젝트를 만들지 못했어요.\n${message}`,
      components: [row(
        button(buildProjectCreateId("back", session.id), "저장소 다시 고르기", ButtonStyle.Secondary, "↩️"),
        cancelButton(session),
      )],
    });
  }
  return true;
}
