import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { writeJsonAtomic } from "../storage/atomic-file.js";
import { assertJsonStateWritable, readWorkStoreProjects, stateSourceConfig } from "../storage/workstore-state.js";
import type { RepositoryRef } from "./github.js";

export type ProjectRepositoryRole = "frontend" | "backend" | "other";

/** A repository picked for a project, with the role the user marked (X-9). */
export type ProjectRepository = RepositoryRef & { role: ProjectRepositoryRole };

export type StoredProject = {
  id: string;
  name: string;
  guildId: string;
  categoryId: string;
  organization: string;
  /**
   * Legacy two-slot shape. Always populated so older code paths keep working.
   * A single-repository project stores the same repository in both slots.
   */
  frontend: RepositoryRef;
  backend: RepositoryRef;
  /** Optional since X-9. Older records do not have it; use projectRepositories(). */
  repositories?: ProjectRepository[];
  frontendHookId?: number;
  backendHookId?: number;
  frontendAutomationHookId?: number;
  backendAutomationHookId?: number;
  frontendLogChannelId?: string;
  backendLogChannelId?: string;
  calendarId?: string;
  calendarUrl?: string;
  calendarChannelId?: string;
  calendarPanelMessageId?: string;
  hubPanelMessageId?: string;
  hubGuideMessageId?: string;
  scrumChannelId?: string;
  scrumPanelMessageId?: string;
  figmaUrl?: string;
  figmaFileKey?: string;
  figmaChannelId?: string;
  figmaGuideMessageId?: string;
  figmaWebhookId?: string;
  figmaLastVersionId?: string;
  figmaKnownCommentIds?: string[];
  notionUrl?: string;
  notionPageId?: string;
  notionChannelId?: string;
  notionGuideMessageId?: string;
  notionLastEditedTime?: string;
};

const DATA_FILE = resolve(process.cwd(), "data", "projects.json");

async function readLocalProjects(): Promise<StoredProject[]> {
  try {
    const content = await readFile(DATA_FILE, "utf8");
    return JSON.parse(content) as StoredProject[];
  } catch {
    return [];
  }
}

// Default (ISEOL_STATE_SOURCE unset/json): the JSON file, unchanged. workstore: see storage/workstore-state.ts (P1-K2).
async function readProjects(): Promise<StoredProject[]> {
  const local = await readLocalProjects();
  const source = stateSourceConfig();
  return source.source === "workstore" ? readWorkStoreProjects(source, local) : local;
}

async function writeProjects(projects: StoredProject[]): Promise<void> {
  assertJsonStateWritable("projects.json");
  await writeJsonAtomic(DATA_FILE, projects);
}

export function normalizeRepositoryPair(frontend: RepositoryRef, backend: RepositoryRef): string {
  return [frontend, backend]
    .map((repository) => `${repository.owner}/${repository.repo}`.toLowerCase())
    .sort()
    .join("|");
}

export function sameRepository(a: RepositoryRef, b: RepositoryRef): boolean {
  return a.owner.toLowerCase() === b.owner.toLowerCase() && a.repo.toLowerCase() === b.repo.toLowerCase();
}

/** Repositories of a project, reading the X-9 list or deriving it from the legacy slots. */
export function projectRepositories(project: Pick<StoredProject, "frontend" | "backend" | "repositories">): ProjectRepository[] {
  if (project.repositories && project.repositories.length > 0) return project.repositories;
  const list: ProjectRepository[] = [{ ...project.frontend, role: "frontend" }];
  if (!sameRepository(project.frontend, project.backend)) list.push({ ...project.backend, role: "backend" });
  return list;
}

export type ProjectRepositorySide = "frontend" | "backend";

/**
 * Legacy slots to poll, notify or install into, each repository once.
 * A single-repository project (same repo in both slots) yields only "frontend",
 * so its events are fetched once and posted once (to the frontend log).
 */
export function projectRepositorySides(project: Pick<StoredProject, "frontend" | "backend">): ProjectRepositorySide[] {
  return sameRepository(project.frontend, project.backend) ? ["frontend"] : ["frontend", "backend"];
}

/** Button/line label for a project repository: its role, or the repo name for "other". */
export function repositoryRoleLabel(repository: ProjectRepository): string {
  if (repository.role === "frontend") return "Frontend";
  if (repository.role === "backend") return "Backend";
  return repository.repo.slice(0, 80);
}

/**
 * Maps 1..n picked repositories onto the legacy frontend/backend slots.
 * Marked roles win; otherwise the order decides; a single repository fills both slots.
 */
export function assignRepositorySlots(repositories: ProjectRepository[]): { frontend: RepositoryRef; backend: RepositoryRef } {
  const first = repositories[0];
  if (!first) throw new Error("저장소를 하나 이상 골라 주세요.");
  const strip = ({ owner, repo, url }: ProjectRepository): RepositoryRef => ({ owner, repo, url });
  const frontend = repositories.find((item) => item.role === "frontend")
    ?? repositories.find((item) => item.role !== "backend")
    ?? first;
  const backend = repositories.find((item) => item.role === "backend" && item !== frontend)
    ?? repositories.find((item) => item !== frontend)
    ?? frontend;
  return { frontend: strip(frontend), backend: strip(backend) };
}

export async function listProjects(): Promise<StoredProject[]> {
  return readProjects();
}

export async function saveProject(project: Omit<StoredProject, "id">): Promise<StoredProject> {
  const projects = await readProjects();
  const stored: StoredProject = { ...project, id: randomBytes(6).toString("hex") };
  projects.push(stored);
  await writeProjects(projects);
  return stored;
}

export async function updateProject(id: string, updates: Partial<Omit<StoredProject, "id">>): Promise<StoredProject | null> {
  const projects = await readProjects();
  const index = projects.findIndex((project) => project.id === id);
  if (index < 0) return null;

  const current = projects[index];
  if (!current) return null;

  const updated: StoredProject = { ...current, ...updates, id };
  projects[index] = updated;
  await writeProjects(projects);
  return updated;
}

export async function findProject(id: string): Promise<StoredProject | null> {
  const projects = await readProjects();
  return projects.find((project) => project.id === id) ?? null;
}

export async function findProjectByName(guildId: string, name: string): Promise<StoredProject | null> {
  const normalized = name.trim().toLowerCase();
  const projects = await readProjects();
  return projects.find((project) => project.guildId === guildId && project.name.trim().toLowerCase() === normalized) ?? null;
}

export async function findProjectByRepositories(
  guildId: string,
  frontend: RepositoryRef,
  backend: RepositoryRef,
): Promise<StoredProject | null> {
  const target = normalizeRepositoryPair(frontend, backend);
  const projects = await readProjects();
  return projects.find((project) =>
    project.guildId === guildId
    && normalizeRepositoryPair(project.frontend, project.backend) === target,
  ) ?? null;
}

export async function findProjectByFigmaWebhook(webhookId: string, fileKey: string): Promise<StoredProject | null> {
  const projects = await readProjects();
  const exact = projects.find((project) => project.figmaWebhookId === webhookId);
  if (exact) return exact;

  return projects.find((project) => project.figmaFileKey === fileKey && !!project.figmaChannelId) ?? null;
}

export async function deleteProject(id: string): Promise<boolean> {
  const projects = await readProjects();
  const next = projects.filter((project) => project.id !== id);
  if (next.length === projects.length) return false;
  await writeProjects(next);
  return true;
}
