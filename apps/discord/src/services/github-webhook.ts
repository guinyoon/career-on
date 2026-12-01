import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

// GitHub only lets a delivery be redelivered for a few days, so a 30-day window
// covers every redelivery while keeping the table (and memory) bounded.
export const DELIVERY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export class GitHubDeliveryStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS github_delivery (
        id TEXT PRIMARY KEY, digest TEXT NOT NULL, seen_at INTEGER NOT NULL,
        outcome TEXT NOT NULL DEFAULT 'pending' CHECK(outcome IN ('pending', 'completed', 'unknown'))
      );
      CREATE INDEX IF NOT EXISTS github_delivery_seen_at ON github_delivery(seen_at);
    `);
  }

  claim(id: string, event: string, body: Buffer, now = Date.now()): "new" | "duplicate" | "conflict" {
    const digest = createHash("sha256").update(event).update("\0").update(body).digest("hex");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM github_delivery WHERE seen_at <= ?")
        .run(now - DELIVERY_RETENTION_MS);
      const result = this.db.prepare(
        "INSERT INTO github_delivery(id, digest, seen_at) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
      ).run(id, digest, now);
      const existing = this.db.prepare("SELECT digest FROM github_delivery WHERE id = ?").get(id);
      this.db.exec("COMMIT");
      if (result.changes === 1) return "new";
      return existing?.digest === digest ? "duplicate" : "conflict";
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  finish(id: string, outcome: "completed" | "unknown"): void {
    this.db.prepare("UPDATE github_delivery SET outcome = ? WHERE id = ? AND outcome = 'pending'").run(outcome, id);
  }
}

export function verifyGitHubSignature(secret: string, body: Buffer, signature?: string | null): boolean {
  if (!secret || !signature?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function shouldReviewPullRequestAction(action: string): boolean {
  return action === "opened" || action === "reopened" || action === "synchronize";
}
