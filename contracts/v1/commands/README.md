# Command catalog v1 — W-3 initial checkpoint

`catalog.json` is the metadata source. `catalog.mjs` checks metadata and projects MCP descriptions, CLI descriptions and the devlog extension manifest into `surfaces.json`. These are descriptions, not dispatch code. Existing apps and backend handlers still execute commands and enforce scopes, identity, project grants, confirmation and idempotency.

Each command records name, inputSchema, scopes, confirmation, effect, canonical JSON resultSchema, availability, transport and adapter bindings. MCP names and CLI spellings remain compatible. CLI bindings have their own inputSchema (argv options/types/bounds) and output.formats/unwrap; canonical backend results must be unwrapped from CLI/MCP envelopes before comparison. CSV/table are presentation strings. Export file writes still require the existing explicit --out option; the checker never writes an export.

Availability: implemented means an existing adapter is described; backend_only has a backend contract but no new adapter is activated; planned remains unavailable. An unavailable MCP listing stays unavailable. A catalog entry is never an authorization grant or a reason to activate an AI call. POST devlog reads data and is distinct from authoritative route.write mutations, which require confirmation.

## Offline checks and generation

```powershell
node --test test/command-catalog.test.mjs
node scripts/check-command-catalog.mjs
node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/jebris
npm.cmd run verify
```

`npm run verify` includes the checker. It compares exact MCP input schemas and availability, CLI help names/usages, complete devlog manifest fields and backend intent names, registered route method/base scope/write metadata. Synthetic CLI and MCP probes use in-memory Responses and verify transports, supported export options, JSON unwrapping and CSV availability. They never read tokens, connect a socket, run a backend handler, open production data, or call a model. A synthetic token is passed to the CLI configuration port only.

Regenerate only after intentionally changing the catalog:

```powershell
node --input-type=module -e 'import {writeFileSync} from "node:fs"; import {loadCatalog,buildSurfaces} from "./contracts/v1/commands/catalog.mjs"; writeFileSync("contracts/v1/commands/surfaces.json",JSON.stringify(buildSurfaces(loadCatalog()),null,2)+"\n");'
```

The checker compares generated data without rewriting it. The real Jebris manifest is optionally read through --jebris-root; the repository is never changed. The shared devlog fixture now preserves its existing 13 routing keywords.

## Remaining scope — keep W-3 in_progress

- proposal.list, team.scrum_draft, company.status and portfolio.build are explicit planned placeholders. Their owner must finalize input/result/scopes/transport before activation.
- prep.request and proposal.decide reuse existing input contract references and route metadata, but complete result contracts and new adapters remain to be finalized.
- Output probes check declared required keys and adapter projections, not complete JSON Schema validity. This is not a general schema validator or proof of every backend response variant.
- Conditional devlog scopes are a reviewed compatibility mapping of the existing taskIntent branch. Updating backend per-intent authorization also requires updating this mapping and negative tests; the check does not statically infer handler control flow.
- This checkpoint adds catalog/parity infrastructure; W-1/J-1/Studio and actual service operation are separate work. Actual AI calls remain prohibited.

Implementation choice: parity checks preserve existing execution code. Ajv and Commander were researched before implementing; no package was installed or source copied. Links and trade-offs are recorded in docs/program/plans/2026-12-04-W-3-command-catalog.md. The generated contract data accounts for the size of this change; runtime src/apps are unchanged.
