import assert from "node:assert/strict";
import test from "node:test";
import { buildDualBotCommandRegistrationPlan } from "../src/services/dual-bot-command-registration.js";

const standardCommands = [{ name: "project" }];
const debateCommand = { name: "debate" };
const iseol = { token: "iseol-token", applicationId: "100000000000000001" };
const guinyoon = { token: "guinyoon-token", applicationId: "100000000000000002" };

test("disabled registration plan neither requires nor includes the second bot", () => {
  assert.deepEqual(buildDualBotCommandRegistrationPlan({
    enabled: false,
    iseol,
    standardCommands,
    debateCommand,
  }), [{ role: "iseol", token: iseol.token, applicationId: iseol.applicationId, commands: standardCommands }]);
});

test("enabled plan adds the debate command to exactly two distinct bot applications", () => {
  assert.deepEqual(buildDualBotCommandRegistrationPlan({
    enabled: true,
    iseol,
    guinyoon,
    standardCommands,
    debateCommand,
  }), [
    { role: "iseol", token: iseol.token, applicationId: iseol.applicationId, commands: [...standardCommands, debateCommand] },
    { role: "guinyoon", token: guinyoon.token, applicationId: guinyoon.applicationId, commands: [debateCommand] },
  ]);
});

test("enabled registration rejects a shared token or application before returning any plan", () => {
  assert.throws(() => buildDualBotCommandRegistrationPlan({
    enabled: true,
    iseol,
    guinyoon: { ...guinyoon, token: iseol.token },
    standardCommands,
    debateCommand,
  }), /two_distinct_debate_applications_required/);
  assert.throws(() => buildDualBotCommandRegistrationPlan({
    enabled: true,
    iseol,
    guinyoon: { ...guinyoon, applicationId: iseol.applicationId },
    standardCommands,
    debateCommand,
  }), /two_distinct_debate_applications_required/);
});
