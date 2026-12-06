// P1-L: operator handling of GitHub webhook deliveries whose outcome is unknown or still pending.
// Everything here is local. It never calls GitHub (no redelivery API) and only reaches Discord/GitHub
// through the injected dispatcher, which the operator opens after an explicit confirmation.
import {
  DEFAULT_DELIVERY_RETENTION_DAYS,
  GitHubDeliveryStore,
  PENDING_STALE_MS,
  deliveryRetentionMs,
  type DeliveryRecord,
  type ReprocessRefusal,
} from "./github-webhook.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const OPERATOR_PATTERN = /^[A-Za-z0-9._@-]{1,64}$/;
const DELIVERY_ID_PATTERN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export const DEFAULT_DELIVERY_DATABASE = "data/github-deliveries.sqlite";

type Env = Record<string, string | undefined>;

export type DeliveryDispatcher = {
  dispatch: (event: string, payload: unknown) => Promise<void>;
  close: () => Promise<void> | void;
};

export type DeliveryCliDeps = {
  env?: Env;
  now?: () => number;
  openStore: (path: string, retentionMs: number) => GitHubDeliveryStore;
  // Opened only after the operator confirmed a reprocess and the delivery is eligible.
  openDispatcher: () => Promise<DeliveryDispatcher>;
  out?: (line: string) => void;
  err?: (line: string) => void;
};

export function resolveDeliveryRetentionDays(env: Env = process.env): number {
  const raw = env.GITHUB_DELIVERY_RETENTION_DAYS?.trim();
  if (!raw) return DEFAULT_DELIVERY_RETENTION_DAYS;
  const days = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  deliveryRetentionMs(days);
  return days;
}

export function resolveDeliveryDatabase(env: Env = process.env): string {
  return env.GITHUB_DELIVERY_DATABASE?.trim() || DEFAULT_DELIVERY_DATABASE;
}

// Mutating commands need a named operator; the name is written to the row as an audit trail.
export function requireOperator(env: Env = process.env): string {
  const operator = env.GITHUB_DELIVERY_OPERATOR?.trim() ?? "";
  if (!OPERATOR_PATTERN.test(operator)) {
    throw new Error("GITHUB_DELIVERY_OPERATOR(운영자 이름, 영문·숫자·._@- 64자 이하)를 설정해야 변경 명령을 실행할 수 있습니다.");
  }
  return operator;
}

// Only the repository and action are shown; the rest of the payload stays in the database.
export function summarizePayload(body: Buffer | null): { repository: string | null; action: string | null } {
  if (!body) return { repository: null, action: null };
  try {
    const payload = JSON.parse(body.toString("utf8")) as { repository?: { full_name?: unknown }; action?: unknown };
    const repository = typeof payload?.repository?.full_name === "string" ? payload.repository.full_name : null;
    const action = typeof payload?.action === "string" ? payload.action : null;
    return { repository, action };
  } catch {
    return { repository: null, action: null };
  }
}

const REFUSAL_TEXT: Record<ReprocessRefusal, string> = {
  "not-found": "기록이 없습니다 (보존 기간이 지나 삭제되었거나 잘못된 ID).",
  completed: "이미 completed 상태입니다. 다시 처리하지 않습니다.",
  "no-payload": "원문이 저장되지 않은 기록(P1-L 이전)입니다. 외부 효과를 직접 확인한 뒤 resolve로 닫으세요.",
  "already-reprocessed": "이미 한 번 재처리했습니다. 같은 delivery는 두 번 재처리하지 않습니다. 결과를 직접 확인한 뒤 resolve로 닫으세요.",
  "pending-in-flight": `pending이 된 지 ${PENDING_STALE_MS / 60000}분이 지나지 않았습니다. 봇이 아직 처리 중일 수 있습니다.`,
};

function formatRecord(record: DeliveryRecord, body: Buffer | null, now: number, retentionMs: number): string {
  const { repository, action } = summarizePayload(body);
  const ageDays = Math.floor((now - record.seenAt) / DAY_MS);
  const purgeInDays = Math.max(0, Math.ceil((record.seenAt + retentionMs - now) / DAY_MS));
  return [
    record.id,
    record.outcome,
    record.event ?? "-",
    repository ?? "-",
    action ?? "-",
    new Date(record.seenAt).toISOString(),
    `age=${ageDays}d`,
    `purge-in=${purgeInDays}d`,
    `payload=${record.hasPayload ? "yes" : "no"}`,
    `reprocessed=${record.reprocessStartedAt === null ? "no" : `${new Date(record.reprocessStartedAt).toISOString()} by ${record.reprocessedBy}`}`,
  ].join("  ");
}

const USAGE = [
  "사용법: npm run github:deliveries --workspace apps/discord -- <명령>",
  "  list                                    unknown·pending 배달 목록 (읽기 전용)",
  "  show <delivery-id>                      한 건 상태와 재처리 가능 여부 (읽기 전용)",
  "  reprocess <delivery-id> --confirm <delivery-id>",
  "                                          저장된 원문으로 로컬 처리를 한 번만 다시 실행",
  "  resolve <delivery-id> --confirm <delivery-id>",
  "                                          외부 효과를 직접 확인한 뒤 completed로 닫기",
  "  purge [--days N] [--apply --confirm purge]",
  "                                          보존 기간 지난 기록 정리 (기본 dry-run)",
  "환경: GITHUB_DELIVERY_DATABASE, GITHUB_DELIVERY_RETENTION_DAYS(기본 30), GITHUB_DELIVERY_OPERATOR(변경 명령 필수)",
].join("\n");

function flag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

export async function runDeliveryCli(argv: string[], deps: DeliveryCliDeps): Promise<number> {
  const env = deps.env ?? process.env;
  const now = (deps.now ?? Date.now)();
  const out = deps.out ?? ((line: string) => console.log(line));
  const err = deps.err ?? ((line: string) => console.error(line));
  const [command, ...args] = argv;

  if (!command || command === "help" || command === "--help") {
    out(USAGE);
    return command ? 0 : 2;
  }

  let retentionDays: number;
  try {
    retentionDays = resolveDeliveryRetentionDays(env);
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const retentionMs = deliveryRetentionMs(retentionDays);
  const store = deps.openStore(resolveDeliveryDatabase(env), retentionMs);
  try {
    if (command === "list") {
      const open = store.listOpen();
      const unknown = open.filter((record) => record.outcome === "unknown").length;
      out(`unknown ${unknown}건 · pending ${open.length - unknown}건 · 보존 ${retentionDays}일`);
      for (const record of open) {
        out(formatRecord(record, store.payload(record.id)?.body ?? null, now, retentionMs));
      }
      return 0;
    }

    if (command === "purge") {
      const daysText = flag(args, "--days");
      let purgeMs = retentionMs;
      if (daysText !== undefined) {
        try {
          purgeMs = deliveryRetentionMs(/^\d+$/.test(daysText) ? Number(daysText) : Number.NaN);
        } catch (error) {
          err(error instanceof Error ? error.message : String(error));
          return 2;
        }
      }
      const apply = args.includes("--apply");
      if (apply) {
        if (flag(args, "--confirm") !== "purge") {
          err("삭제하려면 --apply --confirm purge 를 함께 지정하세요. 먼저 옵션 없이 dry-run 결과를 확인하세요.");
          return 2;
        }
        try { requireOperator(env); } catch (error) { err((error as Error).message); return 2; }
      }
      const report = store.purge(now, { retentionMs: purgeMs, dryRun: !apply });
      const verb = report.dryRun ? "삭제 예정 (dry-run, 변경 없음)" : "삭제함";
      out(`${verb}: ${report.total}건 · completed ${report.byOutcome.completed} · unknown ${report.byOutcome.unknown} · pending ${report.byOutcome.pending} · 기준 ${new Date(report.cutoff).toISOString()} 이전`);
      return 0;
    }

    const id = args[0]?.toLowerCase();
    if (command === "show" || command === "reprocess" || command === "resolve") {
      if (!id || !DELIVERY_ID_PATTERN.test(id)) {
        err("delivery ID(GUID)를 지정하세요.");
        return 2;
      }
    }

    if (command === "show") {
      const record = store.get(id!);
      if (!record) { err(REFUSAL_TEXT["not-found"]); return 1; }
      out(formatRecord(record, store.payload(id!)?.body ?? null, now, retentionMs));
      const refusal = store.reprocessRefusal(id!, now);
      out(refusal ? `재처리 불가: ${REFUSAL_TEXT[refusal]}` : `재처리 가능: reprocess ${id} --confirm ${id}`);
      return 0;
    }

    if (command === "resolve") {
      if (flag(args, "--confirm")?.toLowerCase() !== id) {
        err(`확인이 필요합니다: resolve ${id} --confirm ${id}`);
        return 2;
      }
      let operator: string;
      try { operator = requireOperator(env); } catch (error) { err((error as Error).message); return 2; }
      if (!store.resolve(id!, operator, now)) {
        err("unknown·pending 상태인 기록만 닫을 수 있습니다.");
        return 1;
      }
      out(`completed로 닫음: ${id} (operator ${operator})`);
      return 0;
    }

    if (command === "reprocess") {
      const refusal = store.reprocessRefusal(id!, now);
      if (refusal) { err(`재처리 불가: ${REFUSAL_TEXT[refusal]}`); return 1; }
      if (flag(args, "--confirm")?.toLowerCase() !== id) {
        out(formatRecord(store.get(id!)!, store.payload(id!)?.body ?? null, now, retentionMs));
        err(`외부 효과(Discord 알림·PR 리뷰·Calendar)가 다시 실행될 수 있습니다. 확인 후 실행: reprocess ${id} --confirm ${id}`);
        return 2;
      }
      let operator: string;
      try { operator = requireOperator(env); } catch (error) { err((error as Error).message); return 2; }
      const stored = store.payload(id!)!;
      let payload: unknown;
      try { payload = JSON.parse(stored.body.toString("utf8")); }
      catch { err("저장된 원문이 JSON이 아닙니다. 재처리하지 않습니다."); return 1; }

      const dispatcher = await deps.openDispatcher();
      try {
        // The atomic claim is taken after the dispatcher is ready, so a failed login leaves the row untouched.
        if (!store.beginReprocess(id!, operator, now)) {
          err("다른 실행이 먼저 재처리를 시작했습니다. 다시 실행하지 않습니다.");
          return 1;
        }
        try {
          await dispatcher.dispatch(stored.event, payload);
        } catch {
          store.finishReprocess(id!, "unknown");
          err(`재처리 결과 미확인: ${id}. 같은 ID는 다시 재처리하지 않습니다. 외부 효과를 직접 확인한 뒤 resolve로 닫으세요.`);
          return 1;
        }
        store.finishReprocess(id!, "completed");
        out(`재처리 완료: ${id} (operator ${operator})`);
        return 0;
      } finally {
        await dispatcher.close();
      }
    }

    err(`알 수 없는 명령: ${command}\n${USAGE}`);
    return 2;
  } finally {
    store.close();
  }
}
