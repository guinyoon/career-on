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
