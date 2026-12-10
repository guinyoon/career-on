import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { ProjectGitHubSnapshot } from "./project-github-review.js";

export type ProjectGitHubFinding = {
  id: string;
  workflowId: string;
  repository: string;
  dedupeKey: string;
  source: "dependabot" | "code-scanning" | "ci";
  sourceId: string;
  severity: "critical" | "high" | "medium" | "low" | "unknown";
  summary: string;
  remediation: string;
  evidenceUrl?: string;
  evidence: string;
  state: "open";
  firstSeen: number;
  lastSeen: number;
};

const findingInputSchema = z.object({
  workflowId: z.string().trim().min(1).max(64),
  repository: z.string().trim().min(3).max(140),
  dedupeKey: z.string().trim().min(1).max(240),
  source: z.enum(["dependabot", "code-scanning", "ci"]),
  sourceId: z.string().trim().min(1).max(160),
  severity: z.enum(["critical", "high", "medium", "low", "unknown"]),
  summary: z.string().trim().min(1).max(500),
  remediation: z.string().trim().min(1).max(500),
  evidenceUrl: z.string().url().optional(),
  evidence: z.string().trim().min(1).max(1_000),
  now: z.number().int().nonnegative().default(Date.now()),
}).strict();

/** Durable project-scoped security/CI findings. Existing findings never auto-close. */
export class SQLiteProjectGitHubFindingStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    const absolutePath = resolve(path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    this.db = new DatabaseSync(absolutePath);
    this.db.exec(`PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS project_github_findings (
        finding_id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL, dedupe_key TEXT NOT NULL,
        payload TEXT NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL,
        UNIQUE(workflow_id, dedupe_key)
      );`);
  }

  upsert(input: z.input<typeof findingInputSchema>): ProjectGitHubFinding {
    const parsed = findingInputSchema.parse(input);
    const id = createHash("sha256").update(`${parsed.workflowId}\0${parsed.dedupeKey}`).digest("hex");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT payload, first_seen FROM project_github_findings WHERE workflow_id = ? AND dedupe_key = ?")
        .get(parsed.workflowId, parsed.dedupeKey) as { payload: string; first_seen: number } | undefined;
      const finding: ProjectGitHubFinding = {
        id, workflowId: parsed.workflowId, repository: parsed.repository, dedupeKey: parsed.dedupeKey,
        source: parsed.source, sourceId: parsed.sourceId, severity: parsed.severity, summary: parsed.summary,
        remediation: parsed.remediation, ...(safeGitHubUrl(parsed.evidenceUrl) ? { evidenceUrl: safeGitHubUrl(parsed.evidenceUrl) } : {}),
        evidence: parsed.evidence, state: "open", firstSeen: row?.first_seen ?? parsed.now, lastSeen: parsed.now,
      };
      this.db.prepare(`INSERT INTO project_github_findings (finding_id, workflow_id, dedupe_key, payload, first_seen, last_seen)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(workflow_id, dedupe_key) DO UPDATE SET payload = excluded.payload, last_seen = excluded.last_seen`)
        .run(id, parsed.workflowId, parsed.dedupeKey, JSON.stringify(finding), finding.firstSeen, finding.lastSeen);
      this.db.exec("COMMIT");
      return structuredClone(finding);
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  recordSnapshot(workflowId: string, snapshot: ProjectGitHubSnapshot, now = Date.now()): ProjectGitHubFinding[] {
    const repository = `${snapshot.repository.owner}/${snapshot.repository.repo}`;
    const findings: ProjectGitHubFinding[] = [];
    for (const alert of snapshot.securityAlerts) {
      const sourceId = `${alert.source}:${alert.number}`;
      findings.push(this.upsert({ workflowId, repository, dedupeKey: sourceId, source: alert.source, sourceId,
        severity: normalizeSeverity(alert.severity), summary: alert.summary.slice(0, 500),
        remediation: alert.source === "dependabot" ? "취약 패키지 영향 범위를 검토하고 안전한 버전으로 업데이트한 뒤 회귀 검사를 실행하세요." : "탐지 코드와 실제 입력 경로를 검토하고 수정 후 보안 검사를 다시 실행하세요.",
        ...(alert.htmlUrl ? { evidenceUrl: alert.htmlUrl } : {}), evidence: `GitHub ${alert.source} alert #${alert.number}; provider state=${alert.state}; observed=${new Date(now).toISOString()}`, now }));
    }
    for (const check of snapshot.checks.filter((item) => item.failed > 0)) {
      const pull = snapshot.pullRequests.find((item) => item.number === check.pullNumber);
      const sourceId = `pr:${check.pullNumber}:sha:${check.headSha}`;
      findings.push(this.upsert({ workflowId, repository, dedupeKey: `ci:${sourceId}`, source: "ci", sourceId,
        severity: "medium", summary: `PR #${check.pullNumber} (${check.headSha.slice(0, 12)})에서 실패한 CI check ${check.failed}개`,
        remediation: "실패한 check 로그를 확인하고 원인을 수정한 뒤 같은 head SHA에 대해 검증을 다시 실행하세요.",
        ...(pull?.htmlUrl ? { evidenceUrl: pull.htmlUrl } : {}), evidence: `checks total=${check.total}; failed=${check.failed}; pending=${check.pending}; head=${check.headSha}`, now }));
    }
    return findings;
  }

  list(workflowId: string, limit = 100): ProjectGitHubFinding[] {
    const safeLimit = z.number().int().min(1).max(250).parse(limit);
    const rows = this.db.prepare("SELECT payload FROM project_github_findings WHERE workflow_id = ? ORDER BY last_seen DESC, finding_id LIMIT ?")
      .all(workflowId, safeLimit) as Array<{ payload: string }>;
    return rows.map((row) => JSON.parse(row.payload) as ProjectGitHubFinding);
  }

  close(): void { this.db.close(); }
}

function normalizeSeverity(input: string): ProjectGitHubFinding["severity"] {
  const value = input.toLowerCase();
  return ["critical", "high", "medium", "low"].includes(value) ? value as ProjectGitHubFinding["severity"] : "unknown";
}
function safeGitHubUrl(input?: string): string | undefined {
  if (!input) return undefined;
  try { const parsed = new URL(input); return parsed.protocol === "https:" && parsed.hostname === "github.com" ? parsed.toString() : undefined; }
  catch { return undefined; }
}
