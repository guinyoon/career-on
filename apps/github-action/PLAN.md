# X-4 submission checks and activity receipts

Founder order: finish X-5 first, then consume the existing F-4 API despite in_progress operational gates. X-5 integrated476f4ef; dependency exception is in CODEX §3. No actual AI/activation/grant files permitted.

Existing Iseol review-workflow.ts generates a collector/analyzer workflow and uploads review artifacts. It does not validate submission file bytes against F-4 submission evidence. Reuse the existing F-4 GET and F-1 POST/validation, not Gemini/review providers. Checked official actions/javascript-action and GitHub secure-use guidance; use the Node24 action interface without an extra SDK/package or copied external code.

Implement bounded explicit submission policy; no shell/test-code execution in a credential-bearing action. Check caller workflow test result and exact tested/checked-out head SHA; caller must run tests in a separate job without backend secrets. Check file set/extensions/forbidden paths/size and exact actual SHA256 against F-4 file declarations/references. Declarations and test-result inputs remain claims, human rules review always required. Never mark compliance or submission authorized.

Default offline snapshot and local JSON report/F-1 activity receipt. Explicit API read and activity recording are separately opt-in; no retry or redirect, no response/credential logging. Live recording only trusted push/manual protected-ref context. Fork/PR runs cannot use backend credentials. No GitHub comments/labels/merge adapters or write permissions. No active new workflow installed.

Tests: synthetic files, path/symlink/mutation/format/budget/failed-or-wrong-head test checks, F-4 evidence/reference mismatches/unknown AI declarations, real loopback F-4/F-1 routes including auth/grants/idempotent record, no-network default, rejected fork/unsafe context before token use. Independent review and root verify; final external-effect push gate remains required. Logs in TEMP. Checkpoint before long verification.

2026-12-04 candidate verified: focused14/14, actual Action main/synthetic git and loopback F4/F1 routes. Independent Important0. Source/freshness/declared deadline output corrected. Final audit found inherited NODE_TEST_CONTEXT suppressing nested suites; asserted counts reproduced RED, scoped child-env fix now executes X5>=11 and X4>=14 (wrappers2/2). Final full verify exit0:1136/1123/0/13 MCP24 CLI34; direct14/14 and wrappers2/2. X5 wrapper correction separately integrated10a8342, CI47332896143 success. Keep in_progress/unpushed until CODEX §4.6 founder push confirmation. No live activation.

2026-12-04 founder explicitly approved candidate010174d develop push. founderConfirmed=2026-12-04; code/synthetic scope may be done. API mode, record-activity activation, real token connections, actual workflows and live writes remain prohibited. Only approval/documentation changes are added.
