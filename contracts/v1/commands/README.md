# Command catalog v1 — W-3

`catalog.json` is the metadata source. `catalog.mjs` validates metadata and projects the complete registry, MCP descriptions, CLI descriptions and devlog manifest into `surfaces.json`. These describe commands; they do not dispatch requests or grant access. Existing executors retain authority over identity, scopes, workspace/project/actor grants, confirmation and idempotency.

Every command declares name, inputSchema, scopes, confirmation, effect, canonical JSON resultSchema, availability and transport. `transport.service` and `transport.authentication` keep career-on v1 service credentials, legacy Enterprise credentials and Studio credentials separate. CLI bindings retain their argv input schemas, JSON unwrapping and JSON/CSV/table formats. `devlog.summary` is a metadata alias for the existing `devlog.pr_summary`, not an additional executor.

## Concrete contracts completed in this step

| Command | Existing or proposed transport | Scope / confirmation | Canonical result |
|---|---|---|---|
| prep.request | POST /v1/prep-requests | prep:write / required | Owned preparation record, two proposal IDs, task reference and update time |
| proposal.list | GET /v1/prep-requests/{requestId}?userRef= | prep:write / none | Same owned preparation record and proposalIds; fetch documents separately with proposal.get and proposal:read |
| proposal.get | GET /v1/proposals/{proposalId}?userRef=&version= | proposal:read / none | Owned current or pinned proposal document; existing unavailable MCP input is preserved separately |
| proposal.decide | POST /v1/decisions | decision:write / required | Decision ID, delivered task IDs or pending work intent; pending and delivered do not coexist |
| team.scrum_draft | GET /v1/projects/{projectId}/scrum-draft?actorRef=&date= | activity:read / none | Current KST draft from prior-day records, citations, truncation and generatedWithAi=false |
| company.status | GET /api/company/readiness | work:read / none | Existing Enterprise readiness report; uses enterprise-token rather than a v1 service token |
| portfolio.build | Proposed Studio POST /api/v1/drafts | draft:write / required | Private DRAFT envelope with revision, warnings, source references and permitted next draft actions |

`command-io.schema.json` defines typed input/result contracts for these eight commands and `fixtures/io.json` supplies synthetic examples, including the read-only F-4 AI evidence response. The existing allowlisted schema validator now supports whole-document refs as well as $defs refs. The verify checker compares catalog references to these schemas and validates the fixture values. Behavior tests independently validate actual preparation/decision ledger outputs, scrum handler outputs and company readiness reports using synthetic stores only.

## Mobile Remote Operations command surface (planned)

| Command | Planned transport | Scope / confirmation | Status |
|---|---|---|---|
| factory.status | GET /v1/remote/factory | factory:read / none | planned; never starts a worker |
| factory.pause | POST /v1/remote/factory/pause | factory:control / required | planned; owner confirmation bound to catalog version |
| task.resume | POST /v1/remote/tasks/{taskId}/resume | task:control / required | planned; task ID/version rechecked by worker |
| task.stop | POST /v1/remote/tasks/{taskId}/stop | task:control / required | planned; task ID/version rechecked by worker |
| review.results | GET /v1/remote/reviews/{taskId} | review:read / none | planned; exact task grant required |

These entries are in the canonical catalog and generated surfaces, but remain `planned` and have no MCP, CLI, portal, Jebris or Discord binding. `apps/discord/src/services/mobile-command-ledger.ts` is an offline SQLite prototype for deduplication, expiry, confirmation, leases and worker heartbeat. It is not an API route or authentication provider. The local outbound PC relay and all entry adapters must be implemented before these commands are available. No public port is opened.

The planned Studio contract maps the local `JEBRIS-TOOLS.v1.json` draft.create parameter names to program conventions (`schemaVersion`, bounded fields, scoped credentials and error/status envelope). Source SHA-256: `1D490EF70B7C42634D666920977ADD8737CCD5D12D93FF17E7405FCCC24DD637`. Only generic tool contract fields were consulted; no private experience records or source archives were read or copied. The concrete Studio envelope is a **proposal for PS-I1**, not an approved operational policy or implemented route. PS-I1/M1/I5 must verify it against their implementation before activation. No publishing, external model data transfer, remote Studio repository or new credential is enabled.

## Availability and checks

- implemented describes a currently existing adapter; backend_only describes a backend without adding an adapter; planned stays unavailable. `adapterReady` in generated descriptions is not authentication or operation approval.
- Backend-only and planned commands are present in the full registry but are not inserted into MCP, CLI or the existing devlog manifest. Creating an adapter remains the owning W-1/J-1/PS task.
- Exact MCP input/availability, CLI help/usage and synthetic JSON/CSV projections, complete devlog manifest, registered methods/base scopes/write flags and the eight concrete I/O contracts are checked offline.
- Per-intent devlog conditional scopes remain a reviewed mapping of its current handler branch. These checks are not a proof of every handler branch or every backend response variant. New types in the seven completed contracts use the shared schema validator; older adapter probes still check their declared result keys.

```powershell
node --test test/command-contracts.test.mjs test/command-catalog.test.mjs
node scripts/check-command-catalog.mjs --jebris-root C:/Users/user/Documents/GUINYOON/jebris
npm.cmd run verify
```

Regenerate descriptions after an intentional metadata change:

```powershell
node --input-type=module -e 'import {writeFileSync} from "node:fs"; import {loadCatalog,buildSurfaces} from "./contracts/v1/commands/catalog.mjs"; writeFileSync("contracts/v1/commands/surfaces.json",JSON.stringify(buildSurfaces(loadCatalog()),null,2)+"\n");'
```

The checker reads without rewriting. Its probes inject in-memory Responses and do not open sockets, export files, load real credentials or call a model. Behavior tests create and remove synthetic databases. Core dependency rules remain unchanged; no package was installed or copied. Ajv and Commander research and the parity-check trade-off are recorded in the W-3 plans. Actual AI calls remain prohibited.

PS-I3: opportunity.search supplies kind/since/state/cursor/limit through the existing list GET. MCP list_opportunities and CLI opportunities now expose the list; surfaces.json includes the same schemas and CLI JSON data wrapper. No Studio private source data enters these surfaces.

X-7: `candidate.ingest` (POST /v1/candidates/batches, `candidate:ingest`, write, confirmation required) is bound only to the browser extension (`bindings.browserExtension`, `submit_candidate`). `apps/browser-extension/extension/lib/commands.js` must declare exactly the available browser-extension bindings (command, name, method, path, scope); the checker reports drift. The binding requires an implemented v1-service-token command. The extension submits one page as an unverified candidate; it never marks anything verified.
