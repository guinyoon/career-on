# DEV-v1: First-call review fail-closed
Baseline: 3c92ed7. The independent first-call review remains FAIL / NO-GO.
The authenticated account observation is useful, but its successful login, included-usage snapshot, SNI check and empty configured MCP list do not prove model execution safety.

## Change
The JS pilot readiness function now always reports noGo=true and denies eligibility for separate execution review while the seven unresolved audit gates remain. Caller-provided booleans cannot clear those gates. Usage eligibility is still informational and never grants execution. No changes to the Python installed launcher, account, live data, billing or provider requests.

## Exit criteria
Independent evidence is required for relay filesystem isolation, Windows interop denial, encrypted HTTP routing restrictions, effective model tool inventory, integrated failure cleanup, provider-side billing enforcement and independent installed-release integrity. Replace the explicit block only via independently reviewed code tied to authenticated evidence and the exact release. Even then, execution requires a separate authorization.

## Rollback and tests
Revert this feature commit if necessary; the previously documented Python NO-GO remains in force. Do not treat rollback as release approval.
Targeted tests: node --test test/codex-pilot-readiness.test.mjs test/codex-container-preflight.test.mjs (4/4).
Full npm test: 270 total, 265 passed, 0 failed, 5 skipped (environment-dependent tests). No inference or paid operation was invoked.
