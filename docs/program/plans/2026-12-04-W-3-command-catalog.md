# W-3 command catalog implementation plan

Goal: PLAN.md §3 and CODEX.md §3 table 1-1: one versioned command contract, existing adapter compatibility checks, generated adapter descriptions. Execute inline as required by D28; no delegated implementation or actual product AI calls; read-only independent review follows WORKFLOW §5.1.

Architecture: contracts/v1/commands/catalog.json is the source. Each entry carries name, inputSchema, scopes, confirmation, effect, resultSchema, availability, transport and existing adapter bindings. A small node-only module validates metadata and generates a deterministic surfaces.json. Existing MCP/CLI/backend devlog implementations remain authoritative executors; the catalog never grants permissions or dispatches requests.

Alternatives: generating adapters would replace tested parsing and execution now; parity checking preserves existing behavior and satisfies W-3's explicit generate-or-check requirement. Use parity checks and generated descriptions. Ajv (https://github.com/ajv-validator/ajv, MIT) and Commander (https://github.com/tj/commander.js, MIT) were researched on 2026-12-04; no package installed or copied, because neither adapter execution nor general JSON Schema validation changes here. No lockfile or dependency boundary change.

Constraints: work only in GUINYOON/.worktrees/career-on-W-3; no production, private data, token, external writes or AI calls. Retain MCP unavailable tools and CLI names. Planned/backend-only commands must never become executable by appearing in a catalog. Confirm all mutating commands, including proposal decisions and portfolio creation. POST devlog is a read operation. Server authorization remains mandatory.

Review focus: duplicate names/aliases or adapter names; unsupported availability accidentally exposed; missing confirmation on writes; exact MCP input drift; CLI command/usage drift and devlog intent/scope/endpoint drift. Include a failing mutation for each.

- [x] Add test/command-catalog.test.mjs first; observe missing catalog failure with node --test test/command-catalog.test.mjs.
- [x] Add catalog.json, catalog.mjs and generated surfaces.json. Existing MCP schemas copied as contract data once, not regenerated from implementation during checks. Record CLI usage and export resources; distinguish bindings from future commands.
- [x] Check MCP names/inputSchema/availability, CLI help command coverage and exact usage, backend DEVLOG_INTENTS and manifest permissions/endpoint. Optional --jebris-root checks the real repository's devlog manifest read-only.
- [x] Add scripts/check-command-catalog.mjs and invoke it in npm run verify. Keep core src unchanged. Broaden W-3 owns only for the checker, its tests and package verification entry as coordinator.
- [x] Run focused tests including mutation negatives, npm.cmd run verify, node scripts/check-feature-list.mjs and git diff --check. Record exact counts and remaining independent review. Single-lane work does not self-approve; do not push W-3 without independent review.
- [x] Update feature-list, CODEX §8 and PROGRESS; commit with Task: W-3. Rollback removes only catalog/checker/verify entry and leaves existing runtime behavior intact.


Execution ledger: Initial full verify passed 1067/1055/0/12 plus MCP24/24 and CLI34/34. Independent read-only review found export option/output projections, authoritative write confirmation, conditional scopes and generated CLI projection gaps; each was reproduced failing and fixed. Focused final17/17; final full verify exit0: 1073/1061/0/12, MCP24/24, CLI34/34. Ruling: keep W-3 in_progress because four planned commands and backend-only result contracts remain incomplete. Do not treat placeholder metadata or required-key probes as complete schema validation. No src/apps runtime code changed.
