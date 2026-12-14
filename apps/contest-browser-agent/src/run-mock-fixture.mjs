import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { prepareMockApplication } from "./form-agent.mjs";

const [htmlArg, jsonArg] = process.argv.slice(2);
if (!htmlArg || !jsonArg) {
  console.error("Usage: npm run poc:mock -- <mock_form.html> <fixture.json>");
  process.exitCode = 2;
} else {
  const htmlPath = resolve(htmlArg);
  const fixturePath = resolve(jsonArg);
  const application = JSON.parse(await readFile(fixturePath, "utf8"));
  if (application.fixtureOnly !== true) throw new Error("fixture_only_data_required");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    let blockedNetworkRequests = 0;
    await page.route("**/*", async (route) => {
      if (route.request().url().startsWith("file:")) return route.continue();
      blockedNetworkRequests += 1;
      return route.abort();
    });
    await page.goto(pathToFileURL(htmlPath).href);
    const result = await prepareMockApplication(page, application);
    console.log(JSON.stringify({ ...result, blockedNetworkRequests, fixtureOnly: true }));
  } finally {
    await browser.close();
  }
}
