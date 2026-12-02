// Source health CLI (P1-E). Prints per-source collection status as JSON. Read-only.
//
//   node src/intake/source-health-cli.mjs [--root .enterprise-data] [--token-file <file>] [--collector-stats <file>]
//   node src/intake/source-health-cli.mjs --from-export <ledger-export.json> [--collector-stats <file>]
//
// --root/--token-file read the ledger through CandidateLedger#exportView() with a `work:read` principal.
// --from-export reads a saved `node src/intake/cli.mjs export --out` file instead (no ledger access).
// --collector-stats is an optional Discord collector export (`npm run opportunity:export`) whose
// `sourceStats` supplies pages fetched for the same run.
// Exit codes: 0 every expected source completed, 4 at least one source unverified (output still printed),
// 1 usage or read error.
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../store.mjs';
import { CandidateLedger, openCandidateLedgerDatabase } from './candidate-ledger.mjs';
import { deriveSourceHealth, summarizeSourceHealth } from './source-health.mjs';

const MAX_INPUT_BYTES = 16 * 1024 * 1024;
const usage = 'Usage: node src/intake/source-health-cli.mjs [--root <dir>] [--token-file <file>] [--from-export <file>] [--collector-stats <file>]';

export function parseArgs(argv) {
  const options = { root: '.enterprise-data', tokenFile: null, fromExport: null, collectorStats: null };
  const names = { '--root': 'root', '--token-file': 'tokenFile', '--from-export': 'fromExport', '--collector-stats': 'collectorStats' };
  const seen = new Set();
  for (let index = 0; index < argv.length; index += 2) {
    const name = names[argv[index]], value = argv[index + 1];
    if (!name || seen.has(name) || typeof value !== 'string' || value.startsWith('--')) throw new Error(usage);
    seen.add(name);
    options[name] = value;
  }
  if (options.fromExport && (seen.has('root') || seen.has('tokenFile'))) throw new Error(usage);
  return options;
}

function readJson(file, what) {
  if (statSync(resolve(file)).size > MAX_INPUT_BYTES) throw new Error(what + ' exceeds ' + MAX_INPUT_BYTES + ' bytes');
  const text = readFileSync(resolve(file), 'utf8');
  try { return JSON.parse((text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)); } catch { throw new Error(what + ' is not valid JSON'); }
}

function readLedgerView(options) {
  const root = resolve(options.root);
  const store = new Store(root);
  try {
    const token = readFileSync(options.tokenFile ? resolve(options.tokenFile) : join(root, 'founder.token'), 'utf8').trim();
    const principal = store.require(store.authenticate(token), 'work:read');
    const db = openCandidateLedgerDatabase(root);
    try {
      return new CandidateLedger(db, principal.workspace).exportView();
    } finally {
      db.close();
    }
  } finally {
    store.close();
  }
}

export function main(argv = process.argv.slice(2), { stdout = text => process.stdout.write(text) } = {}) {
  const options = parseArgs(argv);
  const view = options.fromExport ? readJson(options.fromExport, 'ledger export') : readLedgerView(options);
  const collectorStats = options.collectorStats ? readJson(options.collectorStats, 'collector stats') : null;
  const report = deriveSourceHealth(view, { collectorStats });
  const summary = summarizeSourceHealth(report);
  stdout(JSON.stringify({ ...report, summary }, null, 2) + '\n');
  return summary.canReportNoNewPostings ? 0 : 4;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : 'source health CLI failed') + '\n');
    process.exitCode = 1;
  }
}
