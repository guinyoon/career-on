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
  "company.status": {}, "factory.status": {},
  "team.tasks": { projectId: "project-1", cursor: "next_page_1", limit: 20, status: "in_progress" },
  "review.results": { taskId: "task-1" },
  "opportunity.search": { state: "open", cursor: "next_page_1", limit: 20, kind: "sw_contest", since: "2026-12-08T00:00:00.000Z" },
  "task.resume": { taskId: "task-1", version: 4 }, "task.stop": { taskId: "task-1", version: 4 },
  "factory.pause": {},
};
const newlyPlanned = new Set(["factory.status", "review.results", "factory.pause", "task.resume", "task.stop"]);
const mobileCommands = ["company.status", "factory.status", "team.tasks", "review.results", "opportunity.search", "task.resume", "task.stop", "factory.pause"];

test("mobile ledger policy and payloads stay in sync with the common command contract", () => {
  assert.deepEqual(Object.keys(mobileCommandCatalog).sort(), [...mobileCommands].sort(), "mobile ledger command coverage");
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
    for (const [field, fieldSchema] of Object.entries(contract.inputSchema.properties ?? {})) {
      const value = (samples[name] as Record<string, unknown>)[field];
      if (value === undefined) continue;
      const invalid = typeof value === "string" ? 123 : "invalid";
      assert.equal(definition.payload.safeParse({ ...samples[name] as object, [field]: invalid }).success, false, `${name}.${field} rejects wrong type`);
      if (Array.isArray(fieldSchema.enum)) {
        assert.equal(definition.payload.safeParse({ ...samples[name] as object, [field]: "not-in-enum" }).success, false, `${name}.${field} follows enum`);
      }
    }
  }
});
