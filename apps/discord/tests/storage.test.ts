import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readJsonFile, updateJsonFile, withFileLock, writeFileAtomic, writeJsonAtomic } from "../src/storage/atomic-file.js";

async function tempDir(t: test.TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "iseol-storage-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("writeJsonAtomic creates parent directories, keeps the pretty JSON format and leaves no temp file", async (t) => {
  const dir = await tempDir(t);
  const file = join(dir, "nested", "state.json");
  await writeJsonAtomic(file, [{ id: "a" }]);
  assert.equal(await readFile(file, "utf8"), JSON.stringify([{ id: "a" }], null, 2));
  await writeJsonAtomic(file, [{ id: "b" }]);
  assert.deepEqual(await readJsonFile(file, []), [{ id: "b" }]);
  assert.deepEqual(await readdir(join(dir, "nested")), ["state.json"]);
});

test("readJsonFile falls back on missing or corrupt files", async (t) => {
  const dir = await tempDir(t);
  assert.deepEqual(await readJsonFile(join(dir, "missing.json"), { empty: true }), { empty: true });
  await writeFile(join(dir, "bad.json"), "{not json", "utf8");
  assert.deepEqual(await readJsonFile(join(dir, "bad.json"), []), []);
});

test("concurrent read-modify-write updates are serialized and none are lost", async (t) => {
  const dir = await tempDir(t);
  const file = join(dir, "counter.json");
  await Promise.all(Array.from({ length: 40 }, () =>
    updateJsonFile<{ count: number }, void>(file, { count: 0 }, async (current) => {
      await new Promise((resolve) => setImmediate(resolve));
      return { next: { count: current.count + 1 }, result: undefined };
    })));
  assert.deepEqual(await readJsonFile(file, { count: 0 }), { count: 40 });
  assert.deepEqual(await readdir(dir), ["counter.json"]);
});

test("concurrent writes to one file always leave complete JSON and no temp files", async (t) => {
  const dir = await tempDir(t);
  const file = join(dir, "state.json");
  const big = (n: number) => Array.from({ length: 500 }, (_, i) => ({ n, i, text: "x".repeat(50) }));
  await Promise.all(Array.from({ length: 20 }, (_, n) => writeJsonAtomic(file, big(n))));
  const parsed = JSON.parse(await readFile(file, "utf8")) as Array<{ n: number }>;
  assert.equal(parsed.length, 500);
  assert.ok(parsed.every((item) => item.n === parsed[0]!.n));
  assert.deepEqual(await readdir(dir), ["state.json"]);
});

test("updateJsonFile can skip the write", async (t) => {
  const dir = await tempDir(t);
  const file = join(dir, "state.json");
  const result = await updateJsonFile<string[], number>(file, [], (items) => ({ next: items, result: items.length, write: false }));
  assert.equal(result, 0);
  assert.deepEqual(await readdir(dir), []);
});

test("a failed write keeps the original file and removes the temp file", async (t) => {
  const dir = await tempDir(t);
  const target = join(dir, "occupied");
  await mkdir(target);
  await writeFile(join(target, "keep.txt"), "original", "utf8");
  await assert.rejects(writeFileAtomic(target, "new content"));
  assert.equal(await readFile(join(target, "keep.txt"), "utf8"), "original");
  assert.deepEqual(await readdir(dir), ["occupied"]);
});

test("the file lock is released after an error and is re-entrant", async (t) => {
  const dir = await tempDir(t);
  const file = join(dir, "state.json");
  await assert.rejects(withFileLock(file, async () => {
    throw new Error("boom");
  }), /boom/);

  const order: string[] = [];
  await withFileLock(file, async () => {
    order.push("outer");
    await writeJsonAtomic(file, { nested: true }); // would deadlock without re-entrancy
    order.push("inner-write");
  });
  assert.deepEqual(order, ["outer", "inner-write"]);
  assert.deepEqual(await readJsonFile(file, {}), { nested: true });
});

test("the lock orders callers for the same file", async (t) => {
  const dir = await tempDir(t);
  const file = join(dir, "state.json");
  const events: string[] = [];
  const first = withFileLock(file, async () => {
    events.push("first:start");
    await new Promise((resolve) => setTimeout(resolve, 20));
    events.push("first:end");
  });
  const second = withFileLock(file, async () => {
    events.push("second:start");
  });
  await Promise.all([first, second]);
  assert.deepEqual(events, ["first:start", "first:end", "second:start"]);
});
