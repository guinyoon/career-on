import { z } from "zod";
import { resolveContestFeedSource } from "./contest-feed.js";
import { containsContactData, type Membership } from "./team-recruit.js";

/**
 * F-13 backend connection for team recruitment.
 *
 * - verifyBackendProject: when the lead names a backend project id, the bot checks it through the
 *   existing read route GET /v1/projects/{projectId}/tasks (team:read + CAREERON_V1_PROJECT_TASK_GRANTS).
 *   200 with the same projectId = verified, 404 = rejected, anything else = unverified (kept, labelled).
 * - Membership: /v1 has no team-membership write route yet ("Needs backend"). On accept the bot
 *   resolves the applicant's opaque actorRef from TEAM_RECRUIT_ACTOR_BINDINGS (F-3 precedent: an
 *   operator-provided mapping, never derived from or containing the Discord id) and stores the link
 *   as `needs_backend`. membershipLinkRequest() shows the exact request a future route would get;
 *   it carries no Discord id, no note and no name, and nothing is sent.
 */

export const TEAM_RECRUIT_API_URL_ENV = "TEAM_RECRUIT_API_URL";
export const TEAM_RECRUIT_API_TOKEN_ENV = "TEAM_RECRUIT_API_TOKEN";
export const TEAM_RECRUIT_ACTOR_BINDINGS_ENV = "TEAM_RECRUIT_ACTOR_BINDINGS";
const VERIFY_TIMEOUT_MS = 2_000;
const MAX_BODY_BYTES = 65_536;

const localId = /^[A-Za-z0-9_-]{1,80}$/u;
const opaqueId = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;

const bindingSchema = z.object({
  guildId: z.string().regex(localId),
  userId: z.string().regex(localId),
  actorRef: z.string().regex(opaqueId).refine((value) => !containsContactData(value)),
}).strict().refine((value) => !value.actorRef.includes(value.userId), { message: "actorRef must not contain the Discord id" });

type Env = Record<string, string | undefined>;
export type VerifyStatus = "verified" | "not_found" | "unverified" | "not_configured";
export type VerifyOptions = { env?: Env; fetchImpl?: typeof fetch; timeoutMs?: number };

/** Opaque actorRef for one Discord member, or null when unmapped/misconfigured (fail closed). */
export function resolveActorRef(guildId: string, userId: string, env: Env = process.env): string | null {
  const raw = env[TEAM_RECRUIT_ACTOR_BINDINGS_ENV];
  if (!raw || raw.length > 64_000) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const result = z.array(bindingSchema).min(1).max(512).safeParse(parsed);
  if (!result.success) return null;
  const seen = new Set<string>();
  const refs = new Set<string>();
  for (const entry of result.data) {
    const key = `${entry.guildId}/${entry.userId}`;
    // Duplicate people or two people sharing one actorRef make the whole mapping unusable.
    if (seen.has(key) || refs.has(entry.actorRef)) return null;
    seen.add(key);
    refs.add(entry.actorRef);
  }
  return result.data.find((entry) => entry.guildId === guildId && entry.userId === userId)?.actorRef ?? null;
}

function resolveSource(env: Env): { baseUrl: string; token: string } | null {
  if (!env[TEAM_RECRUIT_API_URL_ENV]?.trim() || !env[TEAM_RECRUIT_API_TOKEN_ENV]?.trim()) return null;
  try {
    const source = resolveContestFeedSource({
      ...env,
      CONTEST_FEED_SOURCE: "ledger",
      CONTEST_LEDGER_API_URL: env[TEAM_RECRUIT_API_URL_ENV],
      CONTEST_LEDGER_API_TOKEN: env[TEAM_RECRUIT_API_TOKEN_ENV],
      CONTEST_LEDGER_EXPORT_PATH: undefined,
    });
    return source.mode === "ledger" && source.transport === "http" ? { baseUrl: source.baseUrl, token: source.token } : null;
  } catch {
    return null;
  }
}

/** Checks that the bot principal can see the backend project. Never sends Discord ids. */
export async function verifyBackendProject(projectId: string, { env = process.env, fetchImpl = fetch, timeoutMs = VERIFY_TIMEOUT_MS }: VerifyOptions = {}): Promise<VerifyStatus> {
  if (!localId.test(projectId)) return "not_found";
  const source = resolveSource(env);
  if (!source) return "not_configured";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${source.baseUrl}/v1/projects/${projectId}/tasks?limit=1`, {
      method: "GET",
      headers: { Authorization: `Bearer ${source.token}`, Accept: "application/json" },
      signal: controller.signal,
      redirect: "error",
    });
    if (response.status === 404) {
      void response.body?.cancel().catch(() => undefined);
      return "not_found";
    }
    if (response.status !== 200) {
      void response.body?.cancel().catch(() => undefined);
      return "unverified";
    }
    const text = await response.text();
    if (text.length > MAX_BODY_BYTES) return "unverified";
    const body = JSON.parse(text) as { schemaVersion?: unknown; projectId?: unknown };
    return body.schemaVersion === 1 && body.projectId === projectId ? "verified" : "unverified";
  } catch {
    return "unverified";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The request a future scoped membership route would receive ([제안], not implemented in /v1).
 * Returns null unless the membership has a backend project and an opaque actorRef.
 */
export function membershipLinkRequest(membership: Pick<Membership, "backendProjectId" | "role" | "backendLink">) {
  if (!membership.backendProjectId || !membership.backendLink.actorRef) return null;
  return {
    method: "PUT" as const,
    path: `/v1/projects/${membership.backendProjectId}/members/${encodeURIComponent(membership.backendLink.actorRef)}`,
    body: { schemaVersion: 1 as const, role: membership.role, source: "discord_recruit" as const },
    sent: false as const,
  };
}

export function backendLinkLabel(status: Membership["backendLink"]["status"]): string {
  switch (status) {
    case "no_backend_project": return "백엔드 프로젝트 미지정";
    case "needs_actor_binding": return "백엔드 연결 대기: 운영자 actorRef 매핑 필요";
    case "needs_backend": return "백엔드 연결 대기: /v1 팀원 등록 경로 미구현(Needs backend)";
  }
}
