import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readPlanningBriefAttachment } from "../src/services/project-brief-intake.js";
import { SQLiteProjectWorkflowStore } from "../src/services/project-workflow.js";

function fakeFetch(text: string, headers: Record<string, string> = {}) {
  return (async () => new Response(text, { status: 200, headers })) as typeof fetch;
}

test("brief intake accepts UTF-8 text from Discord CDN and records a content digest", async () => {
  const result = await readPlanningBriefAttachment({
    url: "https://cdn.discordapp.com/attachments/1/2/brief.md", filename: "brief.md", contentType: "text/markdown",
    fetcher: fakeFetch("# 합성 기획\n기능을 비교한다."),
  });
  assert.equal(result.text, "# 합성 기획\n기능을 비교한다.");
  assert.equal(result.sha256, createHash("sha256").update(result.text).digest("hex"));
});

test("brief intake rejects unsupported formats, non-CDN URLs, invalid content type, and oversized content", async () => {
  await assert.rejects(readPlanningBriefAttachment({ url: "https://cdn.discordapp.com/a", filename: "brief.zip", fetcher: fakeFetch("x") }), /type_not_supported/u);
  await assert.rejects(readPlanningBriefAttachment({ url: "https://example.test/brief.md", filename: "brief.md", fetcher: fakeFetch("x") }), /url_not_allowed/u);
  await assert.rejects(readPlanningBriefAttachment({ url: "https://cdn.discordapp.com/a", filename: "brief.md", contentType: "application/pdf", fetcher: fakeFetch("x") }), /content_type_not_supported/u);
  await assert.rejects(readPlanningBriefAttachment({ url: "https://cdn.discordapp.com/a", filename: "brief.md", fetcher: fakeFetch("large", { "content-length": "300001" }) }), /too_large/u);
});

test("only the workflow owner can attach a matching digest-bound brief as a durable artifact", () => {
  const directory = mkdtempSync(join(tmpdir(), "workflow-brief-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try {
    const workflow = store.create({ id: "brief-1", idempotencyKey: "brief:1", ownerId: "owner", guildId: "guild", title: "기획 업로드", source: { kind: "brief", ref: "discord:attachment:1" }, now: 100 });
    const text = "합성 기획 내용";
    const sha256 = createHash("sha256").update(text).digest("hex");
    assert.throws(() => store.attachBrief(workflow.id, "other", workflow.version, { filename: "brief.md", text, sha256 }), /owner_only/u);
    assert.throws(() => store.attachBrief(workflow.id, "owner", workflow.version, { filename: "brief.md", text, sha256: "a".repeat(64) }), /digest_mismatch/u);
    const attached = store.attachBrief(workflow.id, "owner", workflow.version, { filename: "brief.md", text, sha256 }, 101);
    assert.equal(attached.source.filename, "brief.md");
    assert.equal(attached.source.sha256, sha256);
    assert.equal(attached.artifacts?.[0]?.text, text);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});
