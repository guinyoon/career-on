/** Keep logs diagnostic without serializing request URLs, headers, bodies, or error messages. */
export function safeErrorType(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  return /^[A-Za-z][A-Za-z0-9_-]{0,79}$/u.test(error.name) ? error.name : "Error";
}
