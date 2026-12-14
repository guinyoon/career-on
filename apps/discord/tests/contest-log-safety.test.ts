import assert from "node:assert/strict";
import test from "node:test";
import { formatContestDetailFailureSummary } from "../src/services/contests.js";

test("contest detail failure summary is aggregated and excludes error payloads", () => {
  const summary = formatContestDetailFailureSummary("위비티", new Map([
    ["FetchError", 2],
    ["Error", 1],
  ]));
  assert.equal(summary, "Contest detail lookup failed · source=위비티 · count=3 · types=Error:1,FetchError:2");
  assert.equal(summary.includes("Bearer"), false);
  assert.equal(summary.includes("private response body"), false);
});
