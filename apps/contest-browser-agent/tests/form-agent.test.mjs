import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { chromium } from "playwright";
import { prepareMockApplication } from "../src/form-agent.mjs";

const html = `<!doctype html><meta charset="utf-8"><title>모의 신청서</title>
<h1>테스트 전용 모의 신청서</h1><p>실제 공모전 사이트가 아닙니다. 외부 접수 없음.</p>
<form id="form"><label for="city">적용 도시</label><select id="city" required><option value="">선택</option><option>합성도시</option></select>
<label for="title">제안 제목</label><textarea id="title" maxlength="50" required></textarea>
<label for="summary">요약</label><textarea id="summary" maxlength="200" required></textarea>
<div id="cases"><fieldset><input id="case-1-name" maxlength="60" required><textarea id="case-1-description" maxlength="200" required></textarea><input id="case-1-source" maxlength="200" required></fieldset></div>
<button id="add" type="button">행 추가</button><input id="consent-condition" type="checkbox"><input id="consent" type="file" accept=".pdf,.png,.jpg">
<input id="confirm" type="checkbox" required><button type="submit">모의 제출</button></form>
<div id="receipt" role="status"></div><script>
let n=1;document.querySelector('#add').onclick=()=>{n++;const f=document.createElement('fieldset');f.innerHTML='<input id="case-'+n+'-name" maxlength="60" required><textarea id="case-'+n+'-description" maxlength="200" required></textarea><input id="case-'+n+'-source" maxlength="200" required>';document.querySelector('#cases').append(f)};
document.querySelector('#consent-condition').onchange=e=>document.querySelector('#consent').required=e.target.checked;
document.querySelector('#form').onsubmit=e=>{e.preventDefault();document.querySelector('#receipt').textContent='MOCK-ONLY'};
</script>`;

const application = (overrides = {}) => ({
  city: { options: ["합성도시"], value: "합성도시" },
  fields: [{ id: "title", value: "검증용 제안" }, { id: "summary", value: "합성 입력" }],
  cases: { maxRows: 3, limits: { name: 60, description: 200, source: 200 }, rows: [
    { name: "사례 A", description: "서로 다른 설명 A", source: "https://example.test/a" },
    { name: "사례 B", description: "서로 다른 설명 B", source: "https://example.test/b" },
  ] },
  ...overrides,
});

async function withMockPage(run) {
  const directory = await mkdtemp(join(tmpdir(), "guinyoon-form-agent-"));
  const htmlPath = join(directory, "mock.html");
  await writeFile(htmlPath, html, "utf8");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    const attemptedNetwork = [];
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith("file:")) return route.continue();
      attemptedNetwork.push(url);
      return route.abort();
    });
    await page.goto(pathToFileURL(htmlPath).href);
    await run(page, attemptedNetwork);
  } finally {
    await browser.close();
    await rm(directory, { recursive: true, force: true });
  }
}

test("fills an offline mock form, verifies read-back and binds a preview digest without submitting", async () => {
  await withMockPage(async (page, attemptedNetwork) => {
    const result = await prepareMockApplication(page, application(), { approvedDigest: undefined });

    assert.equal(result.status, "ready_for_human_review");
    assert.equal(result.submitted, false);
    assert.match(result.digest, /^[a-f0-9]{64}$/u);
    assert.equal(result.fieldCount, 9);
    assert.deepEqual(attemptedNetwork, []);
    assert.equal(await page.locator("#receipt").textContent(), "");
  });
});

test("refuses content changed after approval and does not submit", async () => {
  await withMockPage(async (page) => {
    await assert.rejects(
      prepareMockApplication(page, application(), { approvedDigest: "0".repeat(64) }),
      { code: "approved_payload_digest_mismatch" },
    );
    assert.equal(await page.locator("#receipt").textContent(), "");
  });
});

test("rejects over-limit and duplicate reference case content before touching the page", async () => {
  await withMockPage(async (page) => {
    const tooLong = application({ fields: [{ id: "title", value: "😀".repeat(26) }, { id: "summary", value: "ok" }] });
    await assert.rejects(prepareMockApplication(page, tooLong), { code: "field_length_exceeded" });
    const duplicate = application({ cases: { ...application().cases, rows: [
      application().cases.rows[0], { ...application().cases.rows[1], description: "서로 다른 설명 A" },
    ] } });
    await assert.rejects(prepareMockApplication(page, duplicate), { code: "duplicate_reference_description" });
    assert.equal(await page.locator("#title").inputValue(), "");
  });
});

test("hands conditional consent and actual submission to a human", async () => {
  await withMockPage(async (page) => {
    await page.locator("#consent-condition").check();
    await assert.rejects(prepareMockApplication(page, application()), { code: "human_consent_required" });
    await assert.rejects(prepareMockApplication(page, application(), { submit: true }), { code: "mock_submission_disabled" });
    assert.equal(await page.locator("#receipt").textContent(), "");
  });
});

