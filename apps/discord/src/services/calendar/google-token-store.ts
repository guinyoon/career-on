import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile, rename, unlink } from "node:fs/promises";
import { withFileLock, writeFileAtomic } from "../../storage/atomic-file.js";

/**
 * Google OAuth refresh token at rest.
 *
 * The token is stored only encrypted (AES-256-GCM) in `data/google-oauth.enc`. The 32-byte key comes
 * from the `GOOGLE_TOKEN_KEY` environment variable (base64), which lives outside Git and is never logged.
 * Without a valid key the calendar integration is disabled and the rest of the bot keeps working.
 *
 * The legacy plaintext `data/google-oauth.json` is migrated once (see `migratePlaintext`).
 * This module does not import googleapis so `config.ts` can use it cheaply.
 */

export const GOOGLE_TOKEN_KEY_ENV = "GOOGLE_TOKEN_KEY";
export const GOOGLE_TOKEN_KEEP_PLAINTEXT_BACKUP_ENV = "GOOGLE_TOKEN_KEEP_PLAINTEXT_BACKUP";
export const DEFAULT_ENCRYPTED_TOKEN_PATH = "data/google-oauth.enc";
export const DEFAULT_LEGACY_PLAINTEXT_TOKEN_PATH = "data/google-oauth.json";

const FORMAT_VERSION = 1;
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const AAD = Buffer.from("iseol/google-oauth-refresh-token/v1", "utf8");

type Env = Record<string, string | undefined>;

export type EncryptedTokenFile = {
  version: 1;
  alg: "AES-256-GCM";
  iv: string;
  tag: string;
  ciphertext: string;
};

export type GoogleTokenStatus =
  | "ok" // encrypted token decrypted
  | "missing" // no token stored
  | "key_missing" // a token may exist but GOOGLE_TOKEN_KEY is not set
  | "key_invalid" // GOOGLE_TOKEN_KEY is not base64 of 32 bytes
  | "decrypt_failed" // wrong key or tampered/corrupt file
  | "plaintext_pending"; // legacy plaintext file still present, migration has not run

export type GoogleTokenLoad = { status: GoogleTokenStatus; refreshToken: string; message: string };

export class GoogleTokenKeyError extends Error {
  constructor(readonly status: "key_missing" | "key_invalid") {
    super(status === "key_missing"
      ? `${GOOGLE_TOKEN_KEY_ENV} 환경변수가 없어 Google Calendar 연동을 사용할 수 없습니다. 32바이트 키를 base64로 설정하세요.`
      : `${GOOGLE_TOKEN_KEY_ENV} 값이 올바르지 않습니다. 32바이트 키를 base64로 인코딩한 값이어야 합니다.`);
    this.name = "GoogleTokenKeyError";
  }
}

/** Parses `GOOGLE_TOKEN_KEY`. Returns null when unset; throws GoogleTokenKeyError when malformed. The error never contains the key. */
export function parseGoogleTokenKey(raw: string | undefined): Buffer | null {
  const value = raw?.trim() ?? "";
  if (!value) return null;
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) throw new GoogleTokenKeyError("key_invalid");
  const key = Buffer.from(value, value.includes("-") || value.includes("_") ? "base64url" : "base64");
  if (key.length !== 32) throw new GoogleTokenKeyError("key_invalid");
  return key;
}

export function encryptRefreshToken(refreshToken: string, key: Buffer): EncryptedTokenFile {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(refreshToken, "utf8"), cipher.final()]);
  return {
    version: FORMAT_VERSION,
    alg: "AES-256-GCM",
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

/** Throws when the key is wrong or the file was modified (GCM authentication). */
export function decryptRefreshToken(file: EncryptedTokenFile, key: Buffer): string {
  if (file?.version !== FORMAT_VERSION || file.alg !== "AES-256-GCM") throw new Error("unsupported google token file format");
  const iv = Buffer.from(file.iv, "base64");
  const tag = Buffer.from(file.tag, "base64");
  if (iv.length !== IV_BYTES || tag.length !== 16) throw new Error("malformed google token file");
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(AAD);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(file.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

function serialize(file: EncryptedTokenFile): string {
  return JSON.stringify(file, null, 2) + "\n";
}

function plaintextToken(raw: string): string {
  const parsed = JSON.parse(raw) as { refreshToken?: unknown };
  return typeof parsed.refreshToken === "string" ? parsed.refreshToken.trim() : "";
}

const MESSAGES: Record<GoogleTokenStatus, string> = {
  ok: "Google refresh token을 암호화 저장소에서 읽었습니다.",
  missing: "저장된 Google refresh token이 없습니다.",
  key_missing: `${GOOGLE_TOKEN_KEY_ENV}가 설정되지 않아 Google Calendar 연동이 꺼져 있습니다. 나머지 기능은 정상 동작합니다.`,
  key_invalid: `${GOOGLE_TOKEN_KEY_ENV} 값이 올바르지 않아(32바이트 base64 필요) Google Calendar 연동이 꺼져 있습니다.`,
  decrypt_failed: `저장된 Google refresh token을 복호화하지 못했습니다(${GOOGLE_TOKEN_KEY_ENV} 불일치 또는 파일 손상). Discord에서 Google Calendar를 다시 연결하세요.`,
  plaintext_pending: "평문 data/google-oauth.json이 아직 암호화되지 않았습니다. 봇 시작 시 자동 이전됩니다.",
};

function load(status: GoogleTokenStatus, refreshToken = ""): GoogleTokenLoad {
  return { status, refreshToken, message: MESSAGES[status] };
}

export type GoogleTokenStoreOptions = {
  encryptedPath?: string;
  legacyPlaintextPath?: string;
  env?: Env;
};

export type GoogleTokenMigrationResult =
  | { status: "nothing_to_migrate" | "skipped_no_key" | "skipped_invalid_key" }
  | { status: "migrated" | "removed_plaintext_duplicate"; backupPath?: string };

export class GoogleOAuthTokenStore {
  readonly encryptedPath: string;
  readonly legacyPlaintextPath: string;
  private readonly env: Env;

  constructor(options: GoogleTokenStoreOptions = {}) {
    this.encryptedPath = options.encryptedPath ?? DEFAULT_ENCRYPTED_TOKEN_PATH;
    this.legacyPlaintextPath = options.legacyPlaintextPath ?? DEFAULT_LEGACY_PLAINTEXT_TOKEN_PATH;
    this.env = options.env ?? process.env;
  }

  /** The key, or a status explaining why there is none. Never returns the key in a message. */
  private key(): { key: Buffer } | { status: "key_missing" | "key_invalid" } {
    try {
      const key = parseGoogleTokenKey(this.env[GOOGLE_TOKEN_KEY_ENV]);
      return key ? { key } : { status: "key_missing" };
    } catch {
      return { status: "key_invalid" };
    }
  }

  /** True when a usable GOOGLE_TOKEN_KEY is configured (token can be saved and read). */
  keyReady(): boolean {
    return "key" in this.key();
  }

  private decode(raw: string | null, plaintextExists: boolean): GoogleTokenLoad {
    const keyResult = this.key();
    if (raw === null) {
      if (!plaintextExists) return load("missing");
      return "key" in keyResult ? load("plaintext_pending") : load(keyResult.status);
    }
    if (!("key" in keyResult)) return load(keyResult.status);
    try {
      const token = decryptRefreshToken(JSON.parse(raw) as EncryptedTokenFile, keyResult.key).trim();
      return token ? load("ok", token) : load("missing");
    } catch {
      return load("decrypt_failed");
    }
  }

  async load(): Promise<GoogleTokenLoad> {
    const raw = await readFile(this.encryptedPath, "utf8").catch((error: any) => {
      if (error?.code === "ENOENT") return null;
      throw error;
    });
    return this.decode(raw, raw === null && existsSync(this.legacyPlaintextPath));
  }

  /** Synchronous read for `config.ts` (built at import time). Never throws. */
  loadSync(): GoogleTokenLoad {
    let raw: string | null = null;
    try {
      raw = readFileSync(this.encryptedPath, "utf8");
    } catch (error: any) {
      if (error?.code !== "ENOENT") return load("decrypt_failed");
    }
    return this.decode(raw, raw === null && existsSync(this.legacyPlaintextPath));
  }

  /** The decrypted token, or "" when unavailable for any reason (calendar disabled). */
  async getRefreshToken(): Promise<string> {
    return (await this.load()).refreshToken;
  }

  /** Encrypts and atomically stores the token. Throws GoogleTokenKeyError without a usable key. */
  async saveRefreshToken(refreshToken: string): Promise<void> {
    const keyResult = this.key();
    if (!("key" in keyResult)) throw new GoogleTokenKeyError(keyResult.status);
    const token = refreshToken.trim();
    if (!token) throw new Error("빈 Google refresh token은 저장할 수 없습니다.");
    await writeFileAtomic(this.encryptedPath, serialize(encryptRefreshToken(token, keyResult.key)), { mode: 0o600 });
    // A fresh authorization supersedes any legacy plaintext copy.
    await unlink(this.legacyPlaintextPath).catch(() => undefined);
  }

  /**
   * One-time migration of the legacy plaintext file. Requires a usable key.
   * Default: the plaintext file is deleted after the encrypted file is written and verified.
   * `keepBackup` (opt-in, GOOGLE_TOKEN_KEEP_PLAINTEXT_BACKUP=1) renames it to `<file>.plaintext-backup-<timestamp>` instead.
   * If an encrypted file already exists it wins; the plaintext copy is only removed (or backed up).
   */
  async migratePlaintext(options: { keepBackup?: boolean; now?: Date } = {}): Promise<GoogleTokenMigrationResult> {
    return withFileLock(this.encryptedPath, async () => {
      if (!existsSync(this.legacyPlaintextPath)) return { status: "nothing_to_migrate" } as const;
      const keyResult = this.key();
      if (!("key" in keyResult)) {
        return { status: keyResult.status === "key_missing" ? "skipped_no_key" : "skipped_invalid_key" } as const;
      }

      const encryptedExists = existsSync(this.encryptedPath);
      if (!encryptedExists) {
        const token = plaintextToken(await readFile(this.legacyPlaintextPath, "utf8"));
        if (token) {
          await writeFileAtomic(this.encryptedPath, serialize(encryptRefreshToken(token, keyResult.key)), { mode: 0o600 });
          const verify = decryptRefreshToken(JSON.parse(await readFile(this.encryptedPath, "utf8")) as EncryptedTokenFile, keyResult.key);
          if (verify !== token) throw new Error("google token migration verification failed");
        }
      }

      let backupPath: string | undefined;
      if (options.keepBackup) {
        const stamp = (options.now ?? new Date()).toISOString().replace(/[:.]/g, "-");
        backupPath = `${this.legacyPlaintextPath}.plaintext-backup-${stamp}`;
        await rename(this.legacyPlaintextPath, backupPath);
      } else {
        await unlink(this.legacyPlaintextPath);
      }
      return { status: encryptedExists ? "removed_plaintext_duplicate" : "migrated", ...(backupPath ? { backupPath } : {}) } as const;
    });
  }

  /**
   * Rollback helper: writes the decrypted token back to the legacy plaintext file so an older build
   * can read it. Operator use only (see docs/operations/google-token-encryption.md).
   */
  async restorePlaintextForRollback(): Promise<void> {
    const loaded = await this.load();
    if (loaded.status !== "ok") throw new Error(loaded.message);
    await writeFileAtomic(this.legacyPlaintextPath, JSON.stringify({ refreshToken: loaded.refreshToken }, null, 2) + "\n", { mode: 0o600 });
  }
}

export function keepPlaintextBackupRequested(env: Env = process.env): boolean {
  return ["1", "true", "yes"].includes(env[GOOGLE_TOKEN_KEEP_PLAINTEXT_BACKUP_ENV]?.trim().toLowerCase() ?? "");
}

/**
 * Startup step for the bot: migrates the legacy plaintext file once and returns the token to use.
 * Logs only statuses and paths, never the token or the key.
 */
export async function initializeGoogleTokenStorage(
  store = new GoogleOAuthTokenStore(),
  env: Env = process.env,
  log: (message: string) => void = (message) => console.warn(message),
): Promise<GoogleTokenLoad> {
  try {
    const migration = await store.migratePlaintext({ keepBackup: keepPlaintextBackupRequested(env) });
    if (migration.status === "migrated" || migration.status === "removed_plaintext_duplicate") {
      log(`Google refresh token을 ${store.encryptedPath}로 암호화 이전했습니다.${"backupPath" in migration && migration.backupPath ? ` 평문 백업: ${migration.backupPath} (확인 후 삭제하세요)` : " 평문 파일은 삭제했습니다."}`);
    }
  } catch (error) {
    log(`Google refresh token 암호화 이전 실패: ${error instanceof Error ? error.name : "Error"}. 평문 파일을 그대로 두고 Calendar 연동을 끕니다.`);
  }
  const loaded = await store.load().catch(() => load("decrypt_failed"));
  if (loaded.status !== "ok" && loaded.status !== "missing") log(loaded.message);
  return loaded;
}
