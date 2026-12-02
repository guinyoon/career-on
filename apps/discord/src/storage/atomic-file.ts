import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/**
 * Safe writes for the `data/*.json` state files.
 *
 * - Atomic: the content goes to a unique temp file next to the target, is fsynced, and then
 *   renamed over the target. A crash leaves either the old file or the new file, never a torn one.
 * - Serialized: writes to the same path inside this process run one at a time (per-file lock).
 *   `updateJsonFile` also runs the read-modify-write under that lock so concurrent updates in
 *   this process do not overwrite each other.
 *
 * The lock is in-process only. It does not protect against a second process writing the same file.
 */

export type AtomicWriteOptions = {
  /** File mode for the new file (POSIX only; ignored on Windows). Default 0o644. */
  mode?: number;
};

const tails = new Map<string, Promise<void>>();
const held = new AsyncLocalStorage<ReadonlySet<string>>();

function lockKey(path: string): string {
  const absolute = resolve(path);
  return process.platform === "win32" ? absolute.toLowerCase() : absolute;
}

/**
 * Runs `fn` while holding the in-process lock for `path`. Calls for the same path run in order.
 * Re-entrant: a nested call for the same path inside `fn` runs directly instead of deadlocking.
 */
export async function withFileLock<T>(path: string, fn: () => Promise<T>): Promise<T> {
  const key = lockKey(path);
  const current = held.getStore();
  if (current?.has(key)) return fn();

  const previous = tails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolveRelease) => {
    release = resolveRelease;
  });
  const tail = previous.then(() => mine);
  tails.set(key, tail);

  await previous;
  try {
    const next = new Set(current ?? []);
    next.add(key);
    return await held.run(next, fn);
  } finally {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  }
}

const RENAME_RETRY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);

async function renameWithRetry(from: string, to: string): Promise<void> {
  // Windows can refuse to replace a file that another handle (antivirus, indexer) has open for a moment.
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error: any) {
      if (attempt >= 5 || !RENAME_RETRY_CODES.has(error?.code)) throw error;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 20 * (attempt + 1)));
    }
  }
}

async function fsyncDirectory(dir: string): Promise<void> {
  if (process.platform === "win32") return; // Directories cannot be opened for fsync on Windows.
  try {
    const handle = await open(dir, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Best effort: some file systems do not support fsync on directories.
  }
}

async function writeUnlocked(path: string, data: string | Uint8Array, options: AtomicWriteOptions): Promise<void> {
  const target = resolve(path);
  const dir = dirname(target);
  await mkdir(dir, { recursive: true });
  const temp = `${target}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const handle = await open(temp, "wx", options.mode ?? 0o644);
  try {
    try {
      await handle.writeFile(data, typeof data === "string" ? "utf8" : undefined);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
  await fsyncDirectory(dir);
}

/** Atomically replaces `path` with `data`. Writes to the same path are serialized. */
export async function writeFileAtomic(path: string, data: string | Uint8Array, options: AtomicWriteOptions = {}): Promise<void> {
  await withFileLock(path, () => writeUnlocked(path, data, options));
}

/** Atomically writes `value` as pretty JSON (2-space indent, same format the state files already use). */
export async function writeJsonAtomic(path: string, value: unknown, options: AtomicWriteOptions = {}): Promise<void> {
  await writeFileAtomic(path, JSON.stringify(value, null, 2), options);
}

/** Reads JSON from `path`. Returns `fallback` when the file is missing or not valid JSON. */
export async function readJsonFile<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

/**
 * Read-modify-write under the per-file lock. `updater` gets the current value (or `fallback`) and
 * returns the next value plus a result. When `write` is false the file is left untouched.
 */
export async function updateJsonFile<T, R>(
  path: string,
  fallback: T,
  updater: (current: T) => { next: T; result: R; write?: boolean } | Promise<{ next: T; result: R; write?: boolean }>,
  options: AtomicWriteOptions = {},
): Promise<R> {
  return withFileLock(path, async () => {
    const current = await readJsonFile(path, fallback);
    const { next, result, write = true } = await updater(current);
    if (write) await writeUnlocked(path, JSON.stringify(next, null, 2), options);
    return result;
  });
}
