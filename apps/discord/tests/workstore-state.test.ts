// P1-K2: the bot reads projects and tasks from the Enterprise database only behind ISEOL_STATE_SOURCE=workstore.
// Synthetic fixture (test-support/discord-state-fixture.mjs) and a temp Enterprise database only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";

const originalCwd = process.cwd();
const workDir = realpathSync.native(mkdtempSync(join(tmpdir(), "p1k2-workstore-state-")));
// projects.ts and project-task.ts resolve data/ from the working directory when they load.
process.chdir(workDir);
const SOURCE_VARS = ["ISEOL_STATE_SOURCE", "ISEOL_WORKSTORE_DB", "ISEOL_WORKSTORE_WORKSPACE"] as const;
for (const name of SOURCE_VARS) delete process.env[name];

const fixtureModule: any = await import("../../../test-support/discord-state-fixture.mjs");
const { Store }: any = await import("../../../src/store.mjs");
const discordState: any = await import("../../../src/discord-state.mjs");
const projects = await import("../src/services/projects.js");
const tasks = await import("../src/services/project-task.js");
const state = await import("../src/storage/workstore-state.js");

const fixture = fixtureModule.discordStateFixture();
fixtureModule.writeDiscordStateFixture(join(workDir, "data"), fixture);
const root = join(workDir, "enterprise");
new Store(root, { initialize: true }).close();
mkdirSync(join(root, "backups"));
const database = join(root, "enterprise.sqlite");
const target = { workspace: "W", installationId: "iseol-main" };

function migrate(fn: "applyDiscordStateMigration" | "rollbackDiscordStateMigration"): any {
  const db = new DatabaseSync(database);
  try {
    return fn === "applyDiscordStateMigration"
      ? discordState.applyDiscordStateMigration(db, discordState.readDiscordStateSource(join(workDir, "data")), { ...target, at: "2026-12-05T00:00:00.000Z" })
      : discordState.rollbackDiscordStateMigration(db, target);
  } finally {
    db.close();
  }
}
function useWorkStore(): void {
  process.env.ISEOL_STATE_SOURCE = "workstore";
  process.env.ISEOL_WORKSTORE_DB = database;
  process.env.ISEOL_WORKSTORE_WORKSPACE = "W";
}
function useJson(): void {
  for (const name of SOURCE_VARS) delete process.env[name];
}
const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
const jsonBytes = () => ["projects.json", "project-tasks.json"].map((name) => readFileSync(join(workDir, "data", name), "utf8"));

test.after(() => {
  useJson();
  process.chdir(originalCwd);
  rmSync(workDir, { recursive: true, force: true });
});

test("source flag defaults to JSON and rejects incomplete workstore settings", () => {
  assert.deepEqual(state.stateSourceConfig({}), { source: "json" });
  assert.deepEqual(state.stateSourceConfig({ ISEOL_STATE_SOURCE: "json" }), { source: "json" });
  assert.throws(() => state.stateSourceConfig({ ISEOL_STATE_SOURCE: "sqlite" }), /json 또는 workstore/);
  assert.throws(() => state.stateSourceConfig({ ISEOL_STATE_SOURCE: "workstore", ISEOL_WORKSTORE_DB: database }), /ISEOL_WORKSTORE_WORKSPACE/);
  assert.deepEqual(state.stateSourceConfig({ ISEOL_STATE_SOURCE: "workstore", ISEOL_WORKSTORE_DB: database, ISEOL_WORKSTORE_WORKSPACE: "W" }), { source: "workstore", database, workspace: "W" });
});

test("default JSON mode is unchanged: reads the files even after the migration", async () => {
  useJson();
  assert.equal(migrate("applyDiscordStateMigration").status, "migrated_and_verified");
  assert.deepEqual(await projects.listProjects(), fixture["projects.json"]);
  assert.deepEqual(await tasks.findProjectTask("0a0b0c0d0e0f"), fixture["project-tasks.json"][0]);
});

test("workstore mode returns the same projects and tasks, Discord fields merged from the JSON files", async () => {
  useWorkStore();
  assert.deepEqual(byId(await projects.listProjects()), byId(fixture["projects.json"]));
  assert.deepEqual((await projects.findProject("a1b2c3d4e5f6"))?.figmaKnownCommentIds, ["c-1", "c-2"]);
  assert.equal((await projects.findProjectByName("900000000000000002", "Synthetic Beta"))?.frontendHookId, 301);
  assert.deepEqual(byId(await tasks.listProjectTasks("900000000000000001", "a1b2c3d4e5f6")), [fixture["project-tasks.json"][0]]);
  assert.deepEqual(await tasks.findProjectTask("1a1b1c1d1e1f"), fixture["project-tasks.json"][1]);
});

test("workstore mode is read-only for the migrated files; the JSON files stay byte-identical", async () => {
  useWorkStore();
  const before = jsonBytes();
  await assert.rejects(() => projects.updateProject("a1b2c3d4e5f6", { name: "changed" }), state.WorkStoreReadOnlyError);
  await assert.rejects(() => tasks.updateProjectTask("0a0b0c0d0e0f", { status: "completed" }), state.WorkStoreReadOnlyError);
  assert.deepEqual(jsonBytes(), before);
});

test("after rollback workstore mode shows no migrated state and JSON mode still has everything", async () => {
  assert.equal(migrate("rollbackDiscordStateMigration").status, "rolled_back");
  useWorkStore();
  assert.deepEqual(await projects.listProjects(), []);
  assert.equal(await tasks.findProjectTask("0a0b0c0d0e0f"), null);
  useJson();
  assert.deepEqual(await projects.listProjects(), fixture["projects.json"]);
});
