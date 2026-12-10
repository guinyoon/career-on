import assert from "node:assert/strict";
import test from "node:test";
import {
  assertChatGPTProfileStoreWritable,
  ChatGPTProfileStoreError,
  decryptChatGPTProfileStore,
  encryptChatGPTProfileStore,
} from "../src/services/chatgpt-profile-store.js";

const storageKey = Buffer.alloc(32, 0x5a).toString("base64url");
const plaintext = Buffer.from(JSON.stringify({ profiles: { guinyoon: { subject: "subject-test" } } }));

test("Linux credential store encrypts and decrypts with an external key", () => {
  const encoded = encryptChatGPTProfileStore(plaintext, { platform: "linux", storageKey });
  assert.match(encoded, /^aes-256-gcm:v1:/u);
  assert.deepEqual(decryptChatGPTProfileStore(Buffer.from(encoded), { platform: "linux", storageKey }), plaintext);
});

test("Linux credential store rejects a wrong key and tampered ciphertext", () => {
  const encoded = encryptChatGPTProfileStore(plaintext, { platform: "linux", storageKey });
  const wrongKey = Buffer.alloc(32, 0x5b).toString("base64url");
  assert.throws(() => decryptChatGPTProfileStore(Buffer.from(encoded), { platform: "linux", storageKey: wrongKey }), ChatGPTProfileStoreError);
  const parts = encoded.split(":");
  parts[4] = (parts[4]![0] === "A" ? "B" : "A") + parts[4]!.slice(1);
  assert.throws(() => decryptChatGPTProfileStore(Buffer.from(parts.join(":")), { platform: "linux", storageKey }), ChatGPTProfileStoreError);
});

test("Linux credential store requires a 32-byte external key before OAuth starts", () => {
  assert.throws(() => assertChatGPTProfileStoreWritable({ platform: "linux" }), (error: unknown) => error instanceof ChatGPTProfileStoreError && error.code === "credential_store_key_required");
  assert.throws(() => assertChatGPTProfileStoreWritable({ platform: "linux", storageKey: "short" }), (error: unknown) => error instanceof ChatGPTProfileStoreError && error.code === "credential_store_key_required");
});

test("Windows credential store writes versioned DPAPI payloads and reads legacy payloads", () => {
  const encoded = encryptChatGPTProfileStore(plaintext, { platform: "win32", protectWindows: (value) => Buffer.concat([Buffer.from("protected:"), value]) });
  assert.match(encoded, /^dpapi:v1:/u);
  const unprotectWindows = (value: Buffer) => {
    assert.equal(value.subarray(0, 10).toString("utf8"), "protected:");
    return value.subarray(10);
  };
  assert.deepEqual(decryptChatGPTProfileStore(Buffer.from(encoded), { platform: "win32", unprotectWindows }), plaintext);
  const legacy = Buffer.concat([Buffer.from("protected:"), plaintext]).toString("base64");
  assert.deepEqual(decryptChatGPTProfileStore(Buffer.from(legacy), { platform: "win32", unprotectWindows }), plaintext);
});
