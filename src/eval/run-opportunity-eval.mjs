// CLI: opportunity extraction evaluation (P4-A, REQ-AI-013/015/016).
//
//   node src/eval/run-opportunity-eval.mjs --dataset <file.json> [--out <report.json>] [--max-cases 30]
//       Dry run (default): validates the dataset and builds every request. Zero network calls.
//   node src/eval/run-opportunity-eval.mjs --dataset <file.json> --live --approval <reference> [--out ...]
//       Real AI Hub run. Needs AIHUB_API_KEY (and optional AIHUB_BASE_URL, https only) in the environment
//       and a founder approval reference (HANDOVER D21, REQ-OPS-016). Never run without that approval.
//       Spending goes through the P4-C usage ledger at `--data-root` (default .enterprise-data, the same
//       `<dataRoot>/ai-usage/ledger.jsonl` the server uses), so the daily credit budget applies; a case the
//       budget refuses is not sent. A running server reloads that file only on restart [제한].
//
// Exit codes: 0 gate passed (or dry run valid), 1 gate failed or dataset invalid, 2 usage/config error.
// The report never contains the key; prompts are not written either (only case ids and scores).
import {readFileSync, writeFileSync, renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createAiHubAdapter, resolveAiHubConfig} from '../ai-hub.mjs';
import {AiUsageLedger, aiUsageGate} from '../ai-usage.mjs';
import {buildExtractionRequest, runOpportunityEval, validateEvalDataset} from './opportunity-extraction.mjs';

export function parseArgs(argv) {
  const options = {dataset: null, out: null, live: false, approval: null, maxCases: 30, dataRoot: '.enterprise-data'};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(arg + ' needs a value');
      return v;
    };
    if (arg === '--dataset') options.dataset = value();
    else if (arg === '--out') options.out = value();
    else if (arg === '--live') options.live = true;
    else if (arg === '--approval') options.approval = value();
    else if (arg === '--data-root') options.dataRoot = value();
    else if (arg === '--max-cases') {
      options.maxCases = Number(value());
      if (!Number.isInteger(options.maxCases) || options.maxCases < 1 || options.maxCases > 100) throw new Error('--max-cases must be 1..100');
    } else throw new Error('unknown argument: ' + arg);
  }
  if (!options.dataset) throw new Error('--dataset is required');
  if (options.live && (!options.approval || !/^[\w .:/#-]{3,120}$/u.test(options.approval))) throw new Error('--live requires --approval <founder approval reference>');
  return options;
}

function writeReport(file, report) {
  const target = resolve(file);
  writeFileSync(target + '.tmp', JSON.stringify(report, null, 2) + '\n');
  renameSync(target + '.tmp', target);
}

/**
 * @param {string[]} argv
 * @param {{env?:object, stdout?:(s:string)=>void, stderr?:(s:string)=>void, adapterOptions?:object, clock?:()=>number}} io
 *        adapterOptions is for tests only (fake fetch / loopback fake server); it is not reachable from argv.
 */
export async function main(argv = process.argv.slice(2), {env = process.env, stdout = s => process.stdout.write(s),
  stderr = s => process.stderr.write(s), adapterOptions = {}, clock = () => Date.now()} = {}) {
  let options;
  try { options = parseArgs(argv); } catch (error) { stderr(error.message + '\n'); return 2; }
  let dataset;
  try { dataset = JSON.parse(readFileSync(resolve(options.dataset), 'utf8')); } catch { stderr('dataset is not readable JSON\n'); return 2; }
  const check = validateEvalDataset(dataset);
  if (!check.valid) { stderr('invalid dataset:\n' + check.problems.map(p => '  ' + p).join('\n') + '\n'); return 1; }
  const cases = dataset.cases.slice(0, options.maxCases);

  if (!options.live) {
    const planned = cases.map(c => {
      const r = buildExtractionRequest(c);
      return r.refused ? {caseId: c.caseId, refused: r.refused} : {caseId: c.caseId, promptTokensEstimate: r.promptTokensEstimate, maxTokens: r.maxTokens};
    });
    const report = {mode: 'dry_run', datasetId: dataset.datasetId, cases: planned.length, modelCalls: 0,
      refused: planned.filter(p => p.refused).length,
      promptTokensEstimate: planned.reduce((n, p) => n + (p.promptTokensEstimate ?? 0), 0), planned};
    if (options.out) writeReport(options.out, report);
    stdout(JSON.stringify({mode: report.mode, datasetId: report.datasetId, cases: report.cases, refused: report.refused, promptTokensEstimate: report.promptTokensEstimate, modelCalls: 0}) + '\n');
    return 0;
  }

  const config = resolveAiHubConfig(env, {allowLoopbackHttp: adapterOptions.allowLoopbackHttp === true});
  if (!config.configured) { stderr('AI Hub not configured: ' + config.reason + '\n'); return 2; }
  let ledger;
  try { ledger = AiUsageLedger.atDataRoot(resolve(options.dataRoot), {env, clock}); } catch (error) {
    stderr('AI usage ledger unavailable: ' + (error?.code ?? 'error') + '\n'); return 2;
  }
  const gate = aiUsageGate(ledger);
  const usage = [];
  const usageGate = {configured: gate.configured, canSpend: gate.canSpend,
    onUsage: u => { usage.push({cached: u.cached}); return gate.onUsage(u); }};
  const adapter = createAiHubAdapter({...adapterOptions, env, clock, usageGate});
  const startedAt = new Date(clock()).toISOString();
  const run = await runOpportunityEval(dataset, adapter, {clock, maxCases: options.maxCases});
  const report = {mode: 'live', approval: options.approval, startedAt, finishedAt: new Date(clock()).toISOString(),
    provider: 'ai_hub', model: adapter.model, baseUrl: config.baseUrl, ...run,
    usage: {calls: usage.filter(u => !u.cached).length, cachedHits: usage.filter(u => u.cached).length},
    budget: gate.summary()};
  if (options.out) writeReport(options.out, report);
  stdout(JSON.stringify({mode: 'live', datasetId: run.datasetId, summary: run.summary}) + '\n');
  return run.summary.gate.passed ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
