import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const AAD = Buffer.from("guinyoon-chatgpt-profile:v1", "utf8");
const MAX_STORE_BYTES = 2_000_000;

export class ChatGPTProfileStoreError extends Error {
  constructor(readonly code: "credential_store_key_required" | "credential_store_key_invalid" | "credential_store_unavailable") {
    super(code);
    this.name = "ChatGPTProfileStoreError";
  }
}

export function assertChatGPTProfileStoreWritable(options: { platform: string; storageKey?: string }): void {
  if (options.platform !== "win32") storageKey(options.storageKey);
}

export function encryptChatGPTProfileStore(
  plaintext: Buffer,
  options: { platform: string; storageKey?: string; protectWindows?: (value: Buffer) => Buffer },
): string {
  if (plaintext.length > MAX_STORE_BYTES) throw new ChatGPTProfileStoreError("credential_store_unavailable");
  if (options.platform === "win32") {
    if (!options.protectWindows) throw new ChatGPTProfileStoreError("credential_store_unavailable");
    return "dpapi:v1:" + options.protectWindows(plaintext).toString("base64");
  }
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(options.storageKey), nonce);
  cipher.setAAD(AAD);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return ["aes-256-gcm:v1", nonce.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(":");
}

export function decryptChatGPTProfileStore(
  encoded: Buffer,
  options: { platform: string; storageKey?: string; unprotectWindows?: (value: Buffer) => Buffer },
): Buffer {
  if (encoded.length > MAX_STORE_BYTES * 2) throw new ChatGPTProfileStoreError("credential_store_unavailable");
  const text = encoded.toString("utf8").trim();
  if (text.startsWith("dpapi:v1:")) return unprotect(text.slice("dpapi:v1:".length), options);
  // Existing Windows profiles were raw base64 DPAPI without a version prefix.
  if (!text.startsWith("aes-256-gcm:v1:")) return unprotect(text, options);
  const [algorithm, version, nonceText, tagText, ciphertextText, extra] = text.split(":");
  if (algorithm !== "aes-256-gcm" || version !== "v1" || !nonceText || !tagText || !ciphertextText || extra !== undefined) {
    throw new ChatGPTProfileStoreError("credential_store_unavailable");
  }
  try {
    const nonce = Buffer.from(nonceText, "base64url");
    const tag = Buffer.from(tagText, "base64url");
    const ciphertext = Buffer.from(ciphertextText, "base64url");
    if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length > MAX_STORE_BYTES) throw new Error("invalid_envelope");
    const decipher = createDecipheriv("aes-256-gcm", storageKey(options.storageKey), nonce);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch (error) {
    if (error instanceof ChatGPTProfileStoreError) throw error;
    throw new ChatGPTProfileStoreError("credential_store_unavailable");
  }
}

function storageKey(encoded?: string): Buffer {
  if (!encoded || !/^[A-Za-z0-9_-]{43,44}$/u.test(encoded)) throw new ChatGPTProfileStoreError("credential_store_key_required");
  const key = Buffer.from(encoded, "base64url");
  if (key.length !== 32) throw new ChatGPTProfileStoreError("credential_store_key_invalid");
  return key;
}

function unprotect(
  encoded: string,
  options: { platform: string; unprotectWindows?: (value: Buffer) => Buffer },
): Buffer {
  if (options.platform !== "win32" || !options.unprotectWindows) throw new ChatGPTProfileStoreError("credential_store_unavailable");
  try {
    const protectedBytes = Buffer.from(encoded, "base64");
    if (!protectedBytes.length) throw new Error("empty_ciphertext");
    return options.unprotectWindows(protectedBytes);
  } catch { throw new ChatGPTProfileStoreError("credential_store_unavailable"); }
}
