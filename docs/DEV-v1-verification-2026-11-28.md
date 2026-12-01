# V1 full local verification record

Date: 2026-11-28
Scope: current local development worktree; no production deployment or external submission.

## Repeatable command

Run from the repository root in Windows PowerShell:

    powershell -ExecutionPolicy Bypass -File ./scripts/verify-all.ps1

The script verifies local prerequisites before enabling optional test gates:
- Node.js 22.x.
- Local Chrome/Edge/Brave executable.
- System Python with pypdf.
- Isolated Python 3.12 renderer with python-docx, python-pptx, openpyxl and Pillow.
- Fixed local FFmpeg/ffprobe binaries.
- Running local Docker engine and exact pinned Node image digest.

The script does not download Docker images, access external URLs, invoke external AI providers, submit contest work, or deploy production. It enables synthetic browser, PDF, five-format delivery, offline Docker and Windows unbiased interrupt-time integration tests, then runs npm run verify. It restores all caller-owned environment variables.

## Final result

- Complete test suite: 319 passed, 0 failed, 0 skipped.
- JavaScript syntax: 306 files passed.
- Static source architecture: 145 modules, 313 local import edges, 0 missing imports, 0 cyclic components.
- Git whitespace check: passed.
- Actual Chrome company control-center browser integration: passed.
- Actual Chrome founder and employee portal integration: passed.
- Chrome founder test opens the release-gate plan, runbook, ADR, system-design and technical-blog templates, department operating model and staffing/recruitment pack and ADR-006 independent academy review packet decision. It starts a synthetic operation and confirms logout sends Stop and the server operation becomes stopped.
- Actual Windows QueryUnbiasedInterruptTime helper: passed; live monotonic samples increase and ManualOperation accepts the real helper.
- ManualOperation unit tests: sleep divergence, missing/stale clock, clock rollback, >5s event-loop gap, >5s founder heartbeat loss, explicit start/stop, session expiry and no catch-up all pass.
- Five-format synthetic delivery (DOCX, PPTX, XLSX, PNG, MP4) and independent package inspection: passed.
- HTML text extraction and actual PDF page-count/excerpt parsing: passed.
- Offline Docker worker sandbox: passed; fixed image, network disabled, read-only filesystem, non-root user, dropped capabilities, bounded memory/CPU/PIDs, no mount and no model/external action.
- Portal authentication, rate limiting, security headers, idle expiry, structured dashboard, founder heartbeat lease and logout-stop browser behavior: passed.
- Read-only founder preflight: portalReady=true, awakeClockReady=true, operationStarted=false, modelCalled=false, configuredWorkers=0, configuredCandidates=8.
- Caller-owned environment variables restored; zero new preview directories left by the run; zero residual guinyoon-pilot-* containers.
- Both GUINYOON scheduled tasks remain disabled under the manual-only policy.

## Windows sleep detection: exact scope

The founder portal launches scripts/v1-awake-clock.ps1, which samples kernel32 QueryUnbiasedInterruptTime. The API's unbiased interrupt-time value excludes time spent in sleep/hibernation. Node compares its elapsed value to wall-clock elapsed time and stops on more than 750ms divergence. A stale, malformed, non-monotonic or unavailable helper sample also stops the session. The portal additionally stops on a >5s event-loop gap and a >5s authenticated founder-browser heartbeat gap. Logout/pagehide sends a best-effort Stop.

The helper was exercised against the real Windows API and integrated with ManualOperation. A physical suspend/resume transition was not forced during validation, so hardware-level sleep behavior remains untested end-to-end. This is not a claim of a formal OS power-event certification.

Microsoft API reference: https://learn.microsoft.com/en-us/windows/win32/sysinfo/interrupt-time

## Department and staffing artifacts

- Deterministic department operating model: 14 proposed charters and 163 planned role slots derived from role-slots.json.
- Generated document is deterministic and test-backed by npm run docs:departments.
- Staffing/recruitment pack defines D-R004, the eight stage-one reviews and distinct assessor, grant approver, artifact reviewer, final approver and security reviewer roles.
- Immutable reviewer packet: 8 development-generated candidate drafts, 14 files, 13 SHA-256 checksum entries. Actual staging export and read-only verification passed. Manifest SHA-256: 0fb2fef33807cbe6fb7e0530fbf53062c396376ec12cad21adb3294b159e099d.
- Packet commands: npm run export:academy-review (new version only) and npm run verify:academy-review.
- These are design and onboarding artifacts only; no human was recruited, enrolled, promoted or granted authority.

## Academy review packet integrity

The immutable packet is stored under .enterprise-staging/reviewer-packets/stage1-2026-11-28-v2. The v2 exporter selected exactly eight unreviewed stage-one candidate drafts, verified each source digest, confirmed an active dedicated candidate principal, author-to-principal binding and current curriculum, excluded employee/principal IDs and credentials, and wrote a 14-file package. The original v1 packet remains preserved. The independent verifier checked 13 checksum entries and the exact file inventory. Tests reject duplicate/missing candidates, reviewed or modified attempts, sensitive-looking content, tampered files and unexpected files. The packet is written-draft review only; no live model session or competence was verified. The packet is not encrypted and SHA-256 does not authenticate its recipient.

## Data preservation

The synthetic five-format test removes its own newly created preview directories after completion, and the renderer removes partial output directories on generation failure.

A read-only check found 70 pre-existing draft-preview directories under the ignored staging directory. Their newest modification time was 2026-11-27; none was created on 2026-11-28 by the latest test run. They were not deleted because their ownership and retention intent are not established.

## What this result does not prove

A green test suite is not a production security certification. In particular:
- Codex's effective host-injected tool inventory remains unbounded and first-call release remains NO-GO.
- The Windows native sandbox preflight still lacks a successful allowed-read control.
- Provider-side billing enforcement, auto-recharge status and independent installed-release integrity are not verified.
- No independent human reviewer/key has been enrolled for release attestations.
- The physical Windows suspend/resume transition was not forced during validation.
- Independent academy assessors and D-R004 staffing are still missing.
- No actual company model worker, production deployment or external contest submission was authorized.

Keep external model execution, production release and public deployment disabled until corresponding evidence and separate approvals exist.
