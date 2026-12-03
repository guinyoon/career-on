import {createHash} from 'node:crypto';
import {ADAPTER_CATALOG, selectAdapter} from './adapter-catalog.mjs';
import {developmentStageContext} from './development-workflow.mjs';
import {Ops} from './ops.mjs';
import {DomainError} from './store.mjs';

const providerIds = new Set(['codex', 'claude']);
const digest = /^[a-f0-9]{64}$/u;
const commit = /^[a-f0-9]{40}$/u;
const scopeId = /^[A-Za-z0-9_-]{1,80}$/u;
const reviewEvents = new Set(['p4b_simulation_started', 'p4b_simulation_succeeded', 'p4b_simulation_failed',
  'p4b_simulation_cancelled', 'p4b_simulation_timed_out', 'p4b_simulation_stale']);

export const P4B_SANDBOX_POLICY = Object.freeze({
  network: 'none', source: 'read_only', credentials: 'none', inheritedEnvironment: false,
  nonRoot: true, ephemeral: true, automaticMerge: false, automaticDeploy: false, automaticSubmit: false,
  maxPaidKrw: 0, maxOutputBytes: 8_192, maxDurationMs: 10_000,
});

export function selectDevelopmentAdapter(provider) {
  if (!providerIds.has(provider)) throw new DomainError(400, 'unsupported development adapter');
  return selectAdapter(provider);
}

function validateInput(input) {
  if (!input || typeof input !== 'object'
      || Object.keys(input).sort().join(',') !== 'baseCommit,briefDigest,generation,projectVersion,provider,repository,runId,taskVersion'
      || !providerIds.has(input.provider)
      || typeof input.runId !== 'string' || !scopeId.test(input.runId)
      || typeof input.briefDigest !== 'string' || !digest.test(input.briefDigest)
      || typeof input.baseCommit !== 'string' || !commit.test(input.baseCommit)
      || typeof input.repository !== 'string'
      || ![input.generation, input.taskVersion, input.projectVersion].every(value => Number.isSafeInteger(value) && value >= 1)) {
    throw new DomainError(400, 'exact development adapter scope is required');
  }
}

function requireCurrentScope(ops, actor, input) {
  const run = ops.lease(actor, input.runId, input.generation);
  const context = developmentStageContext(ops.db, actor.workspace, run.task_id);
  if (!context || !context.stage.startsWith('build-') || input.taskVersion !== run.task_version
      || input.projectVersion !== context.projectVersion || input.briefDigest !== context.briefDigest
      || !context.brief.repositories.some(repo => repo.url === input.repository && repo.baseCommit === input.baseCommit)) {
    throw new DomainError(409, 'approved development scope is absent or changed');
  }
  return {runId: run.id, generation: run.generation, taskId: run.task_id, taskVersion: run.task_version,
    projectId: context.projectId, projectVersion: context.projectVersion, briefDigest: context.briefDigest,
    provider: input.provider, repository: input.repository, baseCommit: input.baseCommit};
}

function audit(ops, actor, scope, action, detail = {}) {
  if (!reviewEvents.has(action)) throw new Error('invalid development simulation audit action');
  ops.log(actor, scope.runId, action, JSON.stringify({
    generation: scope.generation, taskId: scope.taskId, taskVersion: scope.taskVersion,
    projectVersion: scope.projectVersion, briefDigest: scope.briefDigest, provider: scope.provider,
    baseCommit: scope.baseCommit,
    repositoryDigest: createHash('sha256').update(scope.repository).digest('hex'), ...detail,
  }));
}

function digestDraft(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'draft,externalActions,modelCalled,paidKrw'
      || value.paidKrw !== 0 || value.externalActions !== 0 || value.modelCalled !== false
      || typeof value.draft !== 'string' || !value.draft.trim()
      || Buffer.byteLength(value.draft) > P4B_SANDBOX_POLICY.maxOutputBytes) {
    throw new Error('synthetic response violates the adapter policy');
  }
  return createHash('sha256').update(value.draft, 'utf8').digest('hex');
}

async function runFake(executeFake, input, signal, duration) {
  const controller = new AbortController();
  let cancel;
  const cancellation = new Promise(resolve => {
    cancel = () => { controller.abort(); resolve({status: 'cancelled'}); };
    signal?.addEventListener('abort', cancel, {once: true});
  });
  let timer;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve({status: 'timed_out'}); }, duration);
  });
  try {
    if (signal?.aborted) return {status: 'cancelled'};
    const executed = Promise.resolve().then(() => executeFake(input, {signal: controller.signal}))
      .then(value => ({status: 'succeeded', outputDigest: digestDraft(value)}))
      .catch(() => ({status: 'failed'}));
    return await Promise.race([cancellation, timeout, executed]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

// Test harness only. Uses the existing worker lease and audit log and never publishes a run result.
// The fixture runner sees synthetic input and the required profile; this does not prove native isolation.
export async function exerciseDevelopmentAdapter(store, principal, input, {executeFake, clock = Date.now, signal} = {}) {
  validateInput(input);
  const request = {...input};
  if (typeof executeFake !== 'function' || ADAPTER_CATALOG[request.provider].enabled) {
    throw new DomainError(403, 'only disabled development adapter fixtures are admitted');
  }
  const ops = new Ops(store, {clock});
  const actor = ops.require(principal, 'runtime:worker');
  const scope = ops.tx(() => {
    const current = requireCurrentScope(ops, actor, request);
    const prior = ops.db.prepare(`SELECT 1 FROM run_log WHERE workspace = ? AND run_id = ?
      AND action = 'p4b_simulation_started' AND json_extract(detail, '$.generation') = ?`)
      .get(actor.workspace, current.runId, current.generation);
    if (prior) throw new DomainError(409, 'this lease generation already has an adapter exercise');
    audit(ops, actor, current, 'p4b_simulation_started', {maxPaidKrw: P4B_SANDBOX_POLICY.maxPaidKrw});
    return current;
  });
  const remaining = ops.runRow(actor, scope.runId).lease_until - clock();
  let result = remaining <= 0 ? {status: 'stale'} : await runFake(executeFake,
    Object.freeze({kind: 'synthetic_development_adapter', provider: scope.provider, policy: P4B_SANDBOX_POLICY}),
    signal, Math.min(remaining, P4B_SANDBOX_POLICY.maxDurationMs));
  ops.tx(() => {
    try {
      store.require(actor, 'runtime:worker');
      requireCurrentScope(ops, actor, request);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      result = {status: 'stale'};
    }
    const {status, outputDigest} = result;
    audit(ops, actor, scope, 'p4b_simulation_' + status, outputDigest ? {outputDigest} : {});
  });
  return {...result, runId: scope.runId, generation: scope.generation, paidKrw: 0, externalActions: 0, modelCalled: false};
}
