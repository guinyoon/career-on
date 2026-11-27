# V1 six-track review and company rehearsal (NO-GO)
Baseline 1371124. Candidate only; no installed launcher changes.

## Authenticated read-only candidate
Command: wsl -d Ubuntu-24.04 -u root -- /usr/bin/python3 -I -B /mnt/c/Users/user/Documents/GUINYOON/career-on/scripts/wsl-isolated-account-observation-stage.py
Actual exit 0, 3.63s. Temporary root-owned read-only staging files:
- wsl-isolated-account-observation.py SHA256 ba404e832bd76cfc1b2092f3ed316a40ad782b76575bad25d7598a0eb90d1350
- wsl-native-contained-preflight.py SHA256 f791b4b5e7cac186be35d152004530174c761cd2882d675519172ee227a31a47
- wsl-account-network.py SHA256 fcfc38131655b2e7e8b1f22090d928142bea8cc3321272581d5124f1ce37900f
Relay minimal mount namespace, separate host UID, zero caps/NNP, fixed public IPv4 resolved by trusted controller; no DNS configuration or auth profile mounted in relay. Worker retains prior account-observation boundary. Actual login, read-only auth, usage RPC, 17 disabled features, configured MCP count 0, allowed TLS, mismatched SNI denied, service exited. 5h 0%, 7d 7%, observedAt 1795749777574, zeroCreditVerified true, ordinaryUsageAllowed true. No inference. Not a quota reservation or billing assurance. Candidate duplicates earlier observation script for isolated review; future consolidation needs regression review.

## Security review disposition
Author-side review only; independent review NOT performed. Relay selected mount checks PASS for actual read-only candidate, complete filesystem allowlist UNVERIFIED (/usr is exposed read-only; shared writable socket dir; host network namespace). Windows interop full denial UNVERIFIED (selected paths hidden, no active interop or abstract socket proof). HTTP route and effective per-turn tools UNVERIFIED (TLS pass-through, feature/config checks only). Provider billing enforcement and auto recharge OFF UNVERIFIED (point-in-time included usage is not a provider guarantee). Integrated cleanup PASS for previous offline fixture, actual abnormal live relay cleanup UNVERIFIED. Installed-release independent integrity UNVERIFIED. All seven first-call gates remain unresolved; independent reviewer must inspect exact source, staged and installed hashes, actual evidence, provider constraints and approval scope. No approval created, consumed or self-issued.

## Company rehearsal
Command: node --test test/v1-company-rehearsal.test.mjs
Temporary SQLite only; eight candidates from first-role roster, 56 synthetic academy submissions and separate simulated reviews, assessments and activation. Before training no eligible worker and no task queued. Three independently configured/approved deterministic tool plans B/C/H; management dispatch and capture across cycles. Initial expectation of 3 simultaneous outputs failed because two pending reviews consume WIP capacity; corrected test to verify actual gate, then one separate synthetic artifact review and final approval releases capacity. Final test PASS: three receipts, three drafts, one review and one decision, two tasks remain open, zero provider reservations. Replayed cycles do not duplicate work. No actual employee qualification, real reviewers, real model, external effect, production deployment or business revenue. V2 business discovery remains deferred by existing policy.

## Rollback
Revert branch changes. Temporary observation and fixture directories automatically removed. Existing installed launcher, live staging database and scheduler unchanged. No paid operations.
Full npm test: 271 total, 266 passed, 0 failed, 5 skipped; exit 0.
