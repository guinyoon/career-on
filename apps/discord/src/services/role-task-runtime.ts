import { SQLiteRoleTaskLedger, type RoleTaskRole } from "./role-task-ledger.js";
import { createRoleWorkerTokenResolver, type RoleTaskApiOptions } from "./role-task-api.js";
import { RoleTaskWorker, type RoleTaskHandler } from "./role-task-worker.js";
import type { RoleTaskKind } from "./role-task-ledger.js";

export interface RoleTaskCoordinatorHandle {
  enabled: true;
  apiOptions: RoleTaskApiOptions;
  ledger: SQLiteRoleTaskLedger;
}

/** Optional shared coordinator. Disabled unless the trusted host opts in exactly. */
export function createRoleTaskCoordinatorIfEnabled(env: Readonly<Record<string, string | undefined>> = process.env): RoleTaskCoordinatorHandle | undefined {
  if (env.ROLE_TASK_COORDINATOR_ENABLED !== "true") return undefined;
  const iseolToken = required(env.ROLE_TASK_ISEOL_TOKEN, "role_task_iseol_token_required");
  const guinyoonToken = required(env.ROLE_TASK_GUINYOON_TOKEN, "role_task_guinyoon_token_required");
  const iseolWorkerId = env.ROLE_TASK_ISEOL_WORKER_ID?.trim() || "iseol-server";
  const guinyoonWorkerId = env.ROLE_TASK_GUINYOON_WORKER_ID?.trim() || "guinyoon-server";
  if (iseolToken.length < 24 || guinyoonToken.length < 24 || iseolToken === guinyoonToken) throw new Error("role_task_tokens_must_be_distinct_and_strong");
  if (!/^[A-Za-z0-9._:-]{1,120}$/u.test(iseolWorkerId) || !/^[A-Za-z0-9._:-]{1,120}$/u.test(guinyoonWorkerId)
    || iseolWorkerId === guinyoonWorkerId) throw new Error("role_task_worker_ids_must_be_distinct_and_valid");
  const ledger = new SQLiteRoleTaskLedger(env.ROLE_TASK_DATABASE?.trim() || "data/role-tasks.sqlite");
  return { enabled: true, ledger, apiOptions: { ledger, resolveWorker: createRoleWorkerTokenResolver([
    { token: iseolToken, role: "iseol", workerId: iseolWorkerId },
    { token: guinyoonToken, role: "guinyoon", workerId: guinyoonWorkerId },
  ]) } };
}

export interface RoleTaskWorkerHandle {
  enabled: boolean;
  getStatus(): { enabled: boolean; lastSuccessfulContactAt?: number; lastErrorCode?: string };
  stop(): Promise<void>;
}
const disabledWorker: RoleTaskWorkerHandle = { enabled: false, getStatus: () => ({ enabled: false }), stop: async () => undefined };

/** Starts a role-scoped outbound poller only when its server explicitly enables it. */
export function startRoleTaskWorkerIfEnabled(input: {
  role: RoleTaskRole;
  handlers: Partial<Record<RoleTaskKind, RoleTaskHandler>>;
  env?: Readonly<Record<string, string | undefined>>;
  fetcher?: typeof fetch;
  onError?: (code: string) => void;
}): RoleTaskWorkerHandle {
  const env = input.env ?? process.env;
  if (env.ROLE_TASK_WORKER_ENABLED !== "true") return disabledWorker;
  const configuredRole = env.ROLE_TASK_WORKER_ROLE;
  if (configuredRole !== input.role) throw new Error("role_task_worker_role_mismatch");
  let lastSuccessfulContactAt: number | undefined;
  let lastErrorCode: string | undefined;
  const worker = new RoleTaskWorker({ coordinatorUrl: required(env.ROLE_TASK_COORDINATOR_URL, "role_task_coordinator_url_required"),
    token: required(env.ROLE_TASK_WORKER_TOKEN, "role_task_worker_token_required"), role: input.role,
    workerId: required(env.ROLE_TASK_WORKER_ID, "role_task_worker_id_required"), handlers: input.handlers,
    ...(input.fetcher ? { fetcher: input.fetcher } : {}),
    onError: (code) => { lastErrorCode = code; try { input.onError?.(code); } catch { /* diagnostics cannot affect worker */ } },
    onHealthy: (at) => { lastSuccessfulContactAt = at; lastErrorCode = undefined; },
  });
  const controller = new AbortController();
  const running = worker.run(controller.signal).catch((error) => {
    try { input.onError?.(error instanceof Error ? error.message.replace(/[^a-z0-9_:-]/giu, "_").slice(0, 80) : "role_task_worker_failed"); } catch { /* logging cannot restart the worker */ }
  });
  return { enabled: true,
    getStatus: () => ({ enabled: true, ...(lastSuccessfulContactAt !== undefined ? { lastSuccessfulContactAt } : {}), ...(lastErrorCode ? { lastErrorCode } : {}) }),
    async stop() { controller.abort(); await running; } };
}

function required(value: string | undefined, code: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(code);
  return value.trim();
}
