// Stable /v1 error codes (docs/program/API.md §2.1.4). Clients branch on
// `code`, never on `message`, so codes are part of the contract.
//
// Codes in use that API.md §2.1.4 does not list yet (coordinator updates the table):
//   P0-10  idempotency_key_required 400  write without Idempotency-Key
//          method_not_allowed       405  known path, other method (Allow header)
//          personal_data_forbidden  422  personal field/value in a body or query (never echoed)
//          internal_error           500  unexpected server failure (not replayed)
//          contract_violation       500  stored record fails its own v1 contract; nothing is sent
//   P0-12  rate_limited             429  repeated bad tokens from one client address (Retry-After)
//          rule_violation           422  well-formed request that breaks a business rule
//   P0-11  cursor_expired           409  event cursor older than retention or from another feed epoch
// Listed in API.md but not used yet (added when a route needs them):
// source_unavailable.
export const V1_SCHEMA_VERSION = 1;

export const ERROR_CODES = Object.freeze({
  invalid_json: 400,
  unknown_field: 400,
  invalid_field: 400,
  idempotency_key_required: 400,
  unauthorized: 401,
  forbidden: 403,
  scope_required: 403,
  not_found: 404,
  method_not_allowed: 405,
  idempotency_conflict: 409,
  revision_conflict: 409,
  version_conflict: 409,
  stale_proposal: 409,
  already_decided: 409,
  cursor_expired: 409,
  body_limit: 413,
  json_required: 415,
  unsupported_schema_version: 422,
  personal_data_forbidden: 422,
  rule_violation: 422,
  rate_limited: 429,
  internal_error: 500,
  contract_violation: 500,
  unavailable: 503,
});

export class V1Error extends Error {
  constructor(code, message, {details, headers, retryable = false} = {}) {
    super(message);
    if (!Object.hasOwn(ERROR_CODES, code)) throw new Error('Unknown v1 error code: ' + code);
    this.code = code;
    this.status = ERROR_CODES[code];
    this.details = details;
    this.headers = headers;
    this.retryable = retryable;
  }
}

/** Build the error envelope. Messages are fixed strings chosen by the server, never echoed input. */
export function errorEnvelope(error, correlationId) {
  const body = {code: error.code, message: error.message, retryable: error.retryable};
  if (error.details !== undefined) body.details = error.details;
  return {schemaVersion: V1_SCHEMA_VERSION, error: body, correlationId};
}
