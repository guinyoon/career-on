import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Octokit } from "@octokit/rest";
import { z } from "zod";
import type { ProjectGitHubSnapshotService } from "./project-github-review.js";

export type ProjectGitHubIssueDraft = {
  id: string;
  workflowId: string;
  workflowVersion: number;
  guildId: string;
  ownerId: string;
  repository: string;
  action: "create_issue" | "create_pr";
  headBranch?: string;
  baseBranch?: string;
  title: string;
  body: string;
  digest: string;
  state: "pending" | "executing" | "created" | "uncertain" | "cancelled";
  issueNumber?: number;
  issueUrl?: string;
  createdAt: number;
  updatedAt: number;
};

export interface ProjectGitHubIssueWritePort {
  findByMarker(owner: string, repo: string, marker: string): Promise<{ number: number; htmlUrl: string } | null>;
  createIssue(owner: string, repo: string, title: string, body: string): Promise<{ number: number; htmlUrl: string }>;
  findPullRequestByMarker(owner: string, repo: string, marker: string): Promise<{ number: number; htmlUrl: string } | null>;
  createPullRequest(owner: string, repo: string, title: string, body: string, head: string, base: string): Promise<{ number: number; htmlUrl: string }>;
}

const repoSchema = z.object({ owner: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37})$/u), repo: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/u) }).strict();

export class SQLiteProjectGitHubIssueDraftStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    const absolutePath = resolve(path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    this.db = new DatabaseSync(absolutePath);
    this.db.exec(`PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS project_github_issue_drafts (draft_id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);`);
  }

  create(input: Omit<ProjectGitHubIssueDraft, "digest" | "state" | "createdAt" | "updatedAt" | "issueNumber" | "issueUrl">, now = Date.now()): ProjectGitHubIssueDraft {
    const parsed = z.object({ id: z.string().uuid(), workflowId: z.string().trim().min(1).max(64), workflowVersion: z.number().int().positive(),
      guildId: z.string().trim().min(1).max(120), ownerId: z.string().trim().min(1).max(120), repository: z.string().trim().min(3).max(140),
      action: z.enum(["create_issue", "create_pr"]), headBranch: z.string().trim().min(1).max(255).optional(), baseBranch: z.string().trim().min(1).max(255).optional(),
      title: z.string().trim().min(3).max(300), body: z.string().trim().min(1).max(8_000) }).strict().superRefine((value, context) => {
        if (value.action === "create_pr" && (!value.headBranch || !value.baseBranch)) context.addIssue({ code: "custom", message: "pull_request_branches_required" });
        if (value.action === "create_issue" && (value.headBranch || value.baseBranch)) context.addIssue({ code: "custom", message: "issue_does_not_accept_branches" });
      }).parse(input);
    const digest = digestPayload(parsed);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rows = this.db.prepare("SELECT payload FROM project_github_issue_drafts WHERE json_extract(payload, '$.workflowId') = ? AND json_extract(payload, '$.digest') = ? ORDER BY updated_at DESC LIMIT 20")
        .all(parsed.workflowId, digest) as Array<{ payload: string }>;
      const prior = rows.map((row) => JSON.parse(row.payload) as ProjectGitHubIssueDraft).find((item) => item.state !== "cancelled");
      if (prior) { this.db.exec("COMMIT"); return structuredClone(prior); }
      const draft: ProjectGitHubIssueDraft = { ...parsed, digest, state: "pending", createdAt: now, updatedAt: now };
      this.db.prepare("INSERT INTO project_github_issue_drafts (draft_id, payload, updated_at) VALUES (?, ?, ?)").run(draft.id, JSON.stringify(draft), now);
      this.db.exec("COMMIT");
      return structuredClone(draft);
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  get(id: string): ProjectGitHubIssueDraft | null {
    const row = this.db.prepare("SELECT payload FROM project_github_issue_drafts WHERE draft_id = ?").get(id) as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) as ProjectGitHubIssueDraft : null;
  }

  claimApproval(input: { id: string; actorId: string; guildId: string; workflowVersion: number; digestPrefix: string }, now = Date.now()): ProjectGitHubIssueDraft | null {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const draft = this.get(input.id);
      if (!draft || draft.ownerId !== input.actorId || draft.guildId !== input.guildId) throw new Error("github_draft_owner_mismatch");
      if (draft.workflowVersion !== input.workflowVersion || draft.digest.slice(0, 16) !== input.digestPrefix) throw new Error("github_draft_confirmation_stale");
      if (draft.state !== "pending") { this.db.exec("COMMIT"); return null; }
      const next = { ...draft, state: "executing" as const, updatedAt: now };
      this.save(next);
      this.db.exec("COMMIT");
      return structuredClone(next);
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  cancel(input: { id: string; actorId: string; guildId: string; workflowVersion: number; digestPrefix: string }, now = Date.now()): boolean {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const draft = this.get(input.id);
      if (!draft || draft.ownerId !== input.actorId || draft.guildId !== input.guildId) throw new Error("github_draft_owner_mismatch");
      if (draft.workflowVersion !== input.workflowVersion || draft.digest.slice(0, 16) !== input.digestPrefix) throw new Error("github_draft_confirmation_stale");
      if (draft.state !== "pending") { this.db.exec("COMMIT"); return false; }
      this.save({ ...draft, state: "cancelled", updatedAt: now });
      this.db.exec("COMMIT");
      return true;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  finish(id: string, result: { state: "created"; issueNumber: number; issueUrl: string } | { state: "uncertain" } | { state: "cancelled" }, now = Date.now()): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const draft = this.get(id);
      if (!draft || draft.state !== "executing") throw new Error("github_draft_not_executing");
      this.save({ ...draft, ...result, updatedAt: now });
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  close(): void { this.db.close(); }
  private save(draft: ProjectGitHubIssueDraft): void {
    this.db.prepare("UPDATE project_github_issue_drafts SET payload = ?, updated_at = ? WHERE draft_id = ?")
      .run(JSON.stringify(draft), draft.updatedAt, draft.id);
  }
}

/** Write gateway is dormant until a current owner-bound Discord approval claims a frozen draft. */
export class ProjectGitHubIssueDraftService {
  private readonly allowlist: Set<string>;
  constructor(
    private readonly drafts: SQLiteProjectGitHubIssueDraftStore,
    private readonly snapshots: ProjectGitHubSnapshotService,
    repositories: readonly string[],
    private readonly port: ProjectGitHubIssueWritePort,
  ) {
    this.allowlist = new Set(repositories.map(normalizeRepo));
  }

  createDraft(input: { workflowId: string; workflowVersion: number; guildId: string; ownerId: string; repository: string; title: string; body: string; now?: number }): ProjectGitHubIssueDraft {
    return this.createActionDraft({ ...input, action: "create_issue" });
  }

  createPullRequestDraft(input: { workflowId: string; workflowVersion: number; guildId: string; ownerId: string; repository: string; title: string; body: string; headBranch: string; baseBranch: string; now?: number }): ProjectGitHubIssueDraft {
    return this.createActionDraft({ ...input, action: "create_pr" });
  }

  private createActionDraft(input: { workflowId: string; workflowVersion: number; guildId: string; ownerId: string; repository: string; title: string; body: string; action: "create_issue" | "create_pr"; headBranch?: string; baseBranch?: string; now?: number }): ProjectGitHubIssueDraft {
    const repository = normalizeRepo(input.repository);
    if (!this.allowlist.has(repository)) throw new Error("github_repository_not_allowlisted");
    this.snapshots.bindProject({ workflowId: input.workflowId, guildId: input.guildId, ownerId: input.ownerId, repository });
    const [owner, repo] = repository.split("/");
    return this.drafts.create({ workflowId: input.workflowId, workflowVersion: input.workflowVersion, guildId: input.guildId,
      ownerId: input.ownerId, repository: `${owner}/${repo}`, title: input.title, body: input.body, id: randomUUID(), action: input.action,
      ...(input.headBranch ? { headBranch: input.headBranch } : {}), ...(input.baseBranch ? { baseBranch: input.baseBranch } : {}) }, input.now);
  }

  async approve(input: { id: string; actorId: string; guildId: string; currentWorkflowVersion: number; workflowVersion: number; digestPrefix: string; isWorkflowVersionCurrent?: () => boolean }, now = Date.now()): Promise<ProjectGitHubIssueDraft> {
    const existing = this.drafts.get(input.id);
    if (!existing || existing.ownerId !== input.actorId || existing.guildId !== input.guildId) throw new Error("github_draft_owner_mismatch");
    if (existing.workflowVersion !== input.currentWorkflowVersion) throw new Error("github_draft_workflow_stale");
    if (existing.state === "created" || existing.state === "cancelled" || existing.state === "uncertain" || existing.state === "executing") return existing;
    this.snapshots.reserveReadUnit(existing.repository);
    const claimed = this.drafts.claimApproval(input, now);
    if (!claimed) return this.drafts.get(input.id)!;
    const stillCurrent = () => input.isWorkflowVersionCurrent?.() ?? true;
    if (!stillCurrent()) {
      this.drafts.finish(claimed.id, { state: "cancelled" });
      throw new Error("github_draft_workflow_stale");
    }
    const [owner, repo] = claimed.repository.split("/");
    const marker = issueIdempotencyMarker(claimed);
    try {
      const prior = claimed.action === "create_issue"
        ? await this.port.findByMarker(owner!, repo!, marker)
        : await this.port.findPullRequestByMarker(owner!, repo!, marker);
      if (!stillCurrent()) {
        this.drafts.finish(claimed.id, { state: "cancelled" });
        throw new Error("github_draft_workflow_stale");
      }
      const result = prior ?? (claimed.action === "create_issue"
        ? await this.port.createIssue(owner!, repo!, claimed.title, `${claimed.body}\n\n${marker}`)
        : await this.port.createPullRequest(owner!, repo!, claimed.title, `${claimed.body}\n\n${marker}`, claimed.headBranch!, claimed.baseBranch!));
      this.drafts.finish(claimed.id, { state: "created", issueNumber: result.number, issueUrl: result.htmlUrl });
    } catch (error) {
      if (error instanceof Error && error.message === "github_draft_workflow_stale") throw error;
      // GitHub may have committed a request before a network timeout. Never retry an uncertain POST.
      this.drafts.finish(claimed.id, { state: "uncertain" });
    }
    return this.drafts.get(claimed.id)!;
  }

  cancel(input: { id: string; actorId: string; guildId: string; workflowVersion: number; digestPrefix: string }): boolean {
    return this.drafts.cancel(input);
  }
}

export class OctokitProjectGitHubIssueWritePort implements ProjectGitHubIssueWritePort {
  private readonly octokit: Octokit;
  private readonly readOctokit: Octokit;
  constructor(token: string, readOnlyToken?: string) {
    this.octokit = new Octokit({ auth: token });
    this.readOctokit = new Octokit(readOnlyToken ? { auth: readOnlyToken } : {});
  }
  async findByMarker(owner: string, repo: string, marker: string): Promise<{ number: number; htmlUrl: string } | null> {
    const { data } = await this.readOctokit.rest.issues.listForRepo({ owner, repo, state: "all", per_page: 100 });
    const found = data.find((item) => !("pull_request" in item) && item.body?.includes(marker));
    return found ? { number: found.number, htmlUrl: found.html_url } : null;
  }
  async createIssue(owner: string, repo: string, title: string, body: string): Promise<{ number: number; htmlUrl: string }> {
    const { data } = await this.octokit.rest.issues.create({ owner, repo, title, body });
    return { number: data.number, htmlUrl: data.html_url };
  }
  async findPullRequestByMarker(owner: string, repo: string, marker: string): Promise<{ number: number; htmlUrl: string } | null> {
    const { data } = await this.readOctokit.rest.pulls.list({ owner, repo, state: "all", per_page: 100 });
    const found = data.find((item) => item.body?.includes(marker));
    return found ? { number: found.number, htmlUrl: found.html_url } : null;
  }
  async createPullRequest(owner: string, repo: string, title: string, body: string, head: string, base: string): Promise<{ number: number; htmlUrl: string }> {
    const { data } = await this.octokit.rest.pulls.create({ owner, repo, title, body, head, base });
    return { number: data.number, htmlUrl: data.html_url };
  }
}

export function issueDraftDigestPrefix(digest: string): string { return digest.slice(0, 16); }
export function issueDraftButtonId(action: "approve" | "cancel", draft: ProjectGitHubIssueDraft): string {
  return `pga:${action}:${draft.id}:${draft.workflowVersion}:${issueDraftDigestPrefix(draft.digest)}`;
}
export function parseIssueDraftButtonId(customId: string): { action: "approve" | "cancel"; id: string; workflowVersion: number; digestPrefix: string } | null {
  const match = /^pga:(approve|cancel):([a-f0-9-]{36}):(\d+):([a-f0-9]{16})$/u.exec(customId);
  return match ? { action: match[1] as "approve" | "cancel", id: match[2]!, workflowVersion: Number(match[3]), digestPrefix: match[4]! } : null;
}
export function issueDraftApprovalCard(draft: ProjectGitHubIssueDraft) {
  const marker = `payload sha256: ${draft.digest}`;
  const branches = draft.action === "create_pr" ? `\nhead → base: \`${draft.headBranch}\` → \`${draft.baseBranch}\`` : "";
  return {
    content: `**GitHub ${draft.action === "create_pr" ? "PR" : "이슈"} 초안 · 승인 전**\n저장소: \`${draft.repository}\` · action: \`${draft.action}\`${branches}\n프로젝트 버전: \`${draft.workflowVersion}\` · ${marker}\n\n**${draft.title.replace(/[@\r\n]/gu, " ").slice(0, 250)}**\n${draft.body.replace(/@(everyone|here)/giu, "@$1").replace(/[\r\n\t]+/gu, " ").slice(0, 900)}`,
    components: [],
    allowedMentions: { parse: [] as [] },
  };
}

function normalizeRepo(value: string): string {
  const cleaned = value.trim().replace(/^https:\/\/github\.com\//iu, "").replace(/\.git$/iu, "").replace(/\/$/u, "");
  const parts = cleaned.split("/");
  if (parts.length !== 2) throw new Error("invalid_github_repository");
  const ref = repoSchema.parse({ owner: parts[0], repo: parts[1] });
  return `${ref.owner}/${ref.repo}`.toLowerCase();
}
function digestPayload(input: Pick<ProjectGitHubIssueDraft, "workflowId" | "workflowVersion" | "guildId" | "ownerId" | "repository" | "action" | "headBranch" | "baseBranch" | "title" | "body">): string {
  const payload = { workflowId: input.workflowId, workflowVersion: input.workflowVersion, guildId: input.guildId,
    ownerId: input.ownerId, repository: input.repository, action: input.action, headBranch: input.headBranch, baseBranch: input.baseBranch, title: input.title, body: input.body };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
function issueIdempotencyMarker(draft: ProjectGitHubIssueDraft): string { return `<!-- guinyoon-project-github:${draft.id}:${draft.digest} -->`; }
