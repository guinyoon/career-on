import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Client } from "discord.js";
import {
  DELIVERY_RETENTION_MS,
  GitHubDeliveryStore,
  PENDING_STALE_MS,
  deliveryRetentionMs,
} from "../src/services/github-webhook.js";
import {
  requireOperator,
  resolveDeliveryRetentionDays,
  runDeliveryCli,
  summarizePayload,
  type DeliveryCliDeps,
} from "../src/services/github-webhook-operations.js";
import { startIntegrationHttpServer } from "../src/services/webhook-server.js";

// Synthetic delivery ids and payloads only. No token, no GitHub call, no Discord login.
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1);
const ID_UNKNOWN = "aaaaaaaa-0000-4000-8000-000000000001";
const ID_PENDING = "aaaaaaaa-0000-4000-8000-000000000002";
const ID_DONE = "aaaaaaaa-0000-4000-8000-000000000003";
const ID_MISSING = "aaaaaaaa-0000-4000-8000-00000000ffff";
const PAYLOAD = (extra: Record<string, unknown> = {}) => Buffer.from(JSON.stringify({
  action: "opened",
  repository: { full_name: "synthetic-org/synthetic-repo" },
  sender: { login: "synthetic-private-login" },
  ...extra,
}));

async function withDatabase(run: (path: string) => Promise<void>): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "p1l-delivery-"));
  try {
    await run(join(folder, "deliveries.sqlite"));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function seed(path: string): void {
  const store = new GitHubDeliveryStore(path);
  try {
    store.claim(ID_UNKNOWN, "pull_request", PAYLOAD(), T0);
    store.finish(ID_UNKNOWN, "unknown");
    store.claim(ID_PENDING, "pull_request", PAYLOAD({ action: "synchronize" }), T0);
    store.claim(ID_DONE, "ping", PAYLOAD(), T0);
    store.finish(ID_DONE, "completed");
  } finally {
    store.close();
  }
}

type Harness = {
  deps: DeliveryCliDeps;
  out: string[];
  err: string[];
  dispatched: Array<{ event: string; payload: unknown }>;
  opened: () => number;
  closed: () => number;
};

function harness(path: string, options: { now?: number; env?: Record<string, string>; fail?: boolean; openFails?: boolean } = {}): Harness {
  const out: string[] = [];
  const err: string[] = [];
  const dispatched: Array<{ event: string; payload: unknown }> = [];
  let opened = 0;
  let closed = 0;
  return {
    out,
    err,
    dispatched,
    opened: () => opened,
    closed: () => closed,
    deps: {
      env: { GITHUB_DELIVERY_DATABASE: path, ...options.env },
      now: () => options.now ?? T0 + DAY,
      openStore: (file, retentionMs) => new GitHubDeliveryStore(file, { retentionMs }),
      openDispatcher: async () => {
        opened += 1;
        if (options.openFails) throw new Error("synthetic login failure");
        return {
          dispatch: async (event, payload) => {
            dispatched.push({ event, payload });
            if (options.fail) throw new Error("synthetic dispatch failure");
          },
          close: () => { closed += 1; },
        };
      },
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    },
  };
}

function inspect(path: string, id: string) {
  const store = new GitHubDeliveryStore(path);
  try { return store.get(id); } finally { store.close(); }
}

const OPERATOR = { GITHUB_DELIVERY_OPERATOR: "synthetic-operator" };

test("retention days default to 30 and reject values outside 7..365", () => {
  assert.equal(resolveDeliveryRetentionDays({}), 30);
  assert.equal(resolveDeliveryRetentionDays({ GITHUB_DELIVERY_RETENTION_DAYS: " 45 " }), 45);
  assert.equal(deliveryRetentionMs(30), DELIVERY_RETENTION_MS);
  for (const bad of ["3", "6", "366", "abc", "30.5", "-30"]) {
    assert.throws(() => resolveDeliveryRetentionDays({ GITHUB_DELIVERY_RETENTION_DAYS: bad }), /7~365/);
  }
});

test("mutating commands require a named operator", () => {
  assert.equal(requireOperator({ GITHUB_DELIVERY_OPERATOR: " founder " }), "founder");
  for (const bad of [undefined, "", "   ", "has space", "x".repeat(65), "semi;colon"]) {
    assert.throws(() => requireOperator({ GITHUB_DELIVERY_OPERATOR: bad }), /GITHUB_DELIVERY_OPERATOR/);
  }
});

test("payload summary exposes only repository and action", () => {
  assert.deepEqual(summarizePayload(PAYLOAD()), { repository: "synthetic-org/synthetic-repo", action: "opened" });
  assert.deepEqual(summarizePayload(Buffer.from("not json")), { repository: null, action: null });
  assert.deepEqual(summarizePayload(null), { repository: null, action: null });
});

test("legacy P1-C database is migrated in place and its rows cannot be reprocessed", async () => {
  await withDatabase(async (path) => {
    const legacy = new DatabaseSync(path);
    legacy.exec(`
      CREATE TABLE github_delivery (
        id TEXT PRIMARY KEY, digest TEXT NOT NULL, seen_at INTEGER NOT NULL,
        outcome TEXT NOT NULL DEFAULT 'pending' CHECK(outcome IN ('pending', 'completed', 'unknown'))
      );
    `);
    legacy.prepare("INSERT INTO github_delivery(id, digest, seen_at, outcome) VALUES (?, ?, ?, 'unknown')")
      .run(ID_UNKNOWN, "legacy-digest", T0);
    legacy.close();

    const store = new GitHubDeliveryStore(path);
    try {
      const [record] = store.listOpen();
      assert.equal(record?.id, ID_UNKNOWN);
      assert.equal(record?.hasPayload, false);
      assert.equal(record?.event, null);
      assert.equal(store.reprocessRefusal(ID_UNKNOWN, T0 + DAY), "no-payload");
      assert.equal(store.beginReprocess(ID_UNKNOWN, "op", T0 + DAY), false);
      // The manual path still works: the operator reconciles and closes the row.
      assert.equal(store.resolve(ID_UNKNOWN, "op", T0 + DAY), true);
      assert.equal(store.get(ID_UNKNOWN)?.outcome, "completed");
    } finally {
      store.close();
    }
    // Reopening an already migrated database is a no-op.
    new GitHubDeliveryStore(path).close();
  });
});

test("list shows unknown and pending deliveries without the payload body", async () => {
  await withDatabase(async (path) => {
    seed(path);
    const h = harness(path);
    assert.equal(await runDeliveryCli(["list"], h.deps), 0);
    assert.equal(h.out[0], "unknown 1건 · pending 1건 · 보존 30일");
    assert.equal(h.out.length, 3);
    assert.match(h.out[1]!, new RegExp(`^${ID_UNKNOWN}  unknown  pull_request  synthetic-org/synthetic-repo  opened  `));
    assert.match(h.out[1]!, /age=1d  purge-in=29d  payload=yes  reprocessed=no$/);
    assert.match(h.out[2]!, new RegExp(`^${ID_PENDING}  pending  pull_request  synthetic-org/synthetic-repo  synchronize`));
    assert.equal(h.out.join("\n").includes(ID_DONE), false);
    assert.equal(h.out.join("\n").includes("synthetic-private-login"), false);
    assert.equal(h.opened(), 0);
  });
});

test("reprocess needs confirmation and an operator, then applies a delivery exactly once", async () => {
  await withDatabase(async (path) => {
    seed(path);
    const unconfirmed = harness(path, { env: OPERATOR });
    assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN], unconfirmed.deps), 2);
    assert.match(unconfirmed.err.join("\n"), new RegExp(`--confirm ${ID_UNKNOWN}`));
    const wrongConfirm = harness(path, { env: OPERATOR });
    assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN, "--confirm", ID_PENDING], wrongConfirm.deps), 2);
    const noOperator = harness(path);
    assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN, "--confirm", ID_UNKNOWN], noOperator.deps), 2);
    assert.equal(unconfirmed.opened() + wrongConfirm.opened() + noOperator.opened(), 0);
    assert.equal(inspect(path, ID_UNKNOWN)?.reprocessStartedAt, null);

    const first = harness(path, { env: OPERATOR });
    assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN.toUpperCase(), "--confirm", ID_UNKNOWN], first.deps), 0);
    assert.equal(first.opened(), 1);
    assert.equal(first.closed(), 1);
    assert.deepEqual(first.dispatched, [{ event: "pull_request", payload: JSON.parse(PAYLOAD().toString()) }]);
    const record = inspect(path, ID_UNKNOWN);
    assert.equal(record?.outcome, "completed");
    assert.equal(record?.reprocessedBy, "synthetic-operator");
    assert.equal(record?.reprocessStartedAt, T0 + DAY);

    const second = harness(path, { env: OPERATOR });
    assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN, "--confirm", ID_UNKNOWN], second.deps), 1);
    assert.equal(second.opened(), 0);
    assert.deepEqual(second.dispatched, []);
    assert.equal(await runDeliveryCli(["reprocess", ID_MISSING, "--confirm", ID_MISSING], second.deps), 1);
    assert.equal(await runDeliveryCli(["reprocess", "not-a-guid", "--confirm", "not-a-guid"], second.deps), 2);
  });
});

test("a failed reprocess stays unknown and is never retried automatically", async () => {
  await withDatabase(async (path) => {
    seed(path);
    const failing = harness(path, { env: OPERATOR, fail: true });
    assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN, "--confirm", ID_UNKNOWN], failing.deps), 1);
    assert.equal(failing.dispatched.length, 1);
    assert.equal(failing.closed(), 1);
    assert.equal(inspect(path, ID_UNKNOWN)?.outcome, "unknown");

    const retry = harness(path, { env: OPERATOR });
    assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN, "--confirm", ID_UNKNOWN], retry.deps), 1);
    assert.match(retry.err.join("\n"), /이미 한 번 재처리/);
    assert.equal(retry.opened(), 0);

    const show = harness(path);
    assert.equal(await runDeliveryCli(["show", ID_UNKNOWN], show.deps), 0);
    assert.match(show.out[0]!, /reprocessed=.* by synthetic-operator$/);
    assert.match(show.out[1]!, /^재처리 불가/);
  });
});

test("a dispatcher that fails to open leaves the delivery untouched", async () => {
  await withDatabase(async (path) => {
    seed(path);
    const broken = harness(path, { env: OPERATOR, openFails: true });
    await assert.rejects(runDeliveryCli(["reprocess", ID_UNKNOWN, "--confirm", ID_UNKNOWN], broken.deps), /synthetic login failure/);
    assert.equal(inspect(path, ID_UNKNOWN)?.reprocessStartedAt, null);
    const after = harness(path, { env: OPERATOR });
    assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN, "--confirm", ID_UNKNOWN], after.deps), 0);
    assert.equal(after.dispatched.length, 1);
  });
});

test("a fresh pending delivery is treated as in flight; a stale one can be reprocessed", async () => {
  await withDatabase(async (path) => {
    seed(path);
    const fresh = harness(path, { env: OPERATOR, now: T0 + PENDING_STALE_MS - 1 });
    assert.equal(await runDeliveryCli(["reprocess", ID_PENDING, "--confirm", ID_PENDING], fresh.deps), 1);
    assert.match(fresh.err.join("\n"), /처리 중일 수/);
    assert.equal(fresh.opened(), 0);
    const stale = harness(path, { env: OPERATOR, now: T0 + PENDING_STALE_MS });
    assert.equal(await runDeliveryCli(["reprocess", ID_PENDING, "--confirm", ID_PENDING], stale.deps), 0);
    assert.equal(stale.dispatched.length, 1);
    assert.equal(inspect(path, ID_PENDING)?.outcome, "completed");
  });
});

test("only one of two concurrent reprocess claims wins", async () => {
  await withDatabase(async (path) => {
    seed(path);
    const a = new GitHubDeliveryStore(path);
    const b = new GitHubDeliveryStore(path);
    try {
      const wins = [a.beginReprocess(ID_UNKNOWN, "a", T0 + DAY), b.beginReprocess(ID_UNKNOWN, "b", T0 + DAY)];
      assert.deepEqual(wins, [true, false]);
      assert.equal(b.get(ID_UNKNOWN)?.reprocessedBy, "a");
      assert.equal(a.beginReprocess(ID_DONE, "a", T0 + DAY), false);
    } finally {
      a.close();
      b.close();
    }
  });
});

test("resolve closes an open delivery after confirmation and records the operator", async () => {
  await withDatabase(async (path) => {
    seed(path);
    const unconfirmed = harness(path, { env: OPERATOR });
    assert.equal(await runDeliveryCli(["resolve", ID_UNKNOWN], unconfirmed.deps), 2);
    const noOperator = harness(path);
    assert.equal(await runDeliveryCli(["resolve", ID_UNKNOWN, "--confirm", ID_UNKNOWN], noOperator.deps), 2);
    assert.equal(inspect(path, ID_UNKNOWN)?.outcome, "unknown");
    const ok = harness(path, { env: OPERATOR });
    assert.equal(await runDeliveryCli(["resolve", ID_UNKNOWN, "--confirm", ID_UNKNOWN], ok.deps), 0);
    const record = inspect(path, ID_UNKNOWN);
    assert.equal(record?.outcome, "completed");
    assert.equal(record?.resolvedBy, "synthetic-operator");
    assert.equal(await runDeliveryCli(["resolve", ID_DONE, "--confirm", ID_DONE], ok.deps), 1);
    assert.equal(ok.opened(), 0);
  });
});

test("purge is a dry run by default and deletes only with --apply --confirm purge", async () => {
  await withDatabase(async (path) => {
    seed(path);
    const store = new GitHubDeliveryStore(path);
    store.claim("aaaaaaaa-0000-4000-8000-000000000004", "ping", PAYLOAD(), T0 + 20 * DAY);
    store.close();
    const at = T0 + 30 * DAY;

    const dry = harness(path, { now: at });
    assert.equal(await runDeliveryCli(["purge"], dry.deps), 0);
    assert.match(dry.out[0]!, /^삭제 예정 \(dry-run, 변경 없음\): 3건 · completed 1 · unknown 1 · pending 1 · /);
    assert.equal(inspect(path, ID_DONE)?.outcome, "completed");

    const narrower = harness(path, { now: at });
    assert.equal(await runDeliveryCli(["purge", "--days", "10"], narrower.deps), 0);
    assert.match(narrower.out[0]!, /: 4건 · /);
    assert.equal(await runDeliveryCli(["purge", "--days", "3"], narrower.deps), 2);
    assert.equal(await runDeliveryCli(["purge", "--days", "x"], narrower.deps), 2);

    const unconfirmed = harness(path, { now: at, env: OPERATOR });
    assert.equal(await runDeliveryCli(["purge", "--apply"], unconfirmed.deps), 2);
    const noOperator = harness(path, { now: at });
    assert.equal(await runDeliveryCli(["purge", "--apply", "--confirm", "purge"], noOperator.deps), 2);
    assert.equal(inspect(path, ID_DONE)?.outcome, "completed");

    const apply = harness(path, { now: at, env: OPERATOR });
    assert.equal(await runDeliveryCli(["purge", "--apply", "--confirm", "purge"], apply.deps), 0);
    assert.match(apply.out[0]!, /^삭제함: 3건 · /);
    assert.equal(inspect(path, ID_DONE), null);
    assert.equal(inspect(path, ID_UNKNOWN), null);
    assert.equal(inspect(path, "aaaaaaaa-0000-4000-8000-000000000004")?.outcome, "pending");

    const badEnv = harness(path, { env: { GITHUB_DELIVERY_RETENTION_DAYS: "1" } });
    assert.equal(await runDeliveryCli(["list"], badEnv.deps), 2);
    assert.equal(await runDeliveryCli([], badEnv.deps), 2);
    assert.equal(await runDeliveryCli(["frobnicate"], harness(path).deps), 2);
  });
});

test("configured retention also bounds the automatic purge on claim", () => {
  const store = new GitHubDeliveryStore(":memory:", { retentionMs: deliveryRetentionMs(7) });
  try {
    store.claim("a", "ping", Buffer.from("{}"), T0);
    assert.equal(store.claim("a", "ping", Buffer.from("{}"), T0 + 7 * DAY - 1), "duplicate");
    assert.equal(store.claim("b", "ping", Buffer.from("{}"), T0 + 7 * DAY), "new");
    assert.equal(store.get("a"), null);
  } finally {
    store.close();
  }
});

test("server-recorded unknown delivery is reprocessed once and a GitHub redelivery stays a duplicate", async () => {
  await withDatabase(async (path) => {
    const secret = "synthetic-webhook-secret";
    const live: unknown[] = [];
    const server = startIntegrationHttpServer({} as Client, {
      host: "127.0.0.1",
      port: 0,
      githubSecret: secret,
      deliveryDatabase: path,
      dispatchGitHub: async (_event, payload) => {
        live.push(payload);
        throw new Error("synthetic unknown outcome");
      },
    });
    try {
      await once(server, "listening");
      const address = server.address();
      assert(address && typeof address !== "string");
      const url = `http://127.0.0.1:${address.port}/github/events`;
      const body = PAYLOAD().toString();
      const send = async () => {
        const response = await fetch(url, { method: "POST", body, headers: {
          "x-github-event": "pull_request",
          "x-github-delivery": ID_UNKNOWN,
          "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
        } });
        await response.text();
        return response.status;
      };
      assert.equal(await send(), 202);
      for (let i = 0; i < 50 && inspect(path, ID_UNKNOWN)?.outcome !== "unknown"; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.equal(inspect(path, ID_UNKNOWN)?.outcome, "unknown");

      const list = harness(path, { now: Date.now() });
      assert.equal(await runDeliveryCli(["list"], list.deps), 0);
      assert.equal(list.out[0], "unknown 1건 · pending 0건 · 보존 30일");

      const reprocess = harness(path, { env: OPERATOR, now: Date.now() });
      assert.equal(await runDeliveryCli(["reprocess", ID_UNKNOWN, "--confirm", ID_UNKNOWN], reprocess.deps), 0);
      assert.equal(reprocess.dispatched.length, 1);
      assert.equal(inspect(path, ID_UNKNOWN)?.outcome, "completed");

      // A manual GitHub redelivery reuses the delivery id, so the server keeps treating it as a duplicate.
      assert.equal(await send(), 202);
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(live.length, 1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
