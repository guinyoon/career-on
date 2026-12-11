import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeFileAtomic } from "../storage/atomic-file.js";

const AAD = Buffer.from("guinyoon-contest-gmail-refresh-token:v1", "utf8");
const SALT = Buffer.from("guinyoon-contest-gmail-token-store:v1", "utf8");
const INFO = Buffer.from("aes-256-gcm", "utf8");
const TOKEN_FILE = "data/gmail-contest-oauth.enc";

type EncryptedToken = { version: 1; iv: string; tag: string; ciphertext: string };

export class GmailContestTokenStore {
  constructor(private readonly storageKey = process.env.CHATGPT_PLAN_STORAGE_KEY) {}

  async getRefreshToken(): Promise<string> {
    const raw = await readFile(TOKEN_FILE, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw new Error("gmail_token_store_unavailable");
    });
    if (!raw) return "";
    try {
      const parsed = JSON.parse(raw) as EncryptedToken;
      if (parsed.version !== 1) throw new Error("invalid_version");
      const decipher = createDecipheriv("aes-256-gcm", this.key(), Buffer.from(parsed.iv, "base64url"));
      decipher.setAAD(AAD);
      decipher.setAuthTag(Buffer.from(parsed.tag, "base64url"));
      const token = Buffer.concat([
        decipher.update(Buffer.from(parsed.ciphertext, "base64url")),
        decipher.final(),
      ]).toString("utf8").trim();
      return token;
    } catch {
      throw new Error("gmail_token_store_invalid");
    }
  }

  async saveRefreshToken(refreshToken: string): Promise<void> {
    const value = refreshToken.trim();
    if (!value) throw new Error("gmail_refresh_token_missing");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key(), iv);
    cipher.setAAD(AAD);
    const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    const envelope: EncryptedToken = {
      version: 1,
      iv: iv.toString("base64url"),
      tag: cipher.getAuthTag().toString("base64url"),
      ciphertext: ciphertext.toString("base64url"),
    };
    await writeFileAtomic(TOKEN_FILE, `${JSON.stringify(envelope, null, 2)}\n`, { mode: 0o600 });
  }

  private key(): Buffer {
    const encoded = this.storageKey?.trim() ?? "";
    if (!/^[A-Za-z0-9_-]{43,44}$/u.test(encoded)) throw new Error("gmail_token_key_unavailable");
    const master = Buffer.from(encoded, "base64url");
    if (master.length !== 32) throw new Error("gmail_token_key_unavailable");
    return Buffer.from(hkdfSync("sha256", master, SALT, INFO, 32));
  }
}
