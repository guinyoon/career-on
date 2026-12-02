// Candidate ledger CLI (P1-D). File/stdin transport until the HTTP /v1 API (P0-10) exists.
//
//   node src/intake/cli.mjs validate < batches.json
//   node src/intake/cli.mjs record [--root .enterprise-data] [--token-file <file>] < batches.json
//   node src/intake/cli.mjs export [--root .enterprise-data] [--token-file <file>] [--out <file>]
//
// Input is one v1 candidate batch or a JSON array of batches. Each batch is its own idempotent unit.
// Exit codes: 0 all created/replayed, 2 at least one invalid batch, 3 at least one 409 conflict
// (never retry a conflict automatically; resubmit a corrected batch under a new batchId), 1 other error.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../store.mjs';
import { CandidateLedger, openCandidateLedgerDatabase, validateCandidateBatch } from './candidate-ledger.mjs';

const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_BATCHES = 100;
const usage = 'Usage: node src/intake/cli.mjs <validate|record|export> [--root <dir>] [--token-file <file>] [--out <file>]';

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!['validate', 'record', 'export'].includes(command)) throw new Error(usage);
  const options = { command, root: '.enterprise-data', tokenFile: null, out: null };
  const names = { '--root': 'root', '--token-file': 'tokenFile', '--out': 'out' };
  for (let index = 0; index < rest.length; index += 2) {
    const name = names[rest[index]], value = rest[index + 1];
    if (!name || typeof value !== 'string' || value.startsWith('--')) throw new Error(usage);
    options[name] = value;
  }
  if (options.out && command !== 'export') throw new Error(usage);
  return options;
}

export function parseBatches(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_INPUT_BYTES) throw new Error('input exceeds ' + MAX_INPUT_BYTES + ' bytes');
  let input;
  try { input = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new Error('input is not valid JSON'); }
  const batches = Array.isArray(input) ? input : [input];
  if (batches.length === 0 || batches.length > MAX_BATCHES) throw new Error('expected 1 to ' + MAX_BATCHES + ' batches');
  return batches;
}

function outcome(batch, error) {
  const batchId = batch && typeof batch === 'object' && typeof batch.batchId === 'string' ? batch.batchId : null;
  if (error?.status === 409) {
    return { batchId, status: 'conflict', error: error.code ?? 'idempotency_conflict', existingDigest: error.existingDigest, receivedDigest: error.receivedDigest };
  }
  if (error?.status === 400 || error?.status === 422) return { batchId, status: 'invalid', error: error.code ?? 'invalid_candidate_batch', message: error.message };
  throw error;
}

export function exitCodeFor(results) {
  if (results.some(r => r.status === 'invalid')) return 2;
  if (results.some(r => r.status === 'conflict')) return 3;
  return 0;
}

/** Runs one batch at a time so a conflict or invalid batch never blocks the other sources of the run. */
export function recordBatches(ledger, batches) {
  return batches.map(batch => {
    try { return ledger.record(batch); } catch (error) { return outcome(batch, error); }
  });
}

export function validateBatches(batches) {
  return batches.map(batch => {
    try {
      validateCandidateBatch(batch);
      return { batchId: batch.batchId, status: 'valid', producer: batch.producer, sourceHealth: batch.sourceHealth, candidates: batch.candidates.length };
    } catch (error) { return outcome(batch, error); }
  });
}

function writeAtomically(file, text) {
  // Readers (the Discord feed) never see a half-written export.
  const temporary = file + '.' + process.pid + '.tmp';
  writeFileSync(temporary, text, { encoding: 'utf8', flag: 'wx' });
  renameSync(temporary, file);
}

function withLedger(options, scope, fn) {
  const root = resolve(options.root);
  const store = new Store(root);
  try {
    const token = readFileSync(options.tokenFile ? resolve(options.tokenFile) : join(root, 'founder.token'), 'utf8').trim();
    const principal = store.require(store.authenticate(token), scope);
    const db = openCandidateLedgerDatabase(root);
    try {
      return fn(new CandidateLedger(db, principal.workspace));
    } finally {
      db.close();
    }
  } finally {
    store.close();
  }
}

export function main(argv = process.argv.slice(2), { stdin = () => readFileSync(0, 'utf8'), stdout = text => process.stdout.write(text) } = {}) {
  const options = parseArgs(argv);
  if (options.command === 'export') {
    const view = withLedger(options, 'work:read', ledger => ledger.exportView());
    const text = JSON.stringify(view, null, 2) + '\n';
    if (options.out) {
      writeAtomically(resolve(options.out), text);
      stdout(JSON.stringify({ out: resolve(options.out), sources: view.sources.length, candidates: view.candidates.length, allSourcesComplete: view.allSourcesComplete }) + '\n');
    } else {
      stdout(text);
    }
    return 0;
  }
  const batches = parseBatches(stdin());
  const results = options.command === 'validate'
    ? validateBatches(batches)
    : withLedger(options, 'work:write', ledger => recordBatches(ledger, batches));
  stdout(JSON.stringify({ results }, null, 2) + '\n');
  return exitCodeFor(results);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : 'candidate ledger CLI failed') + '\n');
    process.exitCode = 1;
  }
}
