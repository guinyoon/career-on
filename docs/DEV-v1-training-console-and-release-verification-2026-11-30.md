# V1 training console and release verification — 2026-11-30

## Delivered

- Founder workspace now links to the AI employee training console at `/training` and the independent academy review console at `/academy`.
- `/training` lists the eight sealed candidate identities, current academy progress, pending review counts and next eligible stage.
- The founder can prepare role-specific, digest-bound training requests, copy the prompt into a new ChatGPT conversation, and submit the actual response to the corresponding candidate identity.
- The transport records the provider as user-declared and provenance as unverified. It does not call ChatGPT API, scrape browser sessions, or claim that the local engine generated the response.
- Training endpoints authenticate the local founder admin, enforce same-origin JSON for writes, cap request bodies, and do not send a heartbeat to the company-cycle controller.
- Training remains GPT-only in the UI. Claude, Codex and other providers are not enabled in this first pass.
- The independent academy UI supports seven-stage review, final assessment and a separate employee activation permission.
- Assessor and approver credentials are least-scoped, prepared inactive, stored as Windows DPAPI CurrentUser credentials, and require explicit founder attestation of real identity, competence/authority and independence. Aborting a prepared authority revokes the principal and removes its DPAPI file.

## Verification on 2026-11-30

- Full regression: 419 tests; 407 passed, 0 failed, 12 skipped.
- V1 founder portal startup preflight: passed; Windows unbiased sleep clock available; configured candidates 8; configured workers 0; operation not started; model not called.
- Academy reviewer packet: valid; 8 candidates; 14 files; 13 checksums; live competence not verified; execution not authorized.
- Staging SQLite: integrity `ok`; foreign-key violations 0; 8 candidate employees; 8 stage-1 attempts awaiting review; 0 active task grants.
- GPT main-service smoke: passed; schema V12; 14 service-worker employee slots all unqualified and non-selectable; 15 company channels visible; 0 GPT handoffs; 0 KRW paid budget; model not called.
- GPT Chrome browser smoke: passed; login/logout, token clearing, same-origin scripts and empty independent-review queue verified.
- PowerShell authority script parse, JavaScript syntax checks and `git diff --check`: passed.

## Remaining release gates

1. No V1 portal process or listener currently exists on port 5190. The new source passed isolated HTTP tests and the startup preflight, but live routes require a fresh start.
2. The local DPAPI founder-admin credential file is not present, and the prior in-memory secret is unavailable because its process has exited. Fresh start requires choosing a new GUINYOON V1 portal admin secret (not the Windows sign-in password): 20-128 ASCII letters, digits, underscore or hyphen. Enter it only at the local PowerShell prompt; the launcher stores it using DPAPI CurrentUser.
3. Eight candidate stage-1 submissions already exist and are awaiting review. The next training request must not be generated until those attempts are reviewed.
4. No real assessor or separate approver has been enrolled. Do not invent names, identity evidence, competence evidence or approval authority. Employee activation remains blocked until real people are designated and attested.
5. No candidate is active and no worker tokens are configured for the V1 autonomous operation session. Do not claim that AI employees are performing production work.
6. The main GPT Plus handoff is manual. OpenAI API, unattended browser scraping, paid fallback and automatic external actions remain disabled.

## Follow-up recovery investigation — 2026-11-30 14:43 KST

- The previous V1 listener on port 5190 is no longer present; no process command line for `v1-founder-portal.mjs` was found. The restart script correctly refuses to continue because there is no process to authenticate or stop.
- The separate main application service remains listening on port 5186 (PID 39052); it was not stopped or modified.
- V1 startup preflight passed: portalReady=true, awakeClockReady=true, 8 configured candidates, 0 configured workers, operationStarted=false, modelCalled=false.
- Staging SQLite integrity check returned `ok`; foreign-key violations: 0; 8 employees, 10 projects, 10 tasks, 12 principals.
- Verified backup created at `.enterprise-staging/backups/db-before-v1-recovery-20261130-144315`. The database and marker file SHA-256 hashes match their source files; the backup SQLite integrity check returned `ok`.
- No `v1-admin-credential.dpapi` exists. The prior in-memory admin secret cannot be authenticated because the server process is gone. A fresh portal start must provision a new application admin secret; do not use the old restart command.
- Updated `restart-v1-founder-portal.ps1` to print the correct fresh-start recovery command when no listener exists.
- Fixed Windows PowerShell 5.1 compatibility in `v1-founder-portal.ps1`: first-time DPAPI credential creation now uses the two-argument `[IO.File]::Move(source,destination)` overload; explicit rotation uses `[IO.File]::Replace(source,destination,backup)` with a unique backup file that is removed after successful replacement.
- Tested both file operations under Windows PowerShell 5.1. Also ran the V1 startup preflight under PowerShell 7.7 successfully: portalReady=true, awakeClockReady=true, 8 configured candidates, 0 configured workers, operationStarted=false, modelCalled=false.
- Targeted regression: 5 tests passed, 0 failed. `git diff --check` passed.
- No admin credential or temporary file was created during failed attempts; a new admin secret must be entered once more after this fix.

## Safe next action

Run this in a local PowerShell terminal. It starts a fresh V1 portal and asks you to choose a **new GUINYOON V1 portal admin secret** (not your Windows sign-in password). Use 20-128 ASCII letters, digits, underscore or hyphen. The launcher protects it using Windows DPAPI CurrentUser; keep a copy in your password manager. The portal runs in the foreground, so leave this terminal open.

```powershell
Set-Location "C:\Users\user\Documents\GUINYOON\career-on"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\v1-founder-portal.ps1 -Root .enterprise-staging -Workspace v1-rehearsal -Port 5190 -RotateAdminSecret
```

When the startup message reports `http://127.0.0.1:5190`, open `http://127.0.0.1:5190/training` in your browser. Do not paste the new secret into chat or a source file. The 5186 main application service is separate and should remain running.
