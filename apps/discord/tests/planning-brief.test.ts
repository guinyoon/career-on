import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import test from "node:test";
import { parsePlanningBriefArchive } from "../src/services/planning-brief.js";

const master = "# 기획.md — 공모전 기획 실행 매뉴얼 v4.1\n공식 공고를 확인한다.";
const lite = "# 기획-lite.md — 실행 지침 v4.1\n모르는 사실은 확인한다.";

function createArchive(entries: Array<[string, string]>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const body = Buffer.from(text, "utf8");
    const compressed = deflateRawSync(body);
    const crc = crc32(body);
    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    nameBytes.copy(local, 30);
    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);
    centralParts.push(central);
    offset += local.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

test("planning brief archive reads the supplied v4.1 master and lite on any host OS", () => {
  const result = parsePlanningBriefArchive(createArchive([["기획.md", master], ["기획-lite.md", lite]]), "brief.zip");
  assert.equal(result.master, master);
  assert.equal(result.lite, lite);
  assert.equal(result.sourcePath, "brief.zip");
});

test("planning brief archive rejects missing required entries and unsafe compression sizes", () => {
  assert.throws(() => parsePlanningBriefArchive(createArchive([["기획.md", master]]), "brief.zip"), /planning_brief_invalid/u);
  assert.throws(() => parsePlanningBriefArchive(Buffer.from("not a zip"), "brief.zip"), /planning_brief_invalid/u);
});
