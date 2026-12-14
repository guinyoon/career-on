import assert from "node:assert/strict";
import test from "node:test";
import { contestInfoEmbed } from "../src/services/contest-feed.js";
import { listActiveItContests } from "../src/services/contests.js";

async function withContestPages(detailHtml: string, run: () => Promise<void>): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== "linkareer.com") return new Response("");
    if (url.pathname === "/activity/370690") return new Response(detailHtml, { status: 200 });
    if (url.pathname === "/list/contest") {
      return new Response('<a href="/activity/370690">AI 게임 해커톤 공모전</a>', { status: 200 });
    }
    return new Response("", { status: 200 });
  };
  try { await run(); }
  finally { globalThis.fetch = originalFetch; }
}

test("aggregator self-links are not saved as an official application page", async () => {
  await withContestPages(`
    <h1>AI 게임 해커톤 공모전</h1>
    <div>분야</div><div>IT/웹/모바일/게임</div>
    <div>홈페이지 지원</div><a href="https://linkareer.com/activity/370690">공고 보기</a>
  `, async () => {
    const contest = (await listActiveItContests()).find((item) => item.url.includes("/activity/370690"));
    assert.ok(contest, "fixture contest should be collected");
    assert.equal(contest.homepage, undefined);
  });
});

test("external application pages remain available from an aggregator listing", async () => {
  await withContestPages(`
    <h1>AI 게임 해커톤 공모전</h1>
    <div>분야</div><div>IT/웹/모바일/게임</div>
    <div>홈페이지 지원</div>
    <a href="https://linkareer.com/activity/370690">공고 보기</a>
    <a href="https://organizer.example.org/apply">공식 신청</a>
  `, async () => {
    const contest = (await listActiveItContests()).find((item) => item.url.includes("/activity/370690"));
    assert.ok(contest, "fixture contest should be collected");
    assert.equal(contest.homepage, "https://organizer.example.org/apply");
  });
});

test("aggregator-only contest cards do not label a third-party listing as an official notice", () => {
  const embed = contestInfoEmbed({
    title: "AI 게임 해커톤 공모전",
    url: "https://linkareer.com/activity/370690",
    sources: ["링커리어"],
  });
  const linkField = embed.data.fields?.find((field) => field.name.includes("링크"));
  assert.ok(linkField);
  assert.match(linkField.value, /공식 원문 확인 필요/);
  assert.match(linkField.value, /링커리어/);
});

test("researched contest cards show source caveat, cited facts, unknowns, and both direct URLs", () => {
  const embed = contestInfoEmbed({
    title: "지역 공공서비스 개선 아이디어 공모전",
    url: "https://linkareer.com/activity/123",
    sources: ["링커리어"],
    homepage: "https://organizer.example/notice",
    target: "대한민국 국민 (근거: https://organizer.example/notice § 참가 자격)",
    deadlineDate: "2027-01-20",
    submissionDetails: [
      "AI 공식자료 조사 요약 · 공식 사이트 소유와 주장 진위는 자동 증명되지 않으므로 접수 전 원문을 직접 확인하세요.",
      "평가기준: 확인 필요",
      "접수 페이지 (조사 결과): <https://organizer.example/apply>",
      "공고 링크 (조사 결과): <https://organizer.example/notice>",
    ].join("\n"),
    status: "AI 조사 결과 · 원문 확인 필요",
    researchDigest: "a".repeat(64),
  });
  const detailsField = embed.data.fields?.find((field) => field.name === "제출 방법 및 제출물");
  assert.ok(detailsField);
  assert.match(detailsField.value, /공식 사이트 소유와 주장 진위는 자동 증명되지 않으므로/u);
  assert.match(detailsField.value, /평가기준: 확인 필요/u);
  assert.match(detailsField.value, /https:\/\/organizer\.example\/apply/u);
  assert.match(detailsField.value, /https:\/\/organizer\.example\/notice/u);
  assert.match(embed.data.fields?.find((field) => field.name === "참가 자격")?.value ?? "", /근거/u);
});
