import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SQLiteProjectGitHubFindingStore } from "../src/services/project-github-findings.js";
import type { ProjectGitHubSnapshot } from "../src/services/project-github-review.js";

function withStore(run: (store: SQLiteProjectGitHubFindingStore) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "project-github-findings-"));
  const store = new SQLiteProjectGitHubFindingStore(join(directory, "findings.sqlite"));
  try { run(store); }
  finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
}

function snapshot(summary: string, failed = 1): ProjectGitHubSnapshot {
  return {
    repository: { owner: "guinyoon", repo: "career-on", private: false, defaultBranch: "main", htmlUrl: "https://github.com/guinyoon/career-on" },
    issues: [], pullRequests: [{ number: 12, title: "CI", state: "open", body: "", htmlUrl: "https://github.com/guinyoon/career-on/pull/12", updatedAt: "2026-12-11", headSha: "abcdef1234567890", baseBranch: "main" }],
    checks: [{ pullNumber: 12, headSha: "abcdef1234567890", total: 3, failed, pending: 0 }],
    securityAlerts: [{ source: "dependabot", number: 8, severity: "high", state: "open", summary, htmlUrl: "https://github.com/guinyoon/career-on/security/dependabot/8" }],
    unavailable: [], fetchedAt: 100,
  };
}

test("security and failed-CI findings persist with evidence and stable project-scoped dedupe IDs", () => withStore((store) => {
  const first = store.recordSnapshot("workflow-1", snapshot("upgrade lib"), 1_000);
  assert.equal(first.length, 2);
  assert.ok(first.every((finding) => finding.evidence.length > 0 && finding.remediation.length > 0));
  assert.equal(first.find((finding) => finding.source === "dependabot")?.severity, "high");
  assert.equal(first.find((finding) => finding.source === "ci")?.evidenceUrl, "https://github.com/guinyoon/career-on/pull/12");

  const later = store.recordSnapshot("workflow-1", snapshot("updated summary"), 2_000);
  assert.equal(later.length, 2);
  assert.equal(later.find((finding) => finding.source === "dependabot")?.id, first.find((finding) => finding.source === "dependabot")?.id);
  assert.equal(store.list("workflow-1").length, 2);
  assert.equal(store.list("workflow-1").find((finding) => finding.source === "dependabot")?.summary, "updated summary");
  assert.equal(store.list("workflow-1").find((finding) => finding.source === "dependabot")?.firstSeen, 1_000);
}));

test("findings do not auto-close when upstream alert disappears or CI recovers", () => withStore((store) => {
  store.recordSnapshot("workflow-1", snapshot("alert"), 1_000);
  const cleared: ProjectGitHubSnapshot = { ...snapshot("alert", 0), securityAlerts: [] };
  store.recordSnapshot("workflow-1", cleared, 2_000);
  const findings = store.list("workflow-1");
  assert.equal(findings.length, 2);
  assert.ok(findings.every((finding) => finding.state === "open"));
}));

test("finding evidence links are restricted to HTTPS GitHub URLs", () => withStore((store) => {
  const finding = store.upsert({ workflowId: "workflow-1", repository: "guinyoon/repo", dedupeKey: "secret", source: "code-scanning", sourceId: "code-scanning:1",
    severity: "unknown", summary: "Alert", remediation: "Review", evidenceUrl: "https://evil.example/credential", evidence: "provider returned an unexpected host", now: 1 });
  assert.equal(finding.evidenceUrl, undefined);
}));
