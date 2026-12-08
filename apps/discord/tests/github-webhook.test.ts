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
  shouldReviewPullRequestAction,
  verifyGitHubSignature,
} from "../src/services/github-webhook.js";
import { resolveWebhookHost, startIntegrationHttpServer } from "../src/services/webhook-server.js";
import { createBearerTokenResolver } from "../src/services/mobile-command-api.js";
import { MobileCommandLedger, type CommandPrincipal } from "../src/services/mobile-command-ledger.js";
import {
  buildAutomationWebhookUrl,
  discordGitHubWebhookTarget,
  findExistingWebhookId,
} from "../src/services/github.js";

test("github webhook signature verification uses sha256 hmac", () => {
  const body = Buffer.from('{"ok":true}');
  const signature = `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}`;
  assert.equal(verifyGitHubSignature("secret", body, signature), true);
  assert.equal(verifyGitHubSignature("wrong", body, signature), false);
});

test("signed delivery is claimed once, including after a process restart", async () => {
  const folder = await mkdtemp(join(tmpdir(), "iseol-delivery-"));
  const secret = "synthetic-webhook-secret";
  const delivery = "d95f8c0c-0101-0101-0101-aaaaaaaaaaaa";
  const failedDelivery = "d95f8c0c-0101-0101-0101-bbbbbbbbbbbb";
  const path = join(folder, "deliveries.sqlite");
  const dispatched: unknown[] = [];
  let server: ReturnType<typeof startIntegrationHttpServer> | undefined;
  async function start(): Promise<string> {
    server = startIntegrationHttpServer({} as Client, {
      host: "127.0.0.1",
      port: 0,
      githubSecret: secret,
      deliveryDatabase: path,
      dispatchGitHub: async (_event, payload) => {
        dispatched.push(payload);
        if ((payload as { fail?: boolean })?.fail) throw new Error("synthetic dispatch failure");
      },
    });
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    assert.equal(address.address, "127.0.0.1");
    return `http://127.0.0.1:${address.port}/github/events`;
  }
  async function stop(): Promise<void> {
    const listening = server;
    server = undefined;
    if (listening?.listening) await new Promise<void>((resolve) => listening.close(() => resolve()));
  }
  async function send(url: string, body: string, signingKey = secret, deliveryId = delivery): Promise<number> {
    const signature = createHmac("sha256", signingKey).update(body).digest("hex");
    const response = await fetch(url, { method: "POST", body, headers: {
      "x-github-event": "ping",
      "x-github-delivery": deliveryId,
      "x-hub-signature-256": `sha256=${signature}`,
    } });
    await response.text();
    return response.status;
  }
  try {
    const url = await start();
    assert.equal(await send(url, '{"attempt":1}', "wrong-key"), 401);
    assert.equal(await send(url, '{"attempt":1}', secret, "unknown-id"), 400);
    assert.deepEqual(await Promise.all([send(url, '{"attempt":1}'), send(url, '{"attempt":1}')]), [202, 202]);
    assert.equal(await send(url, '{"attempt":2}'), 409);
    assert.equal(await send(url, '{"fail":true}', secret, failedDelivery), 202);
    await stop();
    const reopened = await start();
    assert.equal(await send(reopened, '{"attempt":1}'), 202);
    assert.equal(await send(reopened, '{"fail":true}', secret, failedDelivery), 202);
    assert.deepEqual(dispatched, [{ attempt: 1 }, { fail: true }]);
    const audit = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(audit.prepare("SELECT outcome FROM github_delivery WHERE id = ?").get(delivery)?.outcome, "completed");
      assert.equal(audit.prepare("SELECT outcome FROM github_delivery WHERE id = ?").get(failedDelivery)?.outcome, "unknown");
    } finally {
      audit.close();
    }
  } finally {
    await stop();
    await rm(folder, { recursive: true, force: true });
  }
});

test("integration http server binds to loopback unless WEBHOOK_HOST is set", async () => {
  assert.equal(resolveWebhookHost({}), "127.0.0.1");
  assert.equal(resolveWebhookHost({ WEBHOOK_HOST: "  " }), "127.0.0.1");
  assert.equal(resolveWebhookHost({ WEBHOOK_HOST: " 0.0.0.0 " }), "0.0.0.0");

  const previous = process.env.WEBHOOK_HOST;
  delete process.env.WEBHOOK_HOST;
  const server = startIntegrationHttpServer({} as Client, { port: 0, githubSecret: "" });
  try {
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    assert.equal(address.address, "127.0.0.1");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (previous === undefined) delete process.env.WEBHOOK_HOST;
    else process.env.WEBHOOK_HOST = previous;
  }
});

test("integration server leaves mobile operations closed unless an authenticated API is explicitly injected", async () => {
  const disabled = startIntegrationHttpServer({} as Client, { host: "127.0.0.1", port: 0, githubSecret: "" });
  try {
    await once(disabled, "listening");
    const address = disabled.address();
    assert(address && typeof address !== "string");
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/v1/mobile/commands`)).status, 404);
  } finally {
    await new Promise<void>((resolve) => disabled.close(() => resolve()));
  }

  const ledger = new MobileCommandLedger(":memory:");
  const principal: CommandPrincipal = { subject: "founder-test", source: "portal", scopes: ["factory:read"] };
  const server = startIntegrationHttpServer({} as Client, {
    host: "127.0.0.1", port: 0, githubSecret: "",
    mobileApi: {
      ledger,
      resolvePrincipal: createBearerTokenResolver([{ token: "synthetic-owner", value: principal }]),
      resolveWorker: createBearerTokenResolver([{ token: "synthetic-pc", value: { workerId: "pc-test" } }]),
    },
  });
  try {
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    assert.equal(address.address, "127.0.0.1");
    const baseUrl = `http://127.0.0.1:${address.port}`;
    assert.equal((await fetch(`${baseUrl}/v1/mobile/workers/pc-test`)).status, 401);
    const status = await fetch(`${baseUrl}/v1/mobile/workers/pc-test`, { headers: { authorization: "Bearer synthetic-owner" } });
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), { online: false });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    ledger.close();
  }
});

test("delivery store forgets every record after the retention window", () => {
  const store = new GitHubDeliveryStore(":memory:");
  try {
    const body = Buffer.from("{}");
    const t0 = 1_000_000;
    assert.equal(store.claim("a", "ping", body, t0), "new");
    assert.equal(store.claim("b", "ping", body, t0), "new");
    store.finish("a", "completed");
    store.finish("b", "unknown");
    assert.equal(store.claim("a", "ping", body, t0 + DELIVERY_RETENTION_MS - 1), "duplicate");
    assert.equal(store.claim("b", "ping", body, t0 + DELIVERY_RETENTION_MS - 1), "duplicate");
    // After the window both rows (completed and unknown) are purged, so storage stays bounded.
    assert.equal(store.claim("c", "ping", body, t0 + DELIVERY_RETENTION_MS), "new");
    assert.equal(store.claim("a", "ping", body, t0 + DELIVERY_RETENTION_MS), "new");
    assert.equal(store.claim("b", "ping", Buffer.from("{\"x\":1}"), t0 + DELIVERY_RETENTION_MS), "new");
  } finally {
    store.close();
  }
});

test("only opened reopened and synchronize pull request actions trigger review", () => {
  assert.equal(shouldReviewPullRequestAction("opened"), true);
  assert.equal(shouldReviewPullRequestAction("reopened"), true);
  assert.equal(shouldReviewPullRequestAction("synchronize"), true);
  assert.equal(shouldReviewPullRequestAction("closed"), false);
});

test("automation webhook url targets the signed github events endpoint", () => {
  assert.equal(buildAutomationWebhookUrl("https://iseol.example.com/"), "https://iseol.example.com/github/events");
});

test("discord github webhook target is stable and existing target is reused", () => {
  const target = discordGitHubWebhookTarget("https://discord.com/api/webhooks/1/token/");
  assert.equal(target, "https://discord.com/api/webhooks/1/token/github");
  assert.equal(findExistingWebhookId([
    { id: 10, url: "https://example.com/hook" },
    { id: 11, url: target },
  ], target), 11);
  assert.equal(findExistingWebhookId([{ id: 12, url: "https://example.com/hook" }], target), null);
});
