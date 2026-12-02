// Stable /v1 error codes (docs/program/API.md §2.1.4). Clients branch on
// `code`, never on `message`, so codes are part of the contract.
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
  body_limit: 413,
  json_required: 415,
  unsupported_schema_version: 422,
  personal_data_forbidden: 422,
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
