# V1 service dispatch and cancellation

- Management admits exact service grants only in the V1 code-only lane, with active identity, current task/project revision, role and tool allowlist, independent tool approval and grant validation. No grants are created automatically.
- Operations check cancellation before and after each reported stage. Already committed synchronous work is not rolled back.
- Founder dashboard excludes stale task-revision leases and separates result-ready, unknown-outcome and stale runs. Result-ready is not task completion.
- Tests: 16/16 focused; full verify 447 discovered, 435 passed, 0 failed, 12 skipped; real Chromium 1/1 passed. Git diff check produced existing CRLF warnings only.
- Existing runtime one-run and project WIP caps remain unchanged. Model execution, actual employee activation, independent approval and production deployment remain separate gates. No live DB migration, restart, external model call, payment, commit or push performed.
