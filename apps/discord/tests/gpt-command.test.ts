import assert from "node:assert/strict";
import test from "node:test";
import type { ChatInputCommandInteraction } from "discord.js";
import { GPTDiscordAdapter } from "../src/commands/gpt.js";
import type { ChatGPTProfileName } from "../src/services/chatgpt-plan.js";

function planInteraction(applicationId: string) {
  const replies: Array<Record<string, unknown>> = [];
  const interaction = {
    commandName: "gpt", applicationId, id: `request-${applicationId}`, user: { id: "owner" },
    options: {
      getSubcommand: () => "plan",
      getString: (name: string) => name === "request" ? "합성 기획 요청" : null,
    },
    reply: async (options: Record<string, unknown>) => { replies.push(options); },
    deferReply: async (options: Record<string, unknown>) => { replies.push(options); },
    editReply: async (content: string) => { replies.push({ content }); },
    followUp: async (options: Record<string, unknown>) => { replies.push(options); },
  };
  return { interaction: interaction as unknown as ChatInputCommandInteraction, replies };
}

test("/gpt plan selects the ChatGPT profile from the invoking Discord application's identity", async () => {
  const calls: ChatGPTProfileName[] = [];
  const client = {
    request: async ({ name }: { name: ChatGPTProfileName }) => {
      calls.push(name);
      return { model: { slug: "synthetic", display_name: "synthetic" }, text: "합성 결과" };
    },
  } as never;
  const adapter = new GPTDiscordAdapter(client, new Set(["owner"]), (interaction) =>
    interaction.applicationId === "iseol-app" ? "iseol" : interaction.applicationId === "guinyoon-app" ? "guinyoon" : undefined,
  );

  await adapter.handle(planInteraction("iseol-app").interaction);
  await adapter.handle(planInteraction("guinyoon-app").interaction);

  assert.deepEqual(calls, ["iseol", "guinyoon"]);
});

test("/gpt plan fails closed when the invoking Discord application has no profile mapping", async () => {
  let calls = 0;
  const client = { request: async () => { calls += 1; return { model: { slug: "x", display_name: "x" }, text: "unexpected" }; } } as never;
  const adapter = new GPTDiscordAdapter(client, new Set(["owner"]), () => undefined);
  const input = planInteraction("unknown-app");
  await adapter.handle(input.interaction);
  assert.equal(calls, 0);
  assert.match(String(input.replies.at(-1)?.content), /연결된 GPT 역할/u);
});
