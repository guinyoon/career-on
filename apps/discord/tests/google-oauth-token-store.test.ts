import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConfig } from "../src/config.js";
import {
  GoogleOAuthTokenStore,
  GoogleTokenKeyError,
  decryptRefreshToken,
  encryptRefreshToken,
  initializeGoogleTokenStorage,
  keepPlaintextBackupRequested,
  parseGoogleTokenKey,
  type EncryptedTokenFile,
} from "../src/services/calendar/google-token-store.js";
import {
  assertLoopbackRedirectUri,
  checkLoopbackCallback,
  createLoopbackOAuthState,
} from "../src/services/calendar/oauth-loopback.js";
import { buildDoctorReport } from "../src/setup/doctor.js";

// Synthetic values only. Nothing here is a real Google token or key.
const TOKEN = "synthetic-refresh-token-1//abcDEF";
const syntheticKey = () => randomBytes(32).toString("base64");

async function fixture(t: test.TestContext, env: Record<string, string | undefined>) {
  const dir = await mkdtemp(join(tmpdir(), "iseol-google-token-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const encryptedPath = join(dir, "google-oauth.enc");
  const legacyPlaintextPath = join(dir, "google-oauth.json");
  return { dir, encryptedPath, legacyPlaintextPath, store: new GoogleOAuthTokenStore({ encryptedPath, legacyPlaintextPath, env }) };
}

test("GOOGLE_TOKEN_KEY must be base64 of exactly 32 bytes", () => {
  assert.equal(parseGoogleTokenKey(undefined), null);
  assert.equal(parseGoogleTokenKey("  "), null);
  assert.equal(parseGoogleTokenKey(syntheticKey())?.length, 32);
  assert.equal(parseGoogleTokenKey(randomBytes(32).toString("base64url"))?.length, 32);
  assert.throws(() => parseGoogleTokenKey(randomBytes(16).toString("base64")), GoogleTokenKeyError);
  assert.throws(() => parseGoogleTokenKey("not a key!"), GoogleTokenKeyError);
  const secret = randomBytes(16).toString("base64");
  assert.throws(() => parseGoogleTokenKey(secret), (error: Error) => !error.message.includes(secret));
});

test("AES-256-GCM round trip detects a wrong key and tampering", () => {
  const key = parseGoogleTokenKey(syntheticKey())!;
  const file = encryptRefreshToken(TOKEN, key);
  assert.equal(file.alg, "AES-256-GCM");
  assert.equal(decryptRefreshToken(file, key), TOKEN);
  assert.notEqual(encryptRefreshToken(TOKEN, key).iv, file.iv, "a fresh IV per encryption");
  assert.throws(() => decryptRefreshToken(file, parseGoogleTokenKey(syntheticKey())!));
  const tampered: EncryptedTokenFile = { ...file, ciphertext: Buffer.from(Buffer.from(file.ciphertext, "base64").map((b, i) => (i === 0 ? b ^ 1 : b))).toString("base64") };
  assert.throws(() => decryptRefreshToken(tampered, key));
});

test("saved token is encrypted at rest, readable with the key, and never written in plaintext", async (t) => {
  const { dir, encryptedPath, store } = await fixture(t, { GOOGLE_TOKEN_KEY: syntheticKey() });
  await store.saveRefreshToken(`  ${TOKEN}  `);
  const raw = await readFile(encryptedPath, "utf8");
  assert.doesNotMatch(raw, /synthetic-refresh-token/);
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ["alg", "ciphertext", "iv", "tag", "version"]);
  assert.deepEqual(await store.load(), { status: "ok", refreshToken: TOKEN, message: (await store.load()).message });
  assert.equal(store.loadSync().refreshToken, TOKEN);
  assert.deepEqual(await readdir(dir), ["google-oauth.enc"]);
  if (process.platform !== "win32") assert.equal((await stat(encryptedPath)).mode & 0o777, 0o600);
});

test("missing key disables the calendar token without throwing on read and refuses to save", async (t) => {
  const keyed = await fixture(t, { GOOGLE_TOKEN_KEY: syntheticKey() });
  await keyed.store.saveRefreshToken(TOKEN);
  const noKey = new GoogleOAuthTokenStore({ encryptedPath: keyed.encryptedPath, legacyPlaintextPath: keyed.legacyPlaintextPath, env: {} });
  const loaded = await noKey.load();
  assert.equal(loaded.status, "key_missing");
  assert.equal(loaded.refreshToken, "");
  assert.match(loaded.message, /GOOGLE_TOKEN_KEY/);
  assert.equal(noKey.keyReady(), false);
  assert.equal(noKey.loadSync().status, "key_missing");
  await assert.rejects(noKey.saveRefreshToken(TOKEN), GoogleTokenKeyError);

  const badKey = new GoogleOAuthTokenStore({ encryptedPath: keyed.encryptedPath, legacyPlaintextPath: keyed.legacyPlaintextPath, env: { GOOGLE_TOKEN_KEY: "short" } });
  assert.equal((await badKey.load()).status, "key_invalid");
  const wrongKey = new GoogleOAuthTokenStore({ encryptedPath: keyed.encryptedPath, legacyPlaintextPath: keyed.legacyPlaintextPath, env: { GOOGLE_TOKEN_KEY: syntheticKey() } });
  assert.equal((await wrongKey.load()).status, "decrypt_failed");
  assert.equal(await wrongKey.getRefreshToken(), "");
});

test("legacy plaintext file is never used as a token before migration", async (t) => {
  const { legacyPlaintextPath, store } = await fixture(t, { GOOGLE_TOKEN_KEY: syntheticKey() });
  await writeFile(legacyPlaintextPath, JSON.stringify({ refreshToken: TOKEN }), "utf8");
  assert.deepEqual([store.loadSync().status, store.loadSync().refreshToken], ["plaintext_pending", ""]);
  assert.equal(await store.getRefreshToken(), "");
});

test("migration encrypts the plaintext file and deletes it by default", async (t) => {
  const { dir, encryptedPath, legacyPlaintextPath, store } = await fixture(t, { GOOGLE_TOKEN_KEY: syntheticKey() });
  await writeFile(legacyPlaintextPath, JSON.stringify({ refreshToken: TOKEN }, null, 2), "utf8");
  assert.deepEqual(await store.migratePlaintext(), { status: "migrated" });
  assert.deepEqual(await readdir(dir), ["google-oauth.enc"]);
  assert.doesNotMatch(await readFile(encryptedPath, "utf8"), /synthetic-refresh-token/);
  assert.equal(await store.getRefreshToken(), TOKEN);
  assert.deepEqual(await store.migratePlaintext(), { status: "nothing_to_migrate" }, "one-time");
});

test("migration keeps a plaintext backup only when the operator opts in", async (t) => {
  const { dir, legacyPlaintextPath, store } = await fixture(t, { GOOGLE_TOKEN_KEY: syntheticKey() });
  await writeFile(legacyPlaintextPath, JSON.stringify({ refreshToken: TOKEN }), "utf8");
  const result = await store.migratePlaintext({ keepBackup: true, now: new Date("2026-12-02T01:02:03.000Z") });
  assert.equal(result.status, "migrated");
  const backup = "google-oauth.json.plaintext-backup-2026-12-02T01-02-03-000Z";
  assert.equal("backupPath" in result && result.backupPath, join(dir, backup));
  assert.deepEqual((await readdir(dir)).sort(), ["google-oauth.enc", backup].sort());
  assert.equal(keepPlaintextBackupRequested({ GOOGLE_TOKEN_KEEP_PLAINTEXT_BACKUP: "1" }), true);
  assert.equal(keepPlaintextBackupRequested({}), false);
});

test("migration without a key leaves the plaintext file untouched and the calendar disabled", async (t) => {
  const { dir, legacyPlaintextPath, store } = await fixture(t, {});
  await writeFile(legacyPlaintextPath, JSON.stringify({ refreshToken: TOKEN }), "utf8");
  assert.deepEqual(await store.migratePlaintext(), { status: "skipped_no_key" });
  assert.deepEqual(await readdir(dir), ["google-oauth.json"]);
  assert.equal((await store.load()).status, "key_missing");
});

test("an existing encrypted token wins over a stale plaintext copy", async (t) => {
  const { dir, legacyPlaintextPath, store } = await fixture(t, { GOOGLE_TOKEN_KEY: syntheticKey() });
  await store.saveRefreshToken(TOKEN);
  await writeFile(legacyPlaintextPath, JSON.stringify({ refreshToken: "stale-synthetic" }), "utf8");
  assert.deepEqual(await store.migratePlaintext(), { status: "removed_plaintext_duplicate" });
  assert.deepEqual(await readdir(dir), ["google-oauth.enc"]);
  assert.equal(await store.getRefreshToken(), TOKEN);
});

test("startup initialization migrates once and never logs the token or the key", async (t) => {
  const key = syntheticKey();
  const env = { GOOGLE_TOKEN_KEY: key };
  const { legacyPlaintextPath, store } = await fixture(t, env);
  await writeFile(legacyPlaintextPath, JSON.stringify({ refreshToken: TOKEN }), "utf8");
  const logs: string[] = [];
  const loaded = await initializeGoogleTokenStorage(store, env, (message) => logs.push(message));
  assert.equal(loaded.status, "ok");
  assert.equal(loaded.refreshToken, TOKEN);
  assert.equal(logs.length, 1);

  const noKeyLogs: string[] = [];
  const disabled = await initializeGoogleTokenStorage(new GoogleOAuthTokenStore({ encryptedPath: store.encryptedPath, legacyPlaintextPath, env: {} }), {}, (m) => noKeyLogs.push(m));
  assert.equal(disabled.status, "key_missing");
  assert.match(noKeyLogs.join("\n"), /GOOGLE_TOKEN_KEY/);

  const corruptLogs: string[] = [];
  await writeFile(legacyPlaintextPath, `{"refreshToken": "${TOKEN}"`, "utf8"); // corrupt JSON containing the token
  await rm(store.encryptedPath);
  await initializeGoogleTokenStorage(store, env, (m) => corruptLogs.push(m));
  for (const line of [...logs, ...noKeyLogs, ...corruptLogs]) {
    assert.ok(!line.includes(TOKEN) && !line.includes("synthetic-refresh") && !line.includes(key), "log leaks a secret");
  }
});

test("rollback helper restores the legacy plaintext file for an older build", async (t) => {
  const { legacyPlaintextPath, store } = await fixture(t, { GOOGLE_TOKEN_KEY: syntheticKey() });
  await store.saveRefreshToken(TOKEN);
  await store.restorePlaintextForRollback();
  assert.deepEqual(JSON.parse(await readFile(legacyPlaintextPath, "utf8")), { refreshToken: TOKEN });
});

test("config reads the stored token only through the encrypted store", async (t) => {
  const { store } = await fixture(t, { GOOGLE_TOKEN_KEY: syntheticKey() });
  await store.saveRefreshToken(TOKEN);
  const fromStore = createConfig({ GOOGLE_REFRESH_TOKEN: "" }, { readStoredGoogleRefreshToken: () => store.loadSync().refreshToken });
  assert.equal(fromStore.googleRefreshToken, TOKEN);
  const noKey = createConfig({}, { readStoredGoogleRefreshToken: () => new GoogleOAuthTokenStore({ encryptedPath: store.encryptedPath, env: {} }).loadSync().refreshToken });
  assert.equal(noKey.googleRefreshToken, "");
});

test("doctor reports a missing or malformed GOOGLE_TOKEN_KEY", () => {
  const base = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", PUBLIC_BASE_URL: "https://iseol.example.com" };
  assert.match(buildDoctorReport({ env: base, hasStoredGoogleRefreshToken: false }).text, /❌ Token 암호화 키 \(GOOGLE_TOKEN_KEY\)/);
  assert.match(buildDoctorReport({ env: { ...base, GOOGLE_TOKEN_KEY: "short" }, hasStoredGoogleRefreshToken: false }).text, /❌ Token 암호화 키/);
  const key = syntheticKey();
  const ready = buildDoctorReport({ env: { ...base, GOOGLE_TOKEN_KEY: key }, hasStoredGoogleRefreshToken: false }).text;
  assert.match(ready, /✅ Token 암호화 키 \(GOOGLE_TOKEN_KEY\)/);
  assert.ok(!ready.includes(key));
});

test("loopback redirect uri accepts only local http with an explicit port", () => {
  assert.equal(assertLoopbackRedirectUri("http://127.0.0.1:53682/oauth2/callback").pathname, "/oauth2/callback");
  assert.equal(assertLoopbackRedirectUri("http://localhost:8080/cb").port, "8080");
  assert.equal(assertLoopbackRedirectUri("http://[::1]:8080/cb").hostname, "[::1]");
  for (const bad of ["https://127.0.0.1:53682/cb", "http://example.com:53682/cb", "http://127.0.0.1/cb", "http://192.168.0.2:53682/cb", "http://127.0.0.1.example.com:1/cb", "not a url"]) {
    assert.throws(() => assertLoopbackRedirectUri(bad), Error, bad);
  }
});

test("loopback oauth state is random, single use, short lived and must match", () => {
  const redirect = assertLoopbackRedirectUri("http://127.0.0.1:53682/oauth2/callback");
  const now = 1_000_000;
  const state = createLoopbackOAuthState(now);
  assert.notEqual(state.value, createLoopbackOAuthState(now).value);
  assert.ok(state.value.length >= 43);
  assert.ok(state.expiresAt - now <= 10 * 60_000);
  const callback = (query: string, path = "/oauth2/callback") => new URL(`${path}?${query}`, "http://127.0.0.1:53682");

  assert.deepEqual(checkLoopbackCallback(callback(`code=c&state=${state.value}`, "/other"), redirect, state, now), { ok: false, status: 404, reason: "wrong_path" });
  assert.deepEqual(checkLoopbackCallback(callback("code=c"), redirect, state, now), { ok: false, status: 400, reason: "state_mismatch" });
  assert.deepEqual(checkLoopbackCallback(callback("code=c&state=forged"), redirect, state, now), { ok: false, status: 400, reason: "state_mismatch" });
  assert.deepEqual(checkLoopbackCallback(callback(`state=${state.value}`), redirect, state, now), { ok: false, status: 400, reason: "code_missing" });
  // A forged request did not consume the real state.
  assert.deepEqual(checkLoopbackCallback(callback(`code=real&state=${state.value}`), redirect, state, now), { ok: true, code: "real" });
  assert.deepEqual(checkLoopbackCallback(callback(`code=again&state=${state.value}`), redirect, state, now), { ok: false, status: 410, reason: "state_used" });

  const expiring = createLoopbackOAuthState(now);
  assert.deepEqual(checkLoopbackCallback(callback(`code=c&state=${expiring.value}`), redirect, expiring, expiring.expiresAt + 1), { ok: false, status: 410, reason: "state_expired" });
});

test("loopback auth script stores the token only through the encrypted store and checks state", async () => {
  const script = await readFile(new URL("../scripts/google-calendar-auth.ts", import.meta.url), "utf8");
  assert.doesNotMatch(script, /setEnvValue|GOOGLE_REFRESH_TOKEN/);
  assert.match(script, /state: state\.value/);
  assert.match(script, /checkLoopbackCallback/);
  assert.match(script, /assertLoopbackRedirectUri/);
  assert.match(script, /saveRefreshToken/);
});
