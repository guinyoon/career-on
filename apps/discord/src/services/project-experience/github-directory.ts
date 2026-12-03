import { Octokit } from "@octokit/rest";
import { config } from "../../config.js";
import type { RepositoryOwner, RepositoryRef } from "../github.js";

/**
 * Read-only GitHub lookups used to replace typed input with selection (X-9):
 * repositories the bot token can see, organization members, and a single user check.
 * Every call is bounded by a timeout and failures are classified for clear Korean copy.
 */

export type RepositoryChoice = {
  owner: string;
  repo: string;
  url: string;
  ownerType: string;
  private: boolean;
  description: string | null;
};

export type GitHubUserSummary = { login: string; name: string | null };

export interface GitHubDirectory {
  listRepositories(): Promise<RepositoryChoice[]>;
  listOrganizationMembers(org: string): Promise<string[]>;
  getUser(login: string): Promise<GitHubUserSummary>;
}

export type GitHubLookupFailure = "no_token" | "unauthorized" | "not_found" | "timeout" | "rate_limited" | "api";

export class GitHubLookupError extends Error {
  constructor(readonly kind: GitHubLookupFailure, message?: string) {
    super(message ?? kind);
    this.name = "GitHubLookupError";
  }
}

export const DEFAULT_LOOKUP_TIMEOUT_MS = 10_000;

export function classifyGitHubError(error: unknown): GitHubLookupFailure {
  if (error instanceof GitHubLookupError) return error.kind;
  const status = (error as { status?: number } | null)?.status;
  const name = (error as { name?: string } | null)?.name;
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  if (status === 401) return "unauthorized";
  if (status === 404) return "not_found";
  if (status === 403 || status === 429) {
    const message = String((error as { message?: string }).message ?? "").toLowerCase();
    return message.includes("rate limit") || status === 429 ? "rate_limited" : "unauthorized";
  }
  return "api";
}

/** Short 해요체 explanation for a lookup failure. */
export function githubFailureText(kind: GitHubLookupFailure): string {
  if (kind === "no_token") return "봇에 GitHub 토큰이 설정되지 않아 목록을 불러올 수 없어요.";
  if (kind === "unauthorized") return "봇의 GitHub 토큰으로는 이 목록을 볼 권한이 없어요.";
  if (kind === "not_found") return "GitHub에서 찾을 수 없어요.";
  if (kind === "timeout") return "GitHub 응답이 늦어서 기다리다 멈췄어요.";
  if (kind === "rate_limited") return "GitHub API 호출 한도에 걸렸어요. 잠시 뒤 다시 시도해 주세요.";
  return "GitHub API 오류로 목록을 불러오지 못했어요.";
}

export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new GitHubLookupError("timeout")), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The bot token, or null when GITHUB_TOKEN is not configured (config throws in that case). */
export function readGitHubToken(): string | null {
  try {
    return config.githubToken || null;
  } catch {
    return null;
  }
}

export class OctokitGitHubDirectory implements GitHubDirectory {
  private readonly octokit: Octokit;

  constructor(token: string, private readonly timeoutMs = DEFAULT_LOOKUP_TIMEOUT_MS) {
    this.octokit = new Octokit({ auth: token });
  }

  private request() {
    return { request: { signal: AbortSignal.timeout(this.timeoutMs) } };
  }

  async listRepositories(): Promise<RepositoryChoice[]> {
    const { data } = await this.octokit.rest.repos.listForAuthenticatedUser({
      per_page: 100,
      sort: "pushed",
      affiliation: "owner,collaborator,organization_member",
      visibility: "public",
      ...this.request(),
    });
    return data
      .filter((item) => !item.archived && item.private === false && item.visibility === "public")
      .map((item) => ({
        owner: item.owner.login,
        repo: item.name,
        url: `https://github.com/${item.owner.login}/${item.name}`,
        ownerType: item.owner.type,
        private: item.private,
        description: item.description ?? null,
      }));
  }

  async listOrganizationMembers(org: string): Promise<string[]> {
    const { data } = await this.octokit.rest.orgs.listMembers({ org, per_page: 100, ...this.request() });
    return data.map((member) => member.login);
  }

  async getUser(login: string): Promise<GitHubUserSummary> {
    const { data } = await this.octokit.rest.users.getByUsername({ username: login, ...this.request() });
    return { login: data.login, name: data.name ?? null };
  }
}

type RepositoryMetadata = {
  owner: RepositoryOwner | null;
  name: string;
  private: boolean;
  visibility?: string;
};

const publicGitHub = new Octokit();

async function readPublicRepository({ owner, repo }: RepositoryRef): Promise<RepositoryMetadata> {
  const { data } = await publicGitHub.rest.repos.get({
    owner,
    repo,
    request: { signal: AbortSignal.timeout(DEFAULT_LOOKUP_TIMEOUT_MS) },
  });
  return data;
}

/** Verify the current public identity without passing the bot's access token. */
export async function getPublicRepositoryOwner(
  repository: RepositoryRef,
  read = readPublicRepository,
): Promise<RepositoryOwner> {
  const unavailable = "GitHub에서 공개 저장소를 확인할 수 없어요.";
  const data = await read(repository).catch(() => { throw new Error(unavailable); });
  if (!data?.owner?.login || !data.name || data.private !== false || data.visibility !== "public" ||
    data.owner.login.toLowerCase() !== repository.owner.toLowerCase() ||
    data.name.toLowerCase() !== repository.repo.toLowerCase()) {
    throw new Error(unavailable);
  }
  return { login: data.owner.login, type: data.owner.type };
}

/** Default directory for the running bot, or null when no token is configured. */
export function defaultGitHubDirectory(): GitHubDirectory | null {
  const token = readGitHubToken();
  return token ? new OctokitGitHubDirectory(token) : null;
}
