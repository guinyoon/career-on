# F-3 scrum draft continuation

Baseline: career-on ac94db9 / Jebris 3bd5c6e. Work only in the two F-3 worktrees. Existing backend and Discord already select yesterday's KST activity and cite it. Jebris currently drops sourceDate, citations and truncation.

Scope: reuse the existing GET, actor mapping and command catalog. Validate the actual response and project a bounded read-only card with request/source dates, complete activity citations, empty/partial labels and AI=false. Keep the spoken summary short; preserve full evidence in the card. No save/send controls or new configuration. No AI calls, production activation, actual grant files, database access, deployment or external submission.

Verification: failing gateway/card regressions, actual AssistantService serialization and no personal/model calls; shared response fixture checked against the backend and pinned for standalone Java CI; existing Discord draft/modal tests; full Node/Java/Discord checks. Independent read-only review before integration is required by AGENTS.md and WORKFLOW §5.1. Real Discord latency and Tomcat/Oracle browser checks remain GO-LIVE.

Reuse decision (D30): reviewed public whatwg/url and jsdom/whatwg-url implementations, but this change adds no URL parser package: Java already has java.net.URI and rendering uses existing text nodes. A separate parser/framework would be unnecessary for this projection. No third-party code copied, no dependency or lockfile changes.

Next: establish baselines, add failing tests, implement the missing projection, verify/review, record truthful F-3 scope and remaining operational checks. Keep F-4 in_progress and its founderConfirmed=2026-12-04 unchanged.
