import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { classifyJobOpportunity, projectJobFeed } from "../src/services/job-feed.js";

const producer = "iseol.collector.linkareer";
const otherProducer = "iseol.collector.wevity";
const generatedAt = "2026-12-03T00:00:00.000Z";
const then = "2026-12-02T00:00:00.000Z";
const source = (id: string, at: string, sourceHealth = "complete") => ({
  producer: id, sourceHealth, latestObservedAt: at, lastCompleteAt: at, inLatestRun: at === generatedAt,
});
const candidate = (id: string, title: string, producerId = producer, current = true) => ({
  producer: producerId, listingId: id, title, sourceUrl: `https://example.org/notice/${id}`, organizerUrlHint: null,
  attachments: [], evidenceRefs: [], firstSeenAt: then, lastSeenAt: current ? generatedAt : then, seenInLatestRun: current,
});
const ledger = {
  schemaVersion: 1, kind: "candidate-ledger-export", generatedAt,
  allSourcesComplete: true, incompleteSources: [], sources: [source(producer, generatedAt)], candidates: [],
};

test("recognizes explicit Korean and English category signals after normalization", () => {
  const examples = [
    ["겨울 현장 실습 참여자 모집", "field_practice"],
    ["Winter Field Placement", "field_practice"],
    ["2026 체험형인턴사원 모집", "internship"],
    ["ＳＷ ＩＮＴＥＲＮＳＨＩＰ 모집", "internship"],
    ["대학생 대외 활동 모집", "extracurricular"],
    ["환경 서포터즈 모집", "extracurricular"],
    ["Extracurricular Activities", "extracurricular"],
  ] as const;
  for (const [title, category] of examples) assert.equal(classifyJobOpportunity(title), category, title);
});

test("specific category wins an overlap and ordinary hiring or incidental terms stay outside the feed", () => {
  assert.equal(classifyJobOpportunity("현장실습 인턴 모집"), "field_practice");
  assert.equal(classifyJobOpportunity("서포터즈 운영 인턴 채용"), "internship");
  for (const title of ["정규직 개발자 채용", "인터넷 보안 엔지니어", "International developer", "개발자 채용 (인턴 경험 우대)", ""]) {
    assert.equal(classifyJobOpportunity(title), null, title);
  }
});

test("feed keeps distinct postings and incomplete sources while dropping absent rows from complete sources", () => {
  const feed = projectJobFeed({
    ...ledger, allSourcesComplete: false, sources: [source(producer, generatedAt), source(otherProducer, generatedAt, "failed")],
    candidates: [
      candidate("a", "AI 인턴 모집"), candidate("b", "AI 인턴 모집"), candidate("gone", "지난 인턴", producer, false),
      candidate("kept", "대학생 서포터즈", otherProducer, false), candidate("regular", "정규직 채용"),
    ],
  }, new Date(generatedAt));
  assert.equal(feed.allSourcesComplete, false);
  assert.deepEqual(feed.incompleteSources, [otherProducer]);
  assert.deepEqual(feed.listings.map(({ listingId, category, sourceUrl }) => [listingId, category, sourceUrl]), [
    ["a", "internship", "https://example.org/notice/a"],
    ["b", "internship", "https://example.org/notice/b"],
    ["kept", "extracurricular", "https://example.org/notice/kept"],
  ]);
});

test("feed rejects a fresh export of an old collection and a malformed candidate ledger", () => {
  assert.throws(() => projectJobFeed({
    ...ledger, sources: [{ ...source(producer, then), inLatestRun: true }],
  }, new Date(generatedAt)), /오래되었습니다/);
  assert.throws(() => projectJobFeed({ ...ledger, candidates: [{ title: "인턴" }] }, new Date(generatedAt)), /형식 오류/);
});

test("offline entry point reads the backend's export and fails with no feed for an unreadable snapshot", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "iseol-job-feed-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, "candidate-ledger.json");
  const init = fileURLToPath(new URL("../../../src/init.mjs", import.meta.url));
  const intakeCli = fileURLToPath(new URL("../../../src/intake/cli.mjs", import.meta.url));
  const options = { cwd: folder, encoding: "utf8" as const, windowsHide: true };
  const initialized = spawnSync(process.execPath, [init], options);
  assert.equal(initialized.status, 0, initialized.stderr);
  const recorded = spawnSync(process.execPath, [intakeCli, "record"], { ...options, input: JSON.stringify({
    schemaVersion: 1, batchId: "synthetic-job-feed", producer, observedAt: new Date().toISOString(), sourceHealth: "complete",
    candidates: [{
      listingId: "fixture:job", title: "대학 현장 실습 모집", sourceUrl: "https://example.org/notice/example",
      organizerUrlHint: null, attachments: [], evidenceRefs: [],
    }],
  }) });
  assert.equal(recorded.status, 0, recorded.stdout + recorded.stderr);
  const exported = spawnSync(process.execPath, [intakeCli, "export", "--out", path], options);
  assert.equal(exported.status, 0, exported.stderr);
  const entry = fileURLToPath(new URL("../src/services/job-feed.ts", import.meta.url));
  const run = (file: string) => spawnSync(process.execPath, ["--import", "tsx", entry, file], {
    encoding: "utf8", windowsHide: true,
  });

  const success = run(path);
  assert.equal(success.status, 0, success.stderr);
  assert.deepEqual(JSON.parse(success.stdout).listings.map(({ category }: { category: string }) => category), ["field_practice"]);

  const missing = run(join(folder, "missing.json"));
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /내보내기 파일/);
});
