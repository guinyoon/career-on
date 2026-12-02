# Career On Enterprise — architecture baseline
Status: observed design snapshot / independent review pending. 2026-11-28.

## 1. Goals and constraints
GUINYOON is an early team, not a verified incorporated company. Keep the enterprise workspace separate from personal Career On. Code-first operation, zero additional paid spend, founder-controlled start/stop, independent evidence and approvals. Do not claim live AI competence or public deployment.

## 2. C4 context
Founder -> local management portal (manual operation and technical inspection).
Employee / assessor -> existing company web and scoped API (education, tasks, reviews).
External contest sources -> intake evidence (verification before use).
GPT / Codex / Claude -> proposed bounded inference interface; external live release remains blocked.
Local Qwen -> isolated development pilot only when resource gate permits.

## 3. C4 containers (current, not target)
- Node.js local HTTP company service: scoped APIs and employee UI.
- Node.js founder portal: separate loopback listener, manual session and technical view. Consolidation into one service is still outstanding.
- SQLite staging store: workspace-scoped records, schema migrations, protected roster credentials outside DB.
- Deterministic management and tools: within the Node process, not independently deployed microservices.
- WSL/Docker local execution candidates: separate processes; production inference not released.

## 4. Component view
Management -> Ops/People/Academy -> Work/Quality/Pipeline -> Knowledge/Finance.
Intake -> evidence -> contest/development stages -> approved task grants.
Tool catalog -> fixed local tools -> receipts -> independent review -> final decision.
Provider planning -> readiness checks -> blocked release. No automatic paid fallback.
Academy and revalidation evidence queries are isolated from write orchestration. See the founder console for current static import relationships and dependency boundaries.

## 5. Runtime and failure modes
Manual start -> management tick -> reconcile expired leases -> route issues -> admit approved deterministic work -> dispatch -> record result -> capture draft -> independent review. No model calls in this lane. WIP cap 2. Foreground mode uses authenticated founder-browser heartbeat and stops after a >5s gap; explicit background mode is independent of browser visibility and is controlled by the hidden local portal host. Both modes use QueryUnbiasedInterruptTime alongside wall-clock elapsed time; a >750ms divergence, >5s event-loop gap, clock rollback, or unavailable awake-clock sample stops the loop. Logout/pagehide only clears the viewing session; the foreground heartbeat lease still stops foreground operation. Background mode has an explicit Stop endpoint and the same eight-hour cap. The background Node mode is integration-tested; the hidden PowerShell launcher is syntax/credential-check tested but has not been started against the user's staging workspace. No physical suspend/resume test was forced. Synchronous cycles cannot be interrupted mid-flight. Unknown external outcomes require reconciliation, not blind retry.

## 6. Data and deployment
Single SQLite staging database, scoped principals and immutable evidence; DPAPI roster on Windows. Local-only loopback services; no public deployment. Restore and migration evidence exists, but this document does not certify production backup, SLOs, capacity or isolation.

## 7. Quality, risks and technical debt
Static import scan is not a complete AST or runtime graph. Inspect cycles and central coupling before adding modules. The single DB and central server require careful boundaries. No independent production security release; model tools and billing gates remain unresolved. Public blog and unified service remain future work. No fabricated throughput, latency, token savings or uptime.

## 8. Architecture decisions
ADR-001: code-first automation. ADR-002: founder-controlled manual operation. ADR-003: separate evidence queries from service orchestration. ADR-009: local-first enterprise runtime boundary. ADR-010: employee provider routing. ADR-011: hidden background founder portal, independent of browser visibility but still gated by explicit Start/Stop. ADR-012: merge iseol into this repo as apps/discord with a separate process. ADR-013: Jebris manifest + HTTP extensions. ADR-014: rule-first AI usage. ADR-015 (accepted; D15): JSON Schema contract versioning. See docs/program/ for the integration program. Future ADRs: single service consolidation, schema ownership, publication approval.
Each decision records context, options, tradeoffs, verification, rollback and approval state.

## References
- C4: https://c4model.com/
- arc42: https://arc42.org/overview/
- Woowahan: https://techblog.woowahan.com/26835/ and https://techblog.woowahan.com/22151/
- Toss: https://toss.tech/article/flink-realtime-frequency-capping
- NAVER D2: https://d2.naver.com/helloworld/2380720


## 9. Observed static inventory - 2026-11-28
145 source modules, 313 distinct local static import edges, no missing references and no cyclic components detected by the scanner. server.mjs imports 30 local modules; store.mjs imports 29. The academy/people/revalidation cycle was removed by extracting read-only qualification and blocking evidence queries into small dependency-free modules. These are static observations, not proof of runtime quality or architectural completeness. Continue reducing central coupling without prematurely introducing distributed services. The architecture test now requires zero static cycles.


## 10. Current system diagram (Mermaid source)

```mermaid
flowchart TD
 Founder[Founder] --> Portal[Local founder portal]
 Staff[Employees and assessors] --> Web[Company web and scoped API]
 Portal --> Session[Manual operation session]
 Session --> Management[Deterministic management]
 Web --> Domains[People / Academy / Work / Quality]
 Management --> Domains
 Management --> Tools[Approved local tools]
 Tools --> Pipeline[Draft capture and review]
 Domains --> DB[(Workspace-scoped SQLite)]
 Pipeline --> DB
 Management --> DB
 Management -. no released inference .-> Gate[Provider readiness gates]
 Gate -. blocked .-> Providers[External models]
```

The diagram records current process boundaries. The portal and company web are separate listeners; they are not two independent businesses or deployed microservices.


## 11. Reusable engineering templates

- ADR-TEMPLATE.md: records context, options, decision, trade-offs, security, operations, verification, rollback and approvals.
- SYSTEM-DESIGN-TEMPLATE.md: covers C4 context/container/component views, data/API contracts, sequences, trust boundaries, reliability, deployment and acceptance.
- TECH-BLOG-TEMPLATE.md: requires evidence-backed claims, limitations, privacy/security review and explicit publication approval.
- CIR-TEMPLATE.md: records the intent, invariants, acceptance criteria and evidence for a behavior change.
- TECH-BLOG-RESEARCH-2026-11-28.md: research synthesis of public Woowahan, Toss Tech and NAVER D2 engineering articles.

The authenticated founder portal exposes these templates through the architecture document index. A draft or template is never treated as approval to implement or publish.

## 12. Department operating model

The generated department handbook is docs/department-operating-model.md. It derives 14 proposed charters and 163 planned role slots from role-slots.json, with mission, outputs, proposed metrics, authority boundaries, collaboration links and role-specific exercises. It explicitly labels all capacity as planned, not staffed, and all KPIs as unmeasured. Regenerate with npm run docs:departments. The accountability matrix is a proposed RACI-style design, not a permission grant.

## 13. Independent academy review packet

ADR-006 defines the immutable written-draft review packet. The exporter reads only eight exact unreviewed stage-one records from the development rehearsal, verifies source digests, omits employee/principal identifiers and credentials, and writes a new 14-file package without overwriting an existing version. The verifier checks the exact inventory and all 13 SHA-256 entries. Commands: npm run export:academy-review and npm run verify:academy-review. The packet is not encrypted, does not authenticate a recipient, does not prove live competence, and does not grant an assessor identity or permission.

## 14. Technical writing and change-intent records

The editorial policy now uses a three-phase record: First Phase before work, N-th Phase during implementation, and Last Phase after work. ADRs capture architecture choices; CIRs capture behavior intent and invariants. Public articles must show the real problem, alternatives, failed attempts, reproducible tests, measured results or explicit lack of production measurement, limitations and publication approvals. See TECH-BLOG-RESEARCH-2026-11-28.md for the source-backed editorial synthesis.
