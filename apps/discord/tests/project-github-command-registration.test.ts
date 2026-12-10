import assert from "node:assert/strict";
import test from "node:test";
import { projectCommand } from "../src/commands/project.js";

test("project command exposes read-only review and separate issue/PR draft actions", () => {
  const json = projectCommand.toJSON();
  assert.equal(json.name, "project");
  const actions = (json.options ?? []).filter((option) => option.type === 1);
  const names = actions.map((option) => option.name);
  assert.ok(names.includes("github-review"));
  assert.ok(names.includes("issue-draft"));
  assert.ok(names.includes("pull-request-draft"));
  assert.equal(json.default_member_permissions, "16");

  const pr = actions.find((option) => option.name === "pull-request-draft");
  assert.ok(pr);
  const required = (pr.options ?? []).filter((option) => option.required).map((option) => option.name);
  assert.deepEqual(required, ["workflow", "repository", "head", "base", "title", "body"]);
});
