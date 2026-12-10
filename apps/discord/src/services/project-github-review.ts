import { Octokit } from "@octokit/rest";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

const MAX_SNAPSHOT_CALLS = 15;
const MAX_CALLS_PER_HOUR = 55;
const CACHE_TTL_MS = 20 * 60_000;
const REPO_SCHEMA = z.object({ owner: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37})$/u), repo: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/u) }).strict();

export interface ProjectGitHubRepository { owner: string; repo: string; private: boolean; defaultBranch: string; htmlUrl: string; }
export interface ProjectGitHubIssue { number: number; title: string; state: string; body: string; htmlUrl: string; updatedAt: string; labels: string[]; }
export interface ProjectGitHubPullRequest { number: number; title: string; state: string; body: string; htmlUrl: string; updatedAt: string; headSha: string; baseBranch: string; }
export interface ProjectGitHubCheck { pullNumber: number; headSha: string; total: number; failed: number; pending: number; }
export interface ProjectGitHubSecurityAlert { source: "dependabot" | "code-scanning"; number: number; severity: string; state: string; summary: string; htmlUrl?: string; }
export interface ProjectGitHubSnapshot {
  repository: ProjectGitHubRepository;
  issues: ProjectGitHubIssue[];
  pullRequests: ProjectGitHubPullRequest[];
  checks: ProjectGitHubCheck[];
  securityAlerts: ProjectGitHubSecurityAlert[];
  unavailable: Array<{ source: "checks" | "dependabot" | "code-scanning"; code: string }>;
  fetchedAt: number;
}

export interface ProjectGitHubReadPort {
  getRepository(owner: string, repo: string, signal?: AbortSignal): Promise<ProjectGitHubRepository>;
  listIssues(owner: string, repo: string, limit: number, signal?: AbortSignal): Promise<ProjectGitHubIssue[]>;
  listPullRequests(owner: string, repo: string, limit: number, signal?: AbortSignal): Promise<ProjectGitHubPullRequest[]>;
  getChecks(owner: string, repo: string, pull: ProjectGitHubPullRequest, signal?: AbortSignal): Promise<ProjectGitHubCheck>;
  listDependabotAlerts(owner: string, repo: string, limit: number, signal?: AbortSignal): Promise<ProjectGitHubSecurityAlert[]>;
  listCodeScanningAlerts(owner: string, repo: string, limit: number, signal?: AbortSignal): Promise<ProjectGitHubSecurityAlert[]>;
}

export class SQLiteProjectGitHubSnapshotStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    const absolutePath = resolve(path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    this.db = new DatabaseSync(absolutePath);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS project_github_snapshots (repo TEXT PRIMARY KEY, payload TEXT NOT NULL, cached_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS project_github_read_budget (hour_start INTEGER PRIMARY KEY, used INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS project_github_bindings (workflow_id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, owner_id TEXT NOT NULL, repo TEXT NOT NULL, bound_at INTEGER NOT NULL);
    `);
  }

  get(repo: string, now = Date.now()): ProjectGitHubSnapshot | null {
    const row = this.db.prepare("SELECT payload, cached_at FROM project_github_snapshots WHERE repo = ?").get(repo) as { payload: string; cached_at: number } | undefined;
    if (!row || now - row.cached_at > CACHE_TTL_MS || now < row.cached_at) return null;
    return JSON.parse(row.payload) as ProjectGitHubSnapshot;
  }

  put(repo: string, snapshot: ProjectGitHubSnapshot): void {
    this.db.prepare(`INSERT INTO project_github_snapshots (repo, payload, cached_at) VALUES (?, ?, ?)
      ON CONFLICT(repo) DO UPDATE SET payload = excluded.payload, cached_at = excluded.cached_at`)
      .run(repo, JSON.stringify(snapshot), snapshot.fetchedAt);
  }

  bindProject(input: { workflowId: string; guildId: string; ownerId: string; repo: string; now?: number }): void {
    const parsed = z.object({ workflowId: z.string().trim().min(1).max(64), guildId: z.string().trim().min(1).max(120),
      ownerId: z.string().trim().min(1).max(120), repo: z.string().trim().min(3).max(140), now: z.number().int().nonnegative().default(Date.now()) }).strict().parse(input);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT guild_id, owner_id, repo FROM project_github_bindings WHERE workflow_id = ?")
        .get(parsed.workflowId) as { guild_id: string; owner_id: string; repo: string } | undefined;
      if (row && (row.guild_id !== parsed.guildId || row.owner_id !== parsed.ownerId || row.repo !== parsed.repo)) {
        throw new Error("github_project_binding_conflict");
      }
      if (!row) this.db.prepare("INSERT INTO project_github_bindings (workflow_id, guild_id, owner_id, repo, bound_at) VALUES (?, ?, ?, ?, ?)")
        .run(parsed.workflowId, parsed.guildId, parsed.ownerId, parsed.repo, parsed.now);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  getBoundRepository(input: { workflowId: string; guildId: string; ownerId: string }): string | null {
    const row = this.db.prepare("SELECT guild_id, owner_id, repo FROM project_github_bindings WHERE workflow_id = ?")
      .get(input.workflowId) as { guild_id: string; owner_id: string; repo: string } | undefined;
    return row && row.guild_id === input.guildId && row.owner_id === input.ownerId ? row.repo : null;
  }

  reserveReadBudget(now = Date.now(), units = MAX_SNAPSHOT_CALLS): boolean {
    if (!Number.isInteger(units) || units < 1 || units > MAX_SNAPSHOT_CALLS) throw new Error("invalid_github_read_budget_units");
    const hourStart = Math.floor(now / 3_600_000) * 3_600_000;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT used FROM project_github_read_budget WHERE hour_start = ?").get(hourStart) as { used: number } | undefined;
      const used = row?.used ?? 0;
      if (used + units > MAX_CALLS_PER_HOUR) { this.db.exec("ROLLBACK"); return false; }
      this.db.prepare(`INSERT INTO project_github_read_budget (hour_start, used) VALUES (?, ?)
        ON CONFLICT(hour_start) DO UPDATE SET used = excluded.used`).run(hourStart, used + units);
      this.db.exec("COMMIT");
      return true;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  close(): void { this.db.close(); }
}

/** Read-only project context with durable cache and a conservative public API budget. */
export class ProjectGitHubSnapshotService {
  private readonly allowlist: Set<string>;
  private readonly inFlight = new Map<string, Promise<ProjectGitHubSnapshot>>();

  constructor(
    private readonly port: ProjectGitHubReadPort,
    repositories: readonly string[],
    private readonly store: SQLiteProjectGitHubSnapshotStore,
    private readonly now: () => number = Date.now,
  ) {
    this.allowlist = new Set(repositories.map((repository) => normalizeRepository(repository).key));
    if (!this.allowlist.size) throw new Error("project_github_allowlist_empty");
  }

  getSnapshot(repository: string, signal?: AbortSignal): Promise<ProjectGitHubSnapshot> {
    signal?.throwIfAborted();
    const ref = normalizeRepository(repository);
    if (!this.allowlist.has(ref.key)) throw new Error("github_repository_not_allowlisted");
    const cached = this.store.get(ref.key, this.now());
    if (cached) return Promise.resolve(cached);
    const pending = signal ? undefined : this.inFlight.get(ref.key);
    if (pending) return pending;
    if (!this.store.reserveReadBudget(this.now())) throw new Error("github_public_read_budget_exhausted");
    const request = this.fetchSnapshot(ref.owner, ref.repo, signal);
    if (signal) return request;
    const shared = request.finally(() => this.inFlight.delete(ref.key));
    this.inFlight.set(ref.key, shared);
    return shared;
  }

  bindProject(input: { workflowId: string; guildId: string; ownerId: string; repository: string }): string {
    const ref = normalizeRepository(input.repository);
    if (!this.allowlist.has(ref.key)) throw new Error("github_repository_not_allowlisted");
    this.store.bindProject({ workflowId: input.workflowId, guildId: input.guildId, ownerId: input.ownerId, repo: ref.key, now: this.now() });
    return ref.key;
  }

  getBoundRepository(input: { workflowId: string; guildId: string; ownerId: string }): string | null {
    const repository = this.store.getBoundRepository(input);
    if (!repository) return null;
    const normalized = normalizeRepository(repository);
    if (!this.allowlist.has(normalized.key)) throw new Error("github_repository_not_allowlisted");
    return normalized.key;
  }

  reserveReadUnit(repository: string): void {
    const ref = normalizeRepository(repository);
    if (!this.allowlist.has(ref.key)) throw new Error("github_repository_not_allowlisted");
    if (!this.store.reserveReadBudget(this.now(), 1)) throw new Error("github_public_read_budget_exhausted");
  }

  private async fetchSnapshot(owner: string, repo: string, signal?: AbortSignal): Promise<ProjectGitHubSnapshot> {
    const repoData = await this.port.getRepository(owner, repo, signal);
    signal?.throwIfAborted();
    const [issues, pullRequests, dependabotResult, codeScanningResult] = await Promise.all([
      this.port.listIssues(owner, repo, 20, signal),
      this.port.listPullRequests(owner, repo, 10, signal),
      settled(this.port.listDependabotAlerts(owner, repo, 50, signal)),
      settled(this.port.listCodeScanningAlerts(owner, repo, 50, signal)),
    ]);
    signal?.throwIfAborted();
    const checkResults = await Promise.all(pullRequests.slice(0, 10).map((pull) => settled(this.port.getChecks(owner, repo, pull, signal))));
    signal?.throwIfAborted();
    const unavailable: ProjectGitHubSnapshot["unavailable"] = [];
    if (!dependabotResult.ok) unavailable.push({ source: "dependabot", code: safeGitHubError(dependabotResult.error) });
    if (!codeScanningResult.ok) unavailable.push({ source: "code-scanning", code: safeGitHubError(codeScanningResult.error) });
    if (checkResults.some((result) => !result.ok)) unavailable.push({ source: "checks", code: safeGitHubError(checkResults.find((result) => !result.ok)!.error) });
    const snapshot: ProjectGitHubSnapshot = {
      repository: repoData,
      issues: issues.slice(0, 20).map(boundIssue),
      pullRequests: pullRequests.slice(0, 10).map(boundPullRequest),
      checks: checkResults.flatMap((result) => result.ok ? [result.value] : []),
      securityAlerts: [
        ...(dependabotResult.ok ? dependabotResult.value : []),
        ...(codeScanningResult.ok ? codeScanningResult.value : []),
      ].slice(0, 100).map(boundAlert),
      unavailable,
      fetchedAt: this.now(),
    };
    this.store.put(`${owner}/${repo}`.toLowerCase(), snapshot);
    return snapshot;
  }
}

/** Octokit adapter using only read endpoints. Supply a separately scoped read-only token or no token. */
export class OctokitProjectGitHubReadPort implements ProjectGitHubReadPort {
  private readonly octokit: Octokit;
  constructor(readOnlyToken?: string) { this.octokit = new Octokit(readOnlyToken ? { auth: readOnlyToken } : {}); }

  async getRepository(owner: string, repo: string, signal?: AbortSignal): Promise<ProjectGitHubRepository> {
    const { data } = await this.octokit.rest.repos.get({ owner, repo, request: { signal } });
    return { owner, repo, private: data.private, defaultBranch: data.default_branch, htmlUrl: data.html_url };
  }

  async listIssues(owner: string, repo: string, limit: number, signal?: AbortSignal): Promise<ProjectGitHubIssue[]> {
    const { data } = await this.octokit.rest.issues.listForRepo({ owner, repo, state: "open", per_page: Math.min(20, limit), sort: "updated", direction: "desc", request: { signal } });
    return data.filter((item) => !("pull_request" in item)).map((item) => ({
      number: item.number, title: item.title, state: item.state, body: item.body ?? "", htmlUrl: item.html_url,
      updatedAt: item.updated_at, labels: item.labels.flatMap((label) => typeof label === "string" ? [label] : typeof label.name === "string" ? [label.name] : []),
    }));
  }

  async listPullRequests(owner: string, repo: string, limit: number, signal?: AbortSignal): Promise<ProjectGitHubPullRequest[]> {
    const { data } = await this.octokit.rest.pulls.list({ owner, repo, state: "open", per_page: Math.min(10, limit), sort: "updated", direction: "desc", request: { signal } });
    return data.map((item) => ({ number: item.number, title: item.title, state: item.state, body: item.body ?? "", htmlUrl: item.html_url,
      updatedAt: item.updated_at, headSha: item.head.sha, baseBranch: item.base.ref }));
  }

  async getChecks(owner: string, repo: string, pull: ProjectGitHubPullRequest, signal?: AbortSignal): Promise<ProjectGitHubCheck> {
    const { data } = await this.octokit.rest.checks.listForRef({ owner, repo, ref: pull.headSha, per_page: 100, request: { signal } });
    const failed = data.check_runs.filter((run) => run.conclusion === "failure" || run.conclusion === "timed_out" || run.conclusion === "action_required").length;
    const pending = data.check_runs.filter((run) => run.status !== "completed").length;
    return { pullNumber: pull.number, headSha: pull.headSha, total: data.total_count, failed, pending };
  }

  async listDependabotAlerts(owner: string, repo: string, limit: number, signal?: AbortSignal): Promise<ProjectGitHubSecurityAlert[]> {
    const { data } = await this.octokit.rest.dependabot.listAlertsForRepo({ owner, repo, state: "open", per_page: Math.min(50, limit), request: { signal } });
    return data.map((alert) => ({ source: "dependabot", number: alert.number, severity: alert.security_advisory?.severity ?? "unknown",
      state: alert.state, summary: alert.security_advisory?.summary ?? alert.dependency?.package?.name ?? "Dependabot alert" }));
  }

  async listCodeScanningAlerts(owner: string, repo: string, limit: number, signal?: AbortSignal): Promise<ProjectGitHubSecurityAlert[]> {
    const { data } = await this.octokit.rest.codeScanning.listAlertsForRepo({ owner, repo, state: "open", per_page: Math.min(50, limit), request: { signal } });
    return data.map((alert) => ({ source: "code-scanning", number: alert.number, severity: alert.rule.security_severity_level ?? alert.rule.severity ?? "unknown",
      state: alert.state ?? "unknown", summary: alert.rule.description ?? alert.rule.name ?? "Code scanning alert", htmlUrl: alert.html_url }));
  }
}

function normalizeRepository(value: string): { owner: string; repo: string; key: string } {
  const cleaned = value.trim().replace(/^https:\/\/github\.com\//u, "").replace(/\.git$/u, "").replace(/\/$/u, "");
  const parts = cleaned.split("/");
  if (parts.length !== 2) throw new Error("invalid_github_repository");
  const parsed = REPO_SCHEMA.parse({ owner: parts[0], repo: parts[1] });
  return { ...parsed, key: `${parsed.owner}/${parsed.repo}`.toLowerCase() };
}

function boundIssue(item: ProjectGitHubIssue): ProjectGitHubIssue {
  return { ...item, title: item.title.slice(0, 300), body: item.body.slice(0, 2_000), labels: item.labels.slice(0, 20).map((label) => label.slice(0, 100)) };
}
function boundPullRequest(item: ProjectGitHubPullRequest): ProjectGitHubPullRequest {
  return { ...item, title: item.title.slice(0, 300), body: item.body.slice(0, 2_000) };
}
function boundAlert(item: ProjectGitHubSecurityAlert): ProjectGitHubSecurityAlert {
  return { ...item, severity: item.severity.slice(0, 40), state: item.state.slice(0, 40), summary: item.summary.slice(0, 500) };
}
function safeGitHubError(error: unknown): string {
  const status = error && typeof error === "object" && "status" in error ? Number((error as { status?: unknown }).status) : 0;
  if (status === 403 || status === 404) return "unavailable_or_not_authorized";
  if (status === 429) return "rate_limited";
  return "request_failed";
}
async function settled<T>(promise: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  try { return { ok: true, value: await promise }; } catch (error) { return { ok: false, error }; }
}
