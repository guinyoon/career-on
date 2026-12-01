# ADR-010 — employee identity is independent from model provider

Date: 2026-11-29  
Status: Accepted for the GPT-first rollout

## Context

GUINYOON needs a founder-controlled way to assign different AI providers to different employees while preserving employee role, task ownership, access scopes and audit history. ChatGPT Plus subscription access must not be confused with OpenAI API billing.

## Decision

- Persist one provider assignment per employee in the enterprise database.
- Keep the employee identity stable when its provider changes.
- Start with ChatGPT Plus manual handoff: generate a version-bound task prompt, let the founder choose the model in ChatGPT, and require the founder to paste the result back.
- Keep direct API calls, Codex and Claude disabled until their own admission gates pass.
- Never auto-complete a task or perform an external side effect merely because a model result is accepted.

## Consequences

Positive:
- Provider routing is employee-selectable and auditable.
- No API key, browser cookie or refresh token is needed for the initial GPT workflow.
- The same assignment model can later host separate Codex and Claude adapters.
- Task/project versions, tenant boundaries and review state are explicit.

Trade-offs:
- ChatGPT Plus workflow requires manual copy/paste and does not observe model usage programmatically.
- The founder chooses the exact model in ChatGPT; GUINYOON records a generic ChatGPT Plus assignment.
- A later direct API adapter needs separate billing authorization and credential controls.

## Safety invariants

- Paid budget remains 0 KRW until explicit authorization.
- External execution is false for manual handoff.
- Handoffs are internal-project-only, role-bound and version-bound.
- Model results are untrusted drafts until reviewed.
- Review approval does not complete tasks or release external actions.
