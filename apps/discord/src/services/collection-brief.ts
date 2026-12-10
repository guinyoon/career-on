import { join, resolve } from "node:path";
import { readZipTextEntries } from "./read-zip-text-entries.js";

export interface CollectionBrief {
  master: string;
  lite: string;
  sourcePath: string;
  version: string;
}

/** Reads only the named guide files from the founder supplied archive; it never extracts or writes the ZIP. */
export async function readCollectionBrief(signal?: AbortSignal): Promise<CollectionBrief> {
  const configured = process.env.GUINYOON_COLLECTION_BRIEF_ZIP?.trim();
  const sourcePath = resolve(configured || join(process.cwd(), "data", "collection-v1.2.zip"));
  let entries: Map<string, string>;
  try { entries = await readZipTextEntries(sourcePath, ["수집.md", "수집-lite.md"], signal); }
  catch (error) {
    if (error instanceof Error && error.message.startsWith("brief_archive_")) throw new Error(error.message.replace("brief_archive_", "collection_brief_"));
    throw new Error("collection_brief_read_failed");
  }
  const master = entries.get("수집.md");
  const lite = entries.get("수집-lite.md");
  const versionMatch = master?.match(/^>\s*버전:\s*v([0-9]+\.[0-9]+)/mu);
  const liteHeader = lite?.split(/\r?\n/u, 1)[0] ?? "";
  if (!master || !lite || !versionMatch || !liteHeader.startsWith("# 수집-lite.md") || !liteHeader.includes(`v${versionMatch[1]}`)) {
    throw new Error("collection_brief_invalid");
  }
  return { master, lite, sourcePath, version: versionMatch[1]! };
}

export function buildCollectionInstructions(brief: CollectionBrief): string {
  return [
    "You are GUINYOON's contest and scholarship collection assistant. Work in Korean unless asked otherwise.",
    "Apply the supplied collection guide as a revisable operating baseline, not as proof that its criteria are correct.",
    "Search broadly, verify official notices and amendments directly, preserve exact official URLs, and report source/access/revision dates.",
    "Separate confirmed facts, reported claims, inference, and unknowns. Mark missing evidence as unknown or HOLD; never invent details.",
    "Do not claim the search is exhaustive. Report searched scope, failed or inaccessible sources, and remaining gaps.",
    "Do not submit applications, send messages, or claim persistent storage unless the host explicitly did so.",
    `Collection guide version: ${brief.version}`,
    "<collection-lite>", brief.lite, "</collection-lite>",
  ].join("\n\n");
}
