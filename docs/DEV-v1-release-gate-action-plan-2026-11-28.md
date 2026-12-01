# V1 release-gate action plan

Date: 2026-11-28
Status: NO-GO. This plan describes evidence required to reconsider a future release; it does not grant execution authority.

## 1. Codex and model execution gates

| Gate | Current state | Required independent evidence | Release stop condition |
|---|---|---|---|
| Relay filesystem isolation | UNVERIFIED | Exact runtime mount and identity boundary, no host/private workspace access, positive allowed-read and negative denied-read/write controls | Any host path, credential or cross-workspace access |
| Windows interop denial | UNVERIFIED | A supported native sandbox backend with a successful allowed-read control plus denied Windows interop, read and write tests | Sandbox backend unavailable or any control ambiguous |
| Provider HTTP route | UNVERIFIED | Exact proxy/routing configuration, certificate and SNI validation, allowlist and denial tests bound to the candidate artifact | Direct or unapproved network route remains possible |
| Effective model tool inventory | UNVERIFIED | Complete runtime-generated inventory of every model-visible tool, including nested tool surfaces, bound to the exact session | Any tool surface omitted or unverifiable |
| Host-injected tool surface | UNVERIFIED | Independent proof that collaboration, host functions and hidden tool injection are absent or constrained by an enforceable policy | Host-provided tool can escape the approved worker boundary |
| Integrated failure cleanup | UNVERIFIED | Crash, timeout, cancellation, OOM, network-loss and partial-output tests; process, container, cgroup and temporary-data cleanup receipts | Any orphan process, live credential or ambiguous retry |
| Production egress enforcement | UNVERIFIED | Independent network-level deny/allow evidence from the exact production-equivalent runtime | Egress can bypass the approved route |
| Provider billing enforcement | UNVERIFIED | Provider-side auto-recharge state, included-usage policy, zero-credit state and hard spend ceiling verified independently | Any unknown charge path, credit purchase or unbounded retry |
| Signed reviewer attestation | UNVERIFIED | Real independent reviewer identity, separately enrolled Ed25519 key, artifact/environment/evidence binding, revocation and one-use approval | Author, implementer or founder self-approves independent review |
| Installed release integrity | UNVERIFIED | Independently reproduced or verified installed launcher/runtime hashes, signed provenance and protected update path | Installed bytes differ from reviewed artifact |

### Existing evidence that is not sufficient

- Empty configured MCP lists do not prove the complete model-visible tool inventory.
- Disabled CLI feature flags do not prove hidden or host-injected tools are absent.
- A successful authentication or synthetic one-token call does not prove worker isolation.
- WSL-native checks do not automatically prove the Windows native sandbox boundary.
- A signed receipt from an unverified key does not prove reviewer independence.
- A local quota snapshot does not prove provider-side billing enforcement.
- A green test suite does not certify production security.

### Release procedure

1. Freeze and hash the exact candidate artifact and environment.
2. Collect evidence for each gate from the runtime that will actually execute.
3. Have an independent reviewer inspect the evidence and the exact artifact.
4. Enroll and verify the reviewer's key out of band; preserve revocation and identity records.
5. Re-run negative controls and integrated failure cleanup after any environment or artifact change.
6. Record a separate founder release decision. A successful review does not automatically start a worker.
7. Keep execution, external network access and spend disabled unless each separate policy explicitly permits them.

No gate may be cleared by changing a boolean, accepting a model-generated claim, weakening a test, or reusing evidence from a different artifact or runtime.

## 2. Human staffing and academy blockers

| Blocker | Current observation | Required human action |
|---|---|---|
| Independent stage-1 assessors | Eight development-generated written training drafts await review; zero eligible assessor identities | Recruit or enroll a genuinely independent assessor, verify identity and scope, then assess each original submission |
| D-R004 eligibility role | Missing for eight intake tasks | Approve a recruitment/enrollment plan, verify role-specific training and independent assessment, then grant only the exact scoped task |
| Task-grant approver | Zero active approver identities | Enroll a separate authorized person and verify the scope and conflict-of-interest rules |
| Artifact reviewer | Zero active reviewer identities | Enroll an independent reviewer who did not author the artifact |
| Final approver | Zero active final-approval identities | Enroll a separate final approver; preserve the founder's reserved decisions |

No candidate is promoted and no role credential is created by this plan. A training specification is not evidence of competence.

## 3. Local model readiness

Qwen 0.5B and 1.5B remain development-only. The latest host sample had 1,806 MiB free RAM and no current temperature reading. The last stale LHM sample was 74 C Core Max and cannot satisfy a live resource gate. Do not start the model, reclaim memory by killing user applications, or lower thresholds to obtain a green result.

## 4. Contest delivery readiness

The synthetic workflow verifies staged DOCX, PPTX, XLSX, PNG and MP4 generation plus package inspection. It does not establish the official format, eligibility, AI policy, originality or attendance requirements of a real competition.

For every real intake:
- verify the latest official notice, amendments, FAQ and original application form;
- record applicant-specific facts only from an authorized source;
- verify exact local deadline time and timezone;
- confirm AI-use, copyright, privacy and in-person requirements;
- require independent review and founder approval before any external contact or submission.

## 5. Current decision

**NO-GO remains.** The passing local tests establish tested software behavior only. They do not clear any of the ten model-release gates, create missing human roles, authorize a provider call, authorize spend, or approve production deployment.
