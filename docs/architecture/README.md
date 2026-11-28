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
See the founder console for current static import relationships and cyclic dependency groups.

## 5. Runtime and failure modes
Manual start -> management tick -> reconcile expired leases -> route issues -> admit approved deterministic work -> dispatch -> record result -> capture draft -> independent review. No model calls in this lane. WIP cap 2. Sleep/clock gap stops the loop, not a proven OS-level suspend detector. Synchronous cycles cannot be interrupted mid-flight. Unknown external outcomes require reconciliation, not blind retry.

## 6. Data and deployment
Single SQLite staging database, scoped principals and immutable evidence; DPAPI roster on Windows. Local-only loopback services; no public deployment. Restore and migration evidence exists, but this document does not certify production backup, SLOs, capacity or isolation.

## 7. Quality, risks and technical debt
Static import scan is not a complete AST or runtime graph. Inspect cycles and central coupling before adding modules. The single DB and central server require careful boundaries. No independent production security release; model tools and billing gates remain unresolved. Public blog and unified service remain future work. No fabricated throughput, latency, token savings or uptime.

## 8. Architecture decisions
ADR-001: code-first automation. Future ADRs: single service consolidation, provider isolation, schema ownership, publication approval.
Each decision records context, options, tradeoffs, verification, rollback and approval state.

## References
- C4: https://c4model.com/
- arc42: https://arc42.org/overview/
- Woowahan: https://techblog.woowahan.com/26835/ and https://techblog.woowahan.com/22151/
- Toss: https://toss.tech/article/flink-realtime-frequency-capping
- NAVER D2: https://d2.naver.com/helloworld/2380720


## 9. Observed static inventory ? 2026-11-28
138 source modules, 306 distinct local static import edges, no missing references detected by the scanner. One cyclic component: academy.mjs / people.mjs / revalidation.mjs. server.mjs imports 30 local modules; store.mjs imports 29. These are observations, not proof of architectural quality. Prioritize splitting the shared personnel qualification queries from the orchestration classes; do not rewrite the entire application or prematurely introduce distributed services. The architecture test guards against new cyclic components outside this documented legacy group.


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
