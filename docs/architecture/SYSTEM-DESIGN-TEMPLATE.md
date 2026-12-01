# System design: [system or capability]

Status: discovery | draft | reviewed | approved | implemented
Date: YYYY-MM-DD
Owner role:
Reviewers:
Related ADRs / requirements:

## 1. Executive summary

Problem, proposed approach, current implementation status and key decisions.

## 2. Problem and scope

### User problem
### Goals
### Non-goals
### Actors and stakeholders
### Assumptions and unresolved questions

## 3. Requirements

### Functional requirements
### Quality attributes
Availability, latency, throughput, correctness, privacy, security, maintainability, accessibility and recovery.
### Constraints
Budget, licenses, platforms, data residency, deadlines and external dependencies.

## 4. Context diagram (C4 level 1)

Show users, the system, external systems and trust boundaries. Mark unverified integrations.

## 5. Container diagram (C4 level 2)

For each container, record responsibility, runtime, deployment boundary, data store and communication protocol.

## 6. Component design (C4 level 3)

Responsibilities, public interfaces, dependency direction, ownership and failure boundaries.

## 7. Data design

Entities, relationships, tenancy/workspace scope, lifecycle, provenance, retention, deletion, migrations and sensitive fields.

## 8. API and event contracts

Schemas, validation, authentication, authorization, idempotency, ordering, retries, rate limits and versioning.

## 9. Key sequences and state machines

Include Mermaid sequence diagrams for critical flows and state diagrams for lifecycle transitions. Show denial, timeout, duplicate and unknown-outcome paths.

## 10. Security and privacy

Threat model, trust boundaries, least privilege, secrets, encryption, injection, SSRF, supply chain, audit and abuse cases.

## 11. Reliability and operations

Failure modes, SLOs, health checks, observability, backups, restore, disaster recovery, capacity and incident response.

## 12. Deployment and infrastructure

Environments, topology, network boundaries, identity, configuration, release strategy, rollback and ownership.

## 13. Cost and licensing

Measured cost, forecast, limits, licenses, data usage terms and unverified billing assumptions. Never invent savings.

## 14. Alternatives and trade-offs

Options rejected, reasons, consequences and future migration path.

## 15. Test and acceptance plan

Unit, integration, contract, security, performance, failure-injection and manual acceptance tests. Define evidence required for PASS.

## 16. Rollout and operations handoff

Milestones, feature flags, monitoring, support ownership, runbooks, rollback triggers and approval gates.

## 17. Open questions and decision log

Track each question with owner, due date, evidence required and decision status.

## 18. References

Official documentation, source code, ADRs, standards and research. Include access date and version.
