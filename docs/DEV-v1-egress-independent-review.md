# V1 cgroup egress candidate and independent review handoff
Baseline a451cb4. Author evidence only; no independent reviewer approval. NO-GO remains unchanged.

## Reproduction
- wsl -d Ubuntu-24.04 -u root -- /usr/bin/python3 -I -B /mnt/c/Users/user/Documents/GUINYOON/career-on/scripts/wsl-egress-policy-fixture.py
- wsl -d Ubuntu-24.04 -u root -- /usr/bin/python3 -I -B /mnt/c/Users/user/Documents/GUINYOON/career-on/scripts/wsl-isolated-account-test.py
- wsl -d Ubuntu-24.04 -u root -- /usr/bin/python3 -I -B /mnt/c/Users/user/Documents/GUINYOON/career-on/scripts/wsl-isolated-account-observation-stage.py
- scripts/v1-academy-inspect.ps1 -Root .enterprise-staging -Workspace v1-rehearsal

## Evidence and boundaries
Standalone cgroup2/systemd 255 fixture: same relay UID can connect to both synthetic loopback endpoints without policy. Restricted transient unit allows 127.0.0.1/32, denies 127.0.0.2, selected address families rejected. Initial test failed on TimeoutError rather than EPERM/EACCES; corrected to accept timeout only with positive controls and independent denied listener check. Final fixture exit 0. No host firewall change, installation or package download.
Actual observation candidate: controller resolves two fixed hostnames before starting unit, passes public IPv4 mapping to service/relay, IPAddressDeny=any plus allow pinned addresses and 127.0.0.1/32, AF_UNIX/AF_INET/AF_NETLINK. Actual relay probes a listening synthetic excluded address before creating Unix server; root positive control and denied listener check included. Final run exit 0 (6.41s), four parser tests passed, relay synthetic negative verified, actual TLS/login/rate limit observation passed, 17 disabled features, MCP count 0. 5h 0%, 7d 7%, observedAt 1795755710617, no model call. Final staged script SHA256 094dc34f876db618705b8ec8af346657231f895a1b48f349b1338810eda81c5d; helper SHA256 f791b4b5e7cac186be35d152004530174c761cd2882d675519172ee227a31a47 and fcfc38131655b2e7e8b1f22090d928142bea8cc3321272581d5124f1ce37900f.
Actual education request inspection 8/8 stage 1 attempt 1 verified; 0 active, 10 projects, 17 issues, 0 queued/running. No real education or live business work performed.

## Independent reviewer checklist (all seven gates remain unresolved)
1. Relay filesystem and OS egress: review exact mount, UID, cgroup BPF attachment, address family limits, cleanup and immutable hashes. Shared host network, allowed host loopback and AF_UNIX remain; IP filtering is not port-level filtering and does not prove all traffic denied.
2. Windows interop: WSLInterop-late registration observed previously; isolated synthetic abstract socket tests are not full Windows execution denial. Verify inherited handles, binfmt, IPC and live relay boundary without using real private data.
3. Provider HTTP routing: TLS pass-through cannot prove allowed HTTP methods/paths or account-vs-inference calls. Require supported, least-privilege provider interface or externally enforced route policy.
4. Effective tools: configured MCP count and feature flags do not establish per-turn tool inventory. Require authoritative provider/runtime evidence and deny all unapproved effects.
5. Cleanup: previous offline integrated failure fixture passed; actual abnormal account relay lifecycle not independently verified.
6. Billing: OpenAI public guidance confirms eligible accounts can purchase credits or enable automatic reload. Official references: https://help.openai.com/en/articles/12642688-using-credits-for-flexible-usage-in-chatgpt-personal-plans and https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits . Account-specific auto-reload OFF and enforced zero additional spend remain unverified. Do not buy credits, change billing, or attempt exhaustion to test.
7. Installed release: independent reviewer must verify exact candidate and installed runtime artifacts, evidence freshness, scope and one-use approval; no approval issued by author.
Review each item PASS/FAIL/UNVERIFIED with reproducible evidence; any non-PASS blocks model execution. Do not equate successful read-only account observation with inference authorization. Actual workers remain candidates. No scheduler, live DB, installed launcher, production data, provider billing settings or host firewall modified. No paid operation. Rollback: revert feature commit.
Full npm test: 273 total, 268 passed, 0 failed, 5 skipped, exit 0.
