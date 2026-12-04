# X-5 implementation checklist

- [x] Red tests for imported brief bounds, explicit file binding, failed/null saves, concurrent actions, post-save file changes and exact F1 receipt.
- [x] Dependency-free controller and plain-text UI. No fetch, profile/token reads, canvas mutation or automatic activity POST.
- [x] Offline deterministic build with networkAccess none and dynamic-page. Figma assigns the plugin ID; no fabricated manifest ID.
- [x] Focused fake-API tests and synthetic F1 ledger roundtrip; document real private-plugin smoke as pending.

Imported approved=true and digest are supplied claims, not live verification. Display format, requirements, criteria and exact KST deadline with imported/unverified freshness. Version API can return null and does not guarantee all recent changes are included. Keep the latest successful receipt in plugin memory; a file mismatch or unknown save result must not produce a success receipt. Rollback: remove the local plugin build; no backend schema or stored production state changes.

2026-12-04 continuation: 90361fe preserved, rebase B.md history kept both sides. Runtime/UI/offline deterministic build complete; focused11/11, actual synthetic Chromium iframe1/1. Independent Important1 (contact binding accepted before external save) reproduced RED then fixed with calls=0 regressions across all binding identifiers. Actual Figma remains untested; no installed ID, version call or publish performed. Root verify1135/1122/0/13 MCP24 CLI34.
