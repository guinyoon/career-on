import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createLocalCodexExecutor, createLocalCodexResponder, parseCodexWorkspaceAllowlist, runLocalCodexCli } from "../src/services/codex-executor/local-cli.js";

const testPlanningBrief = { sourcePath: "C:\\Users\\owner\\Downloads\\기획-v4.1.zip", master: "# 기획.md v4.1\nmandatory planning rules", lite: "# 기획-lite.md v4.1\nshort rules" };
const readTestBrief = async () => testPlanningBrief;

test("workspace allowlist accepts only named absolute existing directories", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-workspace-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, "repo"));
  const allowed = parseCodexWorkspaceAllowlist(JSON.stringify({ "career-on": join(directory, "repo") }));
  assert.deepEqual(Object.keys(allowed), ["career-on"]);
  assert.throws(() => parseCodexWorkspaceAllowlist(JSON.stringify({ "../escape": directory })), /invalid_workspace_id/u);
  assert.throws(() => parseCodexWorkspaceAllowlist(JSON.stringify({ "career-on": join(directory, "missing") })), /workspace_directory_missing/u);
  assert.throws(() => parseCodexWorkspaceAllowlist("[]"), /invalid_workspace_allowlist/u);
});

test("local Codex executor scopes the prompt and uses an allowlisted cwd without a shell", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-executor-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const workspace = join(directory, "repo");
  mkdirSync(workspace);
  const calls: unknown[] = [];
  const executor = createLocalCodexExecutor({
    workspaceRoots: { "career-on": workspace },
    readBrief: readTestBrief,
    runCodex: async (input) => { calls.push(input); input.onProgress("codex:turn.started"); return "Implemented safely."; },
  });
  const logged: string[] = [];
  const result = await executor.execute({
    job: { id: "job-1", subject: "owner", idempotencyKey: "request-0001", workspaceId: "career-on", action: "implement", task: "Add a tiny example." },
    signal: new AbortController().signal,
    log: (line) => logged.push(line),
  });
  assert.equal(calls.length, 1);
  assert.equal((calls[0] as { cwd: string }).cwd, workspace);
  assert.match((calls[0] as { prompt: string }).prompt, /Never commit, push, create a pull request, deploy/u);
  assert.match((calls[0] as { prompt: string }).prompt, /Add a tiny example/u);
  assert.match((calls[0] as { prompt: string }).prompt, /mandatory planning rules/u);
  assert.match((calls[0] as { prompt: string }).prompt, /short rules/u);
  assert.equal((calls[0] as { sandbox: string }).sandbox, "workspace-write");
  assert.deepEqual(logged, ["codex:turn.started"]);
  assert.deepEqual(result, { summary: "Implemented safely." });
});

test("review jobs are read-only and unlisted workspaces fail before Codex starts", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-review-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const workspace = join(directory, "repo");
  mkdirSync(workspace);
  const calls: unknown[] = [];
  const executor = createLocalCodexExecutor({
    workspaceRoots: { "career-on": workspace },
    readBrief: readTestBrief,
    runCodex: async (input) => { calls.push(input); return "Reviewed."; },
  });
  const base = {
    id: "job-1", subject: "owner", idempotencyKey: "request-0001", workspaceId: "career-on",
    task: "Review this patch.",
  };
  await executor.execute({ job: { ...base, action: "review" }, signal: new AbortController().signal, log: () => undefined });
  assert.equal((calls[0] as { sandbox: string }).sandbox, "read-only");
  await assert.rejects(executor.execute({
    job: { ...base, workspaceId: "other", action: "implement" }, signal: new AbortController().signal, log: () => undefined,
  }), /workspace_not_allowlisted/u);
  assert.equal(calls.length, 1);
});

test("/model Codex responder is read-only and uses only its explicit allowlisted workspace", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-model-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const workspace = join(directory, "repo");
  mkdirSync(workspace);
  let seen: unknown;
  const respond = createLocalCodexResponder({
    workspaceRoots: { "career-on": workspace }, workspaceId: "career-on", readBrief: readTestBrief,
    runCodex: async (input) => { seen = input; return "Codex response."; },
  });
  const answer = await respond({
    bot: "iseol", userId: "owner-1", requestId: "request-0001", content: "Explain this code.",
    signal: new AbortController().signal,
  });
  assert.equal(answer, "Codex response.");
  assert.equal((seen as { sandbox: string }).sandbox, "read-only");
  assert.equal((seen as { cwd: string }).cwd, workspace);
  assert.match((seen as { prompt: string }).prompt, /Explain this code\./u);
  assert.match((seen as { prompt: string }).prompt, /mandatory planning rules/u);
});

test("Codex fails closed if the mandatory planning guide cannot be read", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-missing-plan-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  let started = false;
  const executor = createLocalCodexExecutor({
    workspaceRoots: { "career-on": directory },
    readBrief: async () => { throw new Error("planning_brief_not_found"); },
    runCodex: async () => { started = true; return "must not run"; },
  });
  await assert.rejects(executor.execute({
    job: { id: "job-1", subject: "owner", idempotencyKey: "request-0001", workspaceId: "career-on", action: "review", task: "Review." },
    signal: new AbortController().signal, log: () => undefined,
  }), /planning_brief_not_found/u);
  assert.equal(started, false);
});

test("local Codex CLI reports its own per-run token usage when JSONL provides it", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "codex-usage-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const cli = join(directory, "fake-codex.js");
  writeFileSync(cli, [
    'console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text:"Checked."}}));',
    'console.log(JSON.stringify({type:"turn.completed",usage:{input_tokens:1200,cached_input_tokens:900,output_tokens:80,reasoning_output_tokens:20}}));',
  ].join("\n"));
  const result = await runLocalCodexCli({
    cwd: directory, prompt: "review", sandbox: "read-only", cliJsPath: cli,
    signal: new AbortController().signal, onProgress: () => undefined,
  });
  assert.match(result, /Checked\./u);
  assert.ok(result.indexOf("Token usage") < result.indexOf("Checked."), "usage appears before the clipped task summary");
  assert.match(result, /input 1200 · output 80 · cached input 900 · reasoning output 20/u);
  assert.match(result, /Account remaining quota is not exposed/u);
});
