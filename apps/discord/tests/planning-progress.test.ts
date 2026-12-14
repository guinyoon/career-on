import assert from "node:assert/strict";
import test from "node:test";
import { planningRevisionFingerprint } from "../src/services/project-workflow-findings.js";

test("fingerprints formatting-only revisions as unchanged and material content changes separately", () => {
  const original = "## 문제 정의\n\n표본 범위를 확인하지 못했다.\n\n## 해결 방식\n사람이 조건을 검토한다.";
  const formatted = "## 문제 정의\r\n 표본   범위를 확인하지 못했다. \r\n## 해결 방식\r\n사람이 조건을 검토한다. ";
  const improved = "## 문제 정의\n\n표본 범위는 2025년 설문에서 300명 중 42명이 겪었다.\n\n## 해결 방식\n사람이 조건을 검토한다.";
  assert.equal(planningRevisionFingerprint(original), planningRevisionFingerprint(formatted));
  assert.notEqual(planningRevisionFingerprint(original), planningRevisionFingerprint(improved));
});

