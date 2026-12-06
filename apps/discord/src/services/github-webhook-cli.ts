// P1-L operator CLI for GitHub webhook deliveries in unknown/pending state.
// Run on the bot host against the bot's delivery database. Read-only unless a command is confirmed.
// It never calls GitHub's redelivery API; reprocess runs the bot's own local handler once.
import "dotenv/config";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { GitHubDeliveryStore } from "./github-webhook.js";
import { runDeliveryCli, type DeliveryDispatcher } from "./github-webhook-operations.js";

async function openDiscordDispatcher(): Promise<DeliveryDispatcher> {
  const { Client, Events, GatewayIntentBits } = await import("discord.js");
  const { config } = await import("../config.js");
  const { dispatchGitHubAutomation } = await import("./webhook-server.js");
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  const ready = new Promise<void>((resolve) => client.once(Events.ClientReady, () => resolve()));
  await client.login(config.discordToken);
  await ready;
  return {
    dispatch: (event, payload) => dispatchGitHubAutomation(client, event, payload),
    close: () => client.destroy(),
  };
}

const code = await runDeliveryCli(process.argv.slice(2), {
  openStore: (path, retentionMs) => {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    return new GitHubDeliveryStore(path, { retentionMs });
  },
  openDispatcher: openDiscordDispatcher,
});
process.exitCode = code;
