import { createHash } from "node:crypto";
import { z } from "zod";

const MAX_BRIEF_BYTES = 300_000;
const allowedHosts = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

export interface PlanningBriefAttachment {
  filename: string;
  text: string;
  sha256: string;
  byteLength: number;
}

/** Reads only small Markdown/plain-text Discord uploads; archives and office documents are rejected. */
export async function readPlanningBriefAttachment(input: {
  url: string;
  filename: string;
  contentType?: string;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
}): Promise<PlanningBriefAttachment> {
  const filename = z.string().trim().min(1).max(255).parse(input.filename).replace(/[\r\n\0]/gu, "_");
  const extension = filename.toLowerCase().split(".").at(-1);
  if (extension !== "md" && extension !== "txt") throw new Error("brief_file_type_not_supported");
  if (input.contentType && !["text/plain", "text/markdown", "text/x-markdown", "application/octet-stream"].includes(input.contentType.split(";")[0]!.trim().toLowerCase())) {
    throw new Error("brief_content_type_not_supported");
  }
  const url = new URL(input.url);
  if (url.protocol !== "https:" || !allowedHosts.has(url.hostname) || url.username || url.password) throw new Error("brief_attachment_url_not_allowed");
  const response = await (input.fetcher ?? fetch)(url, { signal: input.signal, redirect: "error" });
  if (!response.ok || !response.body) throw new Error("brief_attachment_fetch_failed");
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BRIEF_BYTES) throw new Error("brief_file_too_large");

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_BRIEF_BYTES) {
        await reader.cancel();
        throw new Error("brief_file_too_large");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)); }
  catch { throw new Error("brief_file_encoding_invalid"); }
  if (!text.trim() || text.includes("\0")) throw new Error("brief_file_empty_or_binary");
  return { filename, text, sha256: createHash("sha256").update(text).digest("hex"), byteLength };
}
