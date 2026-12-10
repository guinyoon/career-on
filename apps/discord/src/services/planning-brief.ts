import { lstatSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";

const MAX_ENTRY_BYTES = 180_000;
const MAX_ARCHIVE_BYTES = 4_000_000;
const MAX_ENTRIES = 200;

export interface PlanningBrief {
  master: string;
  lite: string;
  sourcePath: string;
}

/** Reads the founder supplied planning ZIP without extracting or modifying it. */
export async function readPlanningBrief(signal?: AbortSignal): Promise<PlanningBrief> {
  if (signal?.aborted) throw new Error("planning_brief_read_cancelled");
  const configured = process.env.GUINYOON_PLANNING_BRIEF_ZIP?.trim();
  const sourcePath = resolve(configured || join(homedir(), "Downloads", "기획-v4.1.zip"));
  try {
    const info = lstatSync(sourcePath);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_ARCHIVE_BYTES) throw new Error();
    const archive = await readFile(sourcePath);
    if (signal?.aborted) throw new Error("planning_brief_read_cancelled");
    return parsePlanningBriefArchive(archive, sourcePath);
  } catch (error) {
    if (error instanceof Error && error.message === "planning_brief_read_cancelled") throw error;
    if (error instanceof Error && error.message === "planning_brief_invalid") throw error;
    throw new Error("planning_brief_not_found");
  }
}

/** Parses only the two expected UTF-8 text files; no archive path is ever extracted. */
export function parsePlanningBriefArchive(archive: Buffer, sourcePath: string): PlanningBrief {
  try {
    if (archive.length < 22 || archive.length > MAX_ARCHIVE_BYTES) throw new Error();
    const minimumEocd = Math.max(0, archive.length - 65_557);
    let eocd = -1;
    for (let offset = archive.length - 22; offset >= minimumEocd; offset--) {
      if (archive.readUInt32LE(offset) === 0x06054b50) { eocd = offset; break; }
    }
    if (eocd < 0) throw new Error();
    const disk = archive.readUInt16LE(eocd + 4);
    const centralDisk = archive.readUInt16LE(eocd + 6);
    const diskEntries = archive.readUInt16LE(eocd + 8);
    const totalEntries = archive.readUInt16LE(eocd + 10);
    const centralSize = archive.readUInt32LE(eocd + 12);
    const centralOffset = archive.readUInt32LE(eocd + 16);
    const commentLength = archive.readUInt16LE(eocd + 20);
    if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries || totalEntries > MAX_ENTRIES
      || totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff
      || eocd + 22 + commentLength !== archive.length || centralOffset + centralSize > eocd) throw new Error();

    const found = new Map<string, Buffer>();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let offset = centralOffset;
    for (let index = 0; index < totalEntries; index++) {
      if (offset + 46 > centralOffset + centralSize || archive.readUInt32LE(offset) !== 0x02014b50) throw new Error();
      const flags = archive.readUInt16LE(offset + 8);
      const method = archive.readUInt16LE(offset + 10);
      const crc = archive.readUInt32LE(offset + 16);
      const compressedSize = archive.readUInt32LE(offset + 20);
      const uncompressedSize = archive.readUInt32LE(offset + 24);
      const nameLength = archive.readUInt16LE(offset + 28);
      const extraLength = archive.readUInt16LE(offset + 30);
      const entryCommentLength = archive.readUInt16LE(offset + 32);
      const localOffset = archive.readUInt32LE(offset + 42);
      const centralEnd = offset + 46 + nameLength + extraLength + entryCommentLength;
      if (centralEnd > centralOffset + centralSize || (flags & 1) !== 0 || compressedSize === 0xffffffff
        || uncompressedSize > MAX_ENTRY_BYTES || compressedSize > MAX_ARCHIVE_BYTES || localOffset >= centralOffset) throw new Error();
      const name = decoder.decode(archive.subarray(offset + 46, offset + 46 + nameLength));
      offset = centralEnd;
      if (name !== "기획.md" && name !== "기획-lite.md") continue;
      if (found.has(name) || (method !== 0 && method !== 8) || (flags & 0x800) === 0) throw new Error();
      if (localOffset + 30 > centralOffset || archive.readUInt32LE(localOffset) !== 0x04034b50) throw new Error();
      const localFlags = archive.readUInt16LE(localOffset + 6);
      const localMethod = archive.readUInt16LE(localOffset + 8);
      const localNameLength = archive.readUInt16LE(localOffset + 26);
      const localExtraLength = archive.readUInt16LE(localOffset + 28);
      if (localFlags !== flags || localMethod !== method) throw new Error();
      const localName = decoder.decode(archive.subarray(localOffset + 30, localOffset + 30 + localNameLength));
      if (localName !== name || localOffset + 30 + localNameLength + localExtraLength > centralOffset) throw new Error();
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      if (dataStart > centralOffset || dataEnd > centralOffset) throw new Error();
      const compressed = archive.subarray(dataStart, dataEnd);
      const content = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: MAX_ENTRY_BYTES });
      if (content.length !== uncompressedSize || crc32(content) !== crc) throw new Error();
      found.set(name, content);
    }
    if (offset !== centralOffset + centralSize) throw new Error();
    const masterBytes = found.get("기획.md");
    const liteBytes = found.get("기획-lite.md");
    if (!masterBytes || !liteBytes) throw new Error();
    const master = decoder.decode(masterBytes);
    const lite = decoder.decode(liteBytes);
    if (!master.startsWith("# 기획.md") || !master.includes("v4.1") || !lite.startsWith("# 기획-lite.md") || !lite.includes("v4.1")) throw new Error();
    return { master, lite, sourcePath };
  } catch { throw new Error("planning_brief_invalid"); }
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
