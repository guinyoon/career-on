import { DatabaseSync } from "node:sqlite";
import type { StoredProject } from "../services/projects.js";
import type { StoredProjectTask } from "../services/project-task.js";

/**
 * P1-K2: where the bot reads its project and task state from.
 *
 * - `ISEOL_STATE_SOURCE` unset or `json` (default): the bot reads and writes `data/*.json` exactly as before.
 * - `ISEOL_STATE_SOURCE=workstore`: after `scripts/migrate-discord-state.mjs --apply` has moved the iseol state into the
 *   Enterprise database, projects and tasks are read from it (read-only connection to `ISEOL_WORKSTORE_DB`, rows of
 *   `ISEOL_WORKSTORE_WORKSPACE`). Discord display fields (guild, category, channel and message IDs) still come from the
 *   JSON files, as docs/program/erd/iseol.md §2 places them in apps/discord. Writes to the migrated files are refused in
 *   this mode until the bot writes through the backend API (a later step); the JSON files are never changed by it.
 */
export type StateSourceConfig =
  | { source: "json" }
  | { source: "workstore"; database: string; workspace: string };

type Env = Record<string, string | undefined>;

export function stateSourceConfig(env: Env = process.env): StateSourceConfig {
  const source = env.ISEOL_STATE_SOURCE?.trim() ?? "";
  if (source === "" || source === "json") return { source: "json" };
  if (source !== "workstore") throw new Error("ISEOL_STATE_SOURCE는 json 또는 workstore여야 합니다.");
  const database = env.ISEOL_WORKSTORE_DB?.trim() ?? "";
  const workspace = env.ISEOL_WORKSTORE_WORKSPACE?.trim() ?? "";
  if (!database || !workspace) {
    throw new Error("ISEOL_STATE_SOURCE=workstore에는 ISEOL_WORKSTORE_DB와 ISEOL_WORKSTORE_WORKSPACE가 필요합니다.");
  }
  return { source: "workstore", database, workspace };
}

export class WorkStoreReadOnlyError extends Error {
  constructor(file: string) {
    super(`ISEOL_STATE_SOURCE=workstore에서는 ${file}에 쓰지 않습니다. 백엔드 쓰기 전환 전까지 이 모드는 읽기 전용입니다.`);
    this.name = "WorkStoreReadOnlyError";
  }
}

/** Throws in workstore mode so a migrated JSON file cannot silently diverge from the database. */
export function assertJsonStateWritable(file: string, env: Env = process.env): void {
  if (stateSourceConfig(env).source === "workstore") throw new WorkStoreReadOnlyError(file);
}

const PROJECT_DISCORD_FIELDS = [
  "guildId", "categoryId", "frontendLogChannelId", "backendLogChannelId", "calendarChannelId", "calendarPanelMessageId",
  "hubPanelMessageId", "hubGuideMessageId", "scrumChannelId", "scrumPanelMessageId", "figmaChannelId", "figmaGuideMessageId",
  "notionChannelId", "notionGuideMessageId",
] as const;
const TASK_DISCORD_FIELDS = ["guildId", "discordChannelId", "discordMessageId"] as const;

type Row = Record<string, unknown>;
type IseolProjectData = {
  title: string;
  organization: string;
  origin?: string;
  repositories: Array<{ side: "frontend" | "backend"; owner: string; repo: string; url: string }>;
  repositoryRoles?: StoredProject["repositories"];
};
type IseolTaskData = {
  title: string;
  description: string;
  origin?: string;
  iseol: {
    creatorRef: string;
    githubUsername?: string;
    repositorySide: StoredProjectTask["repositorySide"];
    start: string;
    end: string;
    createdAt: string;
    updatedAt: string;
  };
};

function withDatabase<T>(config: Extract<StateSourceConfig, { source: "workstore" }>, fn: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(config.database, { readOnly: true });
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function copyFields<T extends object>(target: T, source: object | undefined, fields: readonly string[]): void {
  if (!source) return;
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(source, field)) (target as Row)[field] = (source as Row)[field];
  }
}

const discordId = (ref: string) => ref.replace(/^discord:/, "");

/**
 * Migrated iseol projects of the workspace, with their Discord display fields from the JSON file.
 * A project without a Discord binding in `local` has no guild to show it in and is left out.
 */
export function readWorkStoreProjects(
  config: Extract<StateSourceConfig, { source: "workstore" }>,
  local: StoredProject[],
): StoredProject[] {
  const bindings = new Map(local.map((project) => [project.id, project]));
  return withDatabase(config, (db) => {
    const rows = db.prepare("SELECT id, data FROM project WHERE workspace = ? ORDER BY id").all(config.workspace) as Row[];
    const hooks = db.prepare("SELECT project_id, side, purpose, hook_id FROM integration_hook WHERE workspace = ?").all(config.workspace) as Row[];
    const sources = db.prepare("SELECT source_id, external_ref, url FROM integration_source WHERE workspace = ?").all(config.workspace) as Row[];
    const cursors = db.prepare("SELECT source_id, cursor_kind, cursor FROM source_cursor WHERE workspace = ?").all(config.workspace) as Row[];
    const sourceById = new Map(sources.map((source) => [String(source.source_id), source]));
    const cursor = (sourceId: string, kind: string): unknown => {
      const found = cursors.find((row) => row.source_id === sourceId && row.cursor_kind === kind);
      return found ? JSON.parse(String(found.cursor)) : undefined;
    };
    const projects: StoredProject[] = [];
    for (const row of rows) {
      const id = String(row.id);
      const data = JSON.parse(String(row.data)) as IseolProjectData;
      const binding = bindings.get(id);
      if (data.origin !== "iseol" || !binding) continue;
      const slot = (side: "frontend" | "backend") => {
        const found = data.repositories.find((repository) => repository.side === side);
        if (!found) throw new Error(`migrated project ${id} has no ${side} repository`);
        return { owner: found.owner, repo: found.repo, url: found.url };
      };
      const project = { id, name: data.title, organization: data.organization, frontend: slot("frontend"), backend: slot("backend") } as StoredProject;
      if (data.repositoryRoles) project.repositories = data.repositoryRoles;
      for (const hook of hooks.filter((h) => h.project_id === id)) {
        const field = `${String(hook.side)}${hook.purpose === "automation" ? "AutomationHookId" : "HookId"}`;
        (project as Row)[field] = Number(hook.hook_id);
      }
      const calendar = sourceById.get(`google-calendar:${id}`);
      if (calendar?.external_ref != null) project.calendarId = String(calendar.external_ref);
      if (calendar?.url != null) project.calendarUrl = String(calendar.url);
      const figma = sourceById.get(`figma:${id}`);
      if (figma?.url != null) project.figmaUrl = String(figma.url);
      if (figma?.external_ref != null) project.figmaFileKey = String(figma.external_ref);
      const figmaWebhookId = cursor(`figma:${id}`, "webhook-id");
      if (figmaWebhookId !== undefined) project.figmaWebhookId = figmaWebhookId as string;
      const figmaLastVersionId = cursor(`figma:${id}`, "last-version-id");
      if (figmaLastVersionId !== undefined) project.figmaLastVersionId = figmaLastVersionId as string;
      const figmaKnownCommentIds = cursor(`figma:${id}`, "known-comment-ids");
      if (figmaKnownCommentIds !== undefined) project.figmaKnownCommentIds = figmaKnownCommentIds as string[];
      const notion = sourceById.get(`notion:${id}`);
      if (notion?.url != null) project.notionUrl = String(notion.url);
      if (notion?.external_ref != null) project.notionPageId = String(notion.external_ref);
      const notionLastEditedTime = cursor(`notion:${id}`, "last-edited-time");
      if (notionLastEditedTime !== undefined) project.notionLastEditedTime = notionLastEditedTime as string;
      copyFields(project, binding, PROJECT_DISCORD_FIELDS);
      projects.push(project);
    }
    return projects;
  });
}

/** Migrated iseol tasks of the workspace, with their Discord fields from the JSON file (tasks without them are left out). */
export function readWorkStoreProjectTasks(
  config: Extract<StateSourceConfig, { source: "workstore" }>,
  local: StoredProjectTask[],
): StoredProjectTask[] {
  const bindings = new Map(local.map((task) => [task.id, task]));
  return withDatabase(config, (db) => {
    const rows = db.prepare("SELECT id, project_id, data, status FROM task WHERE workspace = ? ORDER BY id").all(config.workspace) as Row[];
    const links = db.prepare("SELECT task_id, provider, ref, url FROM external_link WHERE workspace = ?").all(config.workspace) as Row[];
    const tasks: StoredProjectTask[] = [];
    for (const row of rows) {
      const id = String(row.id);
      const data = JSON.parse(String(row.data)) as IseolTaskData;
      const binding = bindings.get(id);
      if (data.origin !== "iseol" || !binding) continue;
      const issue = links.find((link) => link.task_id === id && link.provider === "github-issue");
      if (!issue) throw new Error(`migrated task ${id} has no GitHub issue link`);
      const ref = String(issue.ref);
      const cut = ref.lastIndexOf("#");
      const task: StoredProjectTask = {
        id,
        projectId: String(row.project_id),
        guildId: binding.guildId,
        creatorDiscordId: discordId(data.iseol.creatorRef),
        repositorySide: data.iseol.repositorySide,
        repository: ref.slice(0, cut),
        issueNumber: Number(ref.slice(cut + 1)),
        issueUrl: String(issue.url),
        title: data.title,
        body: data.description,
        start: data.iseol.start,
        end: data.iseol.end,
        status: row.status === "completed" ? "completed" : "open",
        createdAt: data.iseol.createdAt,
        updatedAt: data.iseol.updatedAt,
      };
      if (data.iseol.githubUsername !== undefined) task.githubUsername = data.iseol.githubUsername;
      const calendar = links.find((link) => link.task_id === id && link.provider === "google-calendar-event");
      if (calendar) task.calendarEventId = String(calendar.ref);
      copyFields(task, binding, TASK_DISCORD_FIELDS);
      tasks.push(task);
    }
    return tasks;
  });
}
