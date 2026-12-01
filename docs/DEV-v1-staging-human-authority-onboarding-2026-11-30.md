# V1 staging human authority onboarding — 2026-11-30

This procedure is for the isolated V1 staging workspace `.enterprise-staging / v1-rehearsal`. It does not modify the main `.enterprise-data` database.

## Required people

The eight candidate workers are AI employee candidates, not human reviewers.

Two different real people are required:

- **Assessor** — `people:assess` + `work:review`. Reviews the seven academy stages, performs the final qualification assessment, and independently reviews GPT handoff results.
- **Approver** — `people:activate` + `work:approve`. Activates a qualified employee and performs final GPT-result approval only after a separate assessor/reviewer passes the evidence. These scopes cannot grant employee tasks.
  
The founder/admin is not silently substituted for either person. The system requires different recorded names for assessor and approver, and the founder must attest that the identity, competence/authority and independence evidence were actually checked. The software cannot prove a person's real-world identity or detect undisclosed conflicts.

## Prepare and activate the assessor first

From the repository root:

```powershell
npm run v1:authority:prepare
```

Choose `assessor`, then enter the actual person's name, affiliation, identity evidence reference, competence/experience evidence reference and independence/conflict-check reference.

This creates a **prepared but inactive** principal. The token is stored only as a Windows DPAPI CurrentUser credential under `.enterprise-staging/review-authority/`; it is not printed or written as plaintext.

Then run:

```powershell
npm run v1:authority:activate
```

Enter the principal ID, the existing founder-admin password, and explicitly confirm that the identity, independence and competence evidence were checked.

Copy the active assessor token to the local clipboard only when ready to hand it to that person:

```powershell
npm run v1:authority:copy-token
```

The assessor opens `http://127.0.0.1:5190/academy`, chooses **독립 평가자**, and pastes their token. They can review exact submitted evidence and assess candidates, but cannot activate them. For GPT work, the same assessor opens `http://127.0.0.1:5190/reviewer` with the same token and can independently review submitted results, but cannot perform final approval.

## Prepare and activate a different approver

Repeat `npm run v1:authority:prepare` and choose `approver`. Enter a different real person's name and the evidence of their approval authority. The script refuses an approver whose recorded display name matches the active assessor.

Run `npm run v1:authority:activate`, verify identity, independence and approval authority, then use `npm run v1:authority:copy-token` to hand over the credential securely.

The approver opens the same `/academy` page, chooses **별도 승인자**, and pastes their token. They can see only employees whose seven academy stages and independent assessment have passed. Their token cannot review candidate evidence or grant work tasks. For GPT work, they use `/reviewer` with the same token and can perform final approval only after a different assessor has accepted the result.

## Workflow and safety boundaries

1. Candidate submits a stage response through the existing candidate workflow.
2. Assessor reviews the exact digest and evidence. Unknown or unverifiable claims must be marked `UNVERIFIED`.
3. After all seven stages pass, assessor records the separate five-criterion employee assessment.
4. The different approver activates the employee.
5. Only then can eligible task assignment and the separate GPT Plus handoff flow be used.

A passing training record does not prove live model competence. It does not authorize production execution, external submission, account actions, email, deployment, payment or additional API spend. GPT API budget remains 0 KRW.

The onboarding CLI also supports `npm run v1:authority:abort` to revoke and remove a prepared inactive authority. Do not invent identities or evidence references to make the dashboard green.

If an assessor or approver was prepared before this scope update, do not silently reuse the old single-scope token. Abort the inactive credential and prepare it again so the principal receives both scopes shown above.
