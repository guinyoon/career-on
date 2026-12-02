// P4-A acceptance 3 / REQ-AI-001: rule-decidable paths make zero model calls.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createAiHubAdapter} from '../src/ai-hub.mjs';
import {RULE_ONLY_WORK, RULE_UNDECIDED, routeAiDecision} from '../src/model-routing.mjs';
import {CandidateLedger, validateCandidateBatch} from '../src/intake/candidate-ledger.mjs';
import {CANDIDATE_LEDGER_SCHEMA} from '../src/candidate-ledger-schema.mjs';
import {deriveSourceHealth} from '../src/intake/source-health.mjs';
import {OpportunityRevisionStore} from '../src/opportunity-revision.mjs';
import {routeWork} from '../research/ceo-desk/usage-routing.mjs';

const fixture = (kind, name) => JSON.parse(readFileSync(new URL(`../contracts/v1/fixtures/valid/${kind}/${name}.json`, import.meta.url), 'utf8'));
const clock = () => Date.parse('2026-12-02T03:00:00Z');

// A configured adapter whose transport counts every request, plus a global fetch trap.
function spies(t) {
  const calls = {adapter: 0, transport: 0, global: 0, usage: 0};
  const transport = async () => { calls.transport++; return Response.json({choices: [{message: {content: 'x'}}]}); };
  // Budget gate always open so that only rule-first routing (not the budget) keeps the transport silent.
  const usageGate = {configured: true, canSpend: () => true, onUsage: () => { calls.usage++; }};
  const real = createAiHubAdapter({env: {AIHUB_API_KEY: 'synthetic-spy-key', AIHUB_BASE_URL: 'https://stub.invalid/v1'}, fetch: transport, usageGate});
  const aiHub = {complete: request => { calls.adapter++; return real.complete(request); }};
  const local = {complete: async () => { calls.adapter++; return {ok: true, content: 'x'}; }};
  const original = globalThis.fetch;
  globalThis.fetch = async () => { calls.global++; throw new Error('network disabled in rule-path test'); };
  t.after(() => { globalThis.fetch = original; });
  return {calls, aiHub, local};
}
const modelOptions = {buildRequest: () => ({messages: [{role: 'user', content: 'should not be built'}], maxTokens: 10}), validate: v => v, evaluationApproved: true};

test('existing deterministic intake and opportunity decisions run with zero model calls', async t => {
  const {calls, aiHub, local} = spies(t);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(CANDIDATE_LEDGER_SCHEMA);
  const ledger = new CandidateLedger(db, 'synthetic', {clock});
  const batch = fixture('candidate', 'batch');

  // Intake: contract validation + idempotent record (created, then replayed) decided by code.
  const intake = await routeAiDecision({...modelOptions, kind: 'opportunity_intake', input: batch, aiHub, local,
    rule: b => { validateCandidateBatch(b); return ledger.record(b).status; }});
  assert.deepEqual([intake.status, intake.by, intake.value, intake.modelCalls], ['decided', 'rule', 'created', 0]);
  const dedup = await routeAiDecision({...modelOptions, kind: 'opportunity_deduplication', input: batch, aiHub, local,
    rule: b => ledger.record(b).status});
  assert.equal(dedup.value, 'replayed');

  // Source health is derived from the ledger by code.
  const health = await routeAiDecision({...modelOptions, kind: 'quality_audit', input: null, aiHub, local,
    rule: () => deriveSourceHealth(ledger.exportView()).sources.length >= 0});
  assert.equal(health.by, 'rule');

  // Opportunity revisions and deadline changes are compared by code.
  const store = new OpportunityRevisionStore(db, 'synthetic', {clock});
  const first = await routeAiDecision({...modelOptions, kind: 'deadline_comparison', input: fixture('opportunity', 'revision-1'), aiHub, local,
    rule: input => store.ingest(input).event?.type ?? null});
  const second = await routeAiDecision({...modelOptions, kind: 'deadline_comparison', input: fixture('opportunity', 'revision-2-deadline-changed'), aiHub, local,
    rule: input => store.ingest(input).snapshot.revision});
  assert.equal(first.value, 'opportunity.created');
  assert.equal(second.value, 2);

  // Rule-only work that the rule cannot decide goes to review, never to a model.
  for (const kind of RULE_ONLY_WORK) {
    const r = await routeAiDecision({...modelOptions, kind, aiHub, local, rule: () => RULE_UNDECIDED});
    assert.equal(r.status, 'needs_review', kind);
  }
  assert.deepEqual(calls, {adapter: 0, transport: 0, global: 0, usage: 0});
});

test('every research local_engine work kind is rule-only in product routing', () => {
  const kinds = ['schedule', 'quality_audit', 'official_source_capture', 'opportunity_discovery', 'project_evidence_audit', 'opportunity_intake',
    'opportunity_deduplication', 'eligibility_rule_check', 'deadline_comparison', 'opportunity_notification', 'proposal_decision',
    'run_existing_tests', 'model_output_validation'];
  for (const kind of kinds) {
    assert.equal(routeWork(kind).channel, 'local_engine', kind);
    assert.ok(RULE_ONLY_WORK.includes(kind), kind);
  }
});

test('deterministic intake and opportunity modules do not import any model adapter', () => {
  const seen = new Set();
  const visit = url => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const source = readFileSync(url, 'utf8');
    for (const m of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+\.mjs)['"]/gu)) visit(new URL(m[1], url));
  };
  for (const entry of ['intake/candidate-ledger.mjs', 'intake/cli.mjs', 'intake/source-health.mjs', 'opportunity-revision.mjs', 'intake.mjs', 'import-intake.mjs']) {
    visit(new URL('../src/' + entry, import.meta.url));
  }
  const forbidden = [...seen].filter(href => /\/(?:ai-hub[^/]*|offline-model|provider-contract|eval\/[^/]+)\.mjs$/u.test(href));
  assert.deepEqual(forbidden, []);
  assert.ok(seen.size > 3);
});
