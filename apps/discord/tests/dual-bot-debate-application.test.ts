import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { Events, type Client } from "discord.js";
import {
  DualBotDebateApplication,
  type DualBotDebateApplicationOptions,
} from "../src/services/dual-bot-debate-application.js";
import type { DebateAgent, DebateRole } from "../src/services/dual-bot-debate.js";

const botUserIds: Record<DebateRole, string> = { iseol: "iseol-account", guinyoon: "guinyoon-account" };

class FakeDiscordClient extends EventEmitter {
  user: { id: string } | null;

  constructor(userId: string | null) {
    super();
    this.user = userId ? { id: userId } : null;
  }
}

function createAgent(role: DebateRole, discordUserId: string): DebateAgent {
  return {
    role,
    discordUserId,
    route: { provider: "synthetic", model: "none", accountRef: `${role}-synthetic-account` },
    async generate() { throw new Error("unexpected_provider_call"); },
  };
}

function createApplication(
  iseolClient: FakeDiscordClient,
  guinyoonClient: FakeDiscordClient,
  clients: Record<DebateRole, Client> = {
    iseol: iseolClient as unknown as Client,
    guinyoon: guinyoonClient as unknown as Client,
  },
  ids: Record<DebateRole, string> = { ...botUserIds },
) {
  const directory = mkdtempSync(join(tmpdir(), "dual-bot-debate-application-"));
  try {
    const options: DualBotDebateApplicationOptions = {
      clients,
      botUserIds: ids,
      ownerIds: ["owner-account"],
      resolveOwner: (id) => id === "owner-account",
      agents: {
        iseol: createAgent("iseol", ids.iseol),
        guinyoon: createAgent("guinyoon", ids.guinyoon),
      },
      databasePaths: {
        debate: join(directory, "debate.sqlite"),
        inbox: join(directory, "inbox.sqlite"),
        publication: join(directory, "publication.sqlite"),
      },
    };
    const app = new DualBotDebateApplication(options);
    return {
      app,
      cleanup() {
        app.close();
        if (dirname(directory) !== tmpdir() || !basename(directory).startsWith("dual-bot-debate-application-")) {
          throw new Error("unexpected_debate_test_temp_path");
        }
        rmSync(directory, { recursive: true, force: true });
      },
    };
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

function assertNoDebateListeners(client: FakeDiscordClient): void {
  assert.equal(client.listenerCount(Events.InteractionCreate), 0);
  assert.equal(client.listenerCount(Events.MessageCreate), 0);
}

test("identity mismatch or unauthenticated client rejects start before attaching listeners", () => {
  for (const [role, label, invalidUserId] of [
    ["iseol", "mismatch", "wrong-account"],
    ["iseol", "unauthenticated", null],
    ["guinyoon", "mismatch", "wrong-account"],
    ["guinyoon", "unauthenticated", null],
  ] as const) {
    const iseol = new FakeDiscordClient(role === "iseol" ? invalidUserId : botUserIds.iseol);
    const guinyoon = new FakeDiscordClient(role === "guinyoon" ? invalidUserId : botUserIds.guinyoon);
    const { app, cleanup } = createApplication(iseol, guinyoon);
    try {
      assert.throws(() => app.start(), new RegExp(`debate_client_identity_mismatch:${role}`, "gu"), `${role} ${label}`);
      assert.equal(app.isStarted, false);
      assertNoDebateListeners(iseol);
      assertNoDebateListeners(guinyoon);
    } finally {
      cleanup();
    }
  }
});

test("identity change after start stops listeners and blocks publication", async () => {
  const iseol = new FakeDiscordClient(botUserIds.iseol);
  const guinyoon = new FakeDiscordClient(botUserIds.guinyoon);
  const { app, cleanup } = createApplication(iseol, guinyoon);

  try {
    app.start();
    assert.equal(iseol.listenerCount(Events.InteractionCreate), 1);
    assert.equal(iseol.listenerCount(Events.MessageCreate), 1);
    assert.equal(guinyoon.listenerCount(Events.InteractionCreate), 1);
    assert.equal(guinyoon.listenerCount(Events.MessageCreate), 1);
    guinyoon.user = { id: "changed-account" };
    await assert.rejects(app.publishNext("identity-change-test"), /debate_client_identity_mismatch:guinyoon/gu);
    assert.equal(app.isStarted, false);
    assertNoDebateListeners(iseol);
    assertNoDebateListeners(guinyoon);
  } finally {
    cleanup();
  }
});

test("mutating caller role mappings cannot replace the snapshotted clients or account IDs", () => {
  const iseol = new FakeDiscordClient(botUserIds.iseol);
  const guinyoon = new FakeDiscordClient(botUserIds.guinyoon);
  const replacementIseol = new FakeDiscordClient("replacement-iseol");
  const replacementGuinyoon = new FakeDiscordClient("replacement-guinyoon");
  const clients: Record<DebateRole, Client> = {
    iseol: iseol as unknown as Client,
    guinyoon: guinyoon as unknown as Client,
  };
  const ids = { ...botUserIds };
  const { app, cleanup } = createApplication(iseol, guinyoon, clients, ids);

  clients.iseol = replacementIseol as unknown as Client;
  clients.guinyoon = replacementGuinyoon as unknown as Client;
  ids.iseol = "replacement-iseol";
  ids.guinyoon = "replacement-guinyoon";

  try {
    app.start();
    assert.equal(iseol.listenerCount(Events.InteractionCreate), 1);
    assert.equal(iseol.listenerCount(Events.MessageCreate), 1);
    assert.equal(guinyoon.listenerCount(Events.InteractionCreate), 1);
    assert.equal(guinyoon.listenerCount(Events.MessageCreate), 1);
    assertNoDebateListeners(replacementIseol);
    assertNoDebateListeners(replacementGuinyoon);
  } finally {
    cleanup();
  }
});
