import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mobileCommandCatalog } from "../src/services/mobile-command-ledger.js";

interface ContractCommand {
  name: string;
  inputSchema: { type?: string; required?: string[]; properties?: Record<string, Record<string, unknown>> };
  scopes: string[];
  confirmation: string;
  availability: string;
}

const catalog = JSON.parse(readFileSync(new URL("../../../contracts/v1/commands/catalog.json", import.meta.url), "utf8")) as {
  schemaVersion: number;
  commands: ContractCommand[];
};

const samples: Record<string, unknown> = {
  "company.status": {}, "factory.status": {}, "team.tasks": { projectId: "project-1" },
  "review.results": { taskId: "task-1" }, "opportunity.search": {},
  "task.resume": { taskId: "task-1", version: 4 }, "task.stop": { taskId: "task-1", version: 4 },
  "factory.pause": {},
};
const newlyPlanned = new Set(["factory.status", "review.results", "factory.pause", "task.resume", "task.stop"]);

test("mobile ledger policy and payloads stay in sync with the common command contract", () => {
  for (const [name, definition] of Object.entries(mobileCommandCatalog)) {
    const contract = catalog.commands.find((command) => command.name === name);
    assert.ok(contract, `common command missing: ${name}`);
    assert.equal(definition.version, catalog.schemaVersion, `${name} schema version`);
    assert.equal(definition.scope, contract.scopes[0], `${name} scope`);
    assert.equal(definition.requiresConfirmation, contract.confirmation === "required", `${name} confirmation`);
    if (newlyPlanned.has(name)) assert.equal(contract.availability, "planned", `${name} must stay marked planned until execution is connected`);
    assert.equal(definition.payload.safeParse(samples[name]).success, true, `${name} valid payload`);
    assert.equal(definition.payload.safeParse({ ...samples[name] as object, unexpected: true }).success, false, `${name} rejects unknown input`);
    for (const required of contract.inputSchema.required ?? []) {
      const incomplete = { ...samples[name] as Record<string, unknown> };
      delete incomplete[required];
      assert.equal(definition.payload.safeParse(incomplete).success, false, `${name} requires ${required}`);
    }
  }
});
