# Independent review and approval onboarding

This workflow prepares separate human authority accounts for the local Career On runtime.

## Roles

- `assessor`: `people:assess`, `work:review`. Can assess candidate academy evidence and independently review GPT work.
- `approver`: `people:activate`, `work:approve`. Can activate qualified employees and independently approve GPT results after a separate assessor; cannot grant employee tasks.

The reviewer and approver must be different people. The creator/author cannot review their own GPT result; the GPT reviewer cannot be the final approver. Candidate academy review additionally rejects the candidate author, registrant and enroller.

## Prepare an inactive account

Run from the Career On repository root after the real person's identity, role, competence/authority and conflict-of-interest evidence have been checked:

```powershell
node scripts/provision-review-authority.mjs --prepare --role assessor --name "실제 검수자 이름" --affiliation "소속" --identity-ref "신원 확인 기록 참조" --evidence-ref "자격·경력 증빙 참조" --independence-ref "이해상충 확인 기록"
node scripts/provision-review-authority.mjs --prepare --role approver --name "실제 승인자 이름" --affiliation "소속" --identity-ref "신원 확인 기록 참조" --evidence-ref "승인 권한 증빙 참조" --independence-ref "이해상충 확인 기록"
```

The script creates an inactive principal, stores the token only in Windows Credential Manager, and does not print or write the token to a plaintext file. Prepared identities cannot authenticate until explicitly activated.

## Activate only after manual verification

The administrator must use an active principal with `people:manage` (the existing local administrator is `local-founder-admin`). The flags are explicit human attestations; the script does not independently verify a person's identity or credentials.

```powershell
node scripts/provision-review-authority.mjs --activate --principal-id "ASSESSOR_PRINCIPAL_ID" --verified-by local-founder-admin --identity-verified --independence-verified --competence-verified
node scripts/provision-review-authority.mjs --activate --principal-id "APPROVER_PRINCIPAL_ID" --verified-by local-founder-admin --independent-of "ASSESSOR_PRINCIPAL_ID" --identity-verified --independence-verified --authority-verified
```

The approver activation requires an already activated assessor record and a different display name. This is an administrative attestation, not cryptographic proof of a natural person's identity. Keep the two credentials with their respective humans; never share one account.

## Open the review console

Local review console: `http://127.0.0.1:5186/reviewer`

To copy an activated person's token from Windows Credential Manager to the local clipboard for handoff, run this only when ready to share it securely:

```powershell
node scripts/provision-review-authority.mjs --copy-token --principal-id "PRINCIPAL_ID"
```

Paste the token into the review console. The browser keeps it in tab memory only and clears it on logout/page exit. Do not paste tokens into chat, tickets, source files or contest documents.

## Important boundaries

- Creating an authority identity does not verify competence by itself; the admin must check the referenced evidence and record the attestation.
- Candidate drafts remain unqualified until a genuinely independent assessor reviews the exact attempt digest and all mandatory gates pass. A written stage-one PASS does not prove live model competence or activate a worker.
- A final approval does not complete a task, create a task grant, execute tools, submit a contest entry, send email, deploy code or authorize payment.
- Do not prepare or activate these accounts using synthetic people or the same person in both roles.
