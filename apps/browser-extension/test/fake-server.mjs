// Loopback fake of POST /v1/candidates/batches. Binds 127.0.0.1 on an ephemeral port; records requests.
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';

// Synthetic token (test-only, not a real credential). Same shape as a /v1 bearer token.
export const SYNTHETIC_TOKEN = 'synthetic_X7_token_0123456789abcdefABCDEF';

const json = (res, status, body, headers = {}) => {
  const text = JSON.stringify(body);
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text), ...headers});
  res.end(text);
};
export const envelope = (code, message = code, retryable = false) => ({schemaVersion: 1, error: {code, message, retryable}, correlationId: '0b0e5c1e-1111-4222-8333-944455556666'});

export async function startFake(t, override = null) {
  const requests = [];
  const receipts = new Map();
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    requests.push({method: req.method, path: req.url, headers: req.headers, body: text});
    if (override) return override(req, res, text);
    if (req.method !== 'POST' || req.url !== '/v1/candidates/batches') return json(res, 404, envelope('not_found'));
    if (req.headers.authorization !== 'Bearer ' + SYNTHETIC_TOKEN) return json(res, 401, envelope('unauthorized', 'bad token ' + (req.headers.authorization ?? '')));
    const body = JSON.parse(text);
    if (req.headers['idempotency-key'] !== body.batchId) return json(res, 400, envelope('invalid_field'));
    const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
    const outcome = {schemaVersion: 1, batchId: body.batchId, payloadDigest: digest, accepted: body.candidates.length, duplicates: 0, rejected: []};
    const seen = receipts.get(body.batchId);
    if (seen && seen !== digest) return json(res, 409, envelope('idempotency_conflict'));
    if (seen) return json(res, 200, outcome, {'Idempotent-Replayed': 'true'});
    receipts.set(body.batchId, digest);
    return json(res, 201, outcome);
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise(ok => server.close(ok)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {origin, base: {origin, pathPrefix: ''}, requests, receipts, json};
}
