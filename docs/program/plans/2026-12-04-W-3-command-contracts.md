# W-3 command contracts completion plan

Goal: finish the six incomplete catalog contracts from ba25f6f without adding or enabling executors. Spec: PLAN.md §3, CODEX.md §3 table1-1 and PORTFOLIO-STUDIO.md §4. Work inline; independent review is read-only.

Design: reuse observed handlers. proposal.list reads the owning preparation record and its proposalIds (prep:write, not an invented proposal-list route); team.scrum_draft is the existing GET activity:read route; company.status describes legacy GET /api/company/readiness with separate enterprise authentication/work:read. portfolio.build describes only a planned private draft.create operation from the local JEBRIS-TOOLS.v1.json draft (posting/template versions and idempotency), with Studio credentials and no public release. Preserve all current adapter names and deny execution of future bindings.

Use one commands I/O schema with input/result definitions and synthetic fixtures. Reuse the repository schema validator; add allowlisted whole-document references rather than copying an input validator or installing another dependency. Metadata must declare service/authentication boundaries. W-3 completion means concrete contracts and passing adapter parity, not implemented W-1/J-1/PS routes or operation approval.

Review focus: preparation result IDs and replay, decision pending vs delivered work, scrum read vs write and actor/date, enterprise vs v1 vs Studio token confusion, placeholder/unknown fields slipping through, unavailable planned Studio command advertised as executable. Studio output schema additions are a proposed integration contract for PS-I1, not evidence that Studio implements it.

- [x] Write failing tests for all six input/result contracts, malformed data, auth-domain confusion, and planned binding rejection.
- [x] Define command-io.schema.json and use it from the catalog. Extend allowlisted refs with whole-doc support. Test actual preparation/decision ledgers in memory, scrum handler on a synthetic ledger and company readiness on a temporary synthetic Store. No operational data or network.
- [x] Generate descriptions for all catalog commands; preserve MCP/CLI/devlog projections. Add concrete contract fixture validation to verify. Update docs and scope ownership.
- [x] Run focused tests, npm.cmd run verify, program checker, diff and credential scans. Obtain independent review. Record exact results and preserve checked source tip before final docs commit/amend.
- [ ] If all W-3 acceptance passes, mark done and push under existing develop authorization; sync and archive. Keep F-4 in_progress and its founder date unchanged. Next is W-1; actual AI calls and operations remain prohibited.

Rollback: revert the W-3 contract completion commit; existing runtime handlers are unchanged except for additive allowlisted schema-validation support.

Execution ledger: baseline npm.cmd run verify exit0, 1073/1061/0/12 and MCP24/24/CLI34/34. All eight missing-contract tests failed before implementation; two additional metadata/fixture checks also failed before implementation. Focused27/27 now pass, full verify and independent review pending. Ruling: proposal.list and team.scrum_draft reuse actual routes/scopes instead of inventing new routes or write privileges. Studio result shape is explicitly a proposed integration contract, not operational policy; planned and adapterReady=false stay enforced. No dependencies, operational data or credentials were added.

Review correction: proposal.get now publishes the owning userRef and optional version separately from its unchanged unavailable MCP binding. Generated planned registry retains designStatus/dependencies. Initial full verify failed2 tests (contract inventory and whole-document refs); added standard valid/invalid command-io fixtures, schemaVersion1 envelope and precise existing-target ref assertions. Focused contract+fixture suite72/72. Seven I/O contracts are now checked; final full verification pending.

Locked verification: npm.cmd run verify exit0, body1088/tests1076pass/0fail/12skip, MCP24/24 CLI34/34. Focused73/73 includes standard fixtures. Independent read-only review confirmed no important blockers against W-3 metadata/catalog acceptance after the exact owning proposal ID regression fix. Credential-pattern scan0. No implementation changes after this verification; remaining edits are evidence/status documentation.
