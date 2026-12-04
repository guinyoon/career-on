import {draftOpportunityProposals,isProposalOpportunityAvailable} from '../proposal-drafts.mjs';
import {createDecisionLedger} from '../decision-ledger.mjs';
import {validateContract} from '../contract-validate.mjs';
import {OpportunityRevisionStore} from '../opportunity-revision.mjs';
import {DomainError} from '../store.mjs';
import {V1Error, V1_SCHEMA_VERSION} from './errors.mjs';
import {bodyDigest} from './idempotency.mjs';
import {USER_REF} from './personal-data.mjs';
import {planningFeatures} from '../planning-components.mjs';

const schema = `
  CREATE TABLE IF NOT EXISTS prep_request (
    workspace TEXT NOT NULL,
    request_id TEXT NOT NULL,
    user_ref TEXT NOT NULL,
    digest TEXT NOT NULL,
    task_id TEXT NOT NULL,
    opportunity_id TEXT NOT NULL,
    opportunity_revision INTEGER NOT NULL,
    stages TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace, request_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS prep_proposal (
    workspace TEXT NOT NULL,
    proposal_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    document TEXT NOT NULL,
    PRIMARY KEY (workspace, proposal_id),
    UNIQUE (workspace, request_id, ordinal),
    FOREIGN KEY (workspace, request_id) REFERENCES prep_request (workspace, request_id)
  ) STRICT;
`;

function unavailable() {
  throw new V1Error('unavailable', 'preparation ledger is unavailable');
}

function requestNotFound() {
  throw new V1Error('not_found', 'preparation record not found');
}

function requireJebris(principal) {
  if (principal?.id !== 'jebris') throw new V1Error('forbidden', 'Jebris service principal required');
}

function readUserRef(query) {
  const ref = query.get('userRef');
  if (!ref || !USER_REF.test(ref)) throw new V1Error('invalid_field', 'userRef is required');
  return ref;
}

export function createPreparationLedger(db, {workspace, clock = Date.now, preparationWork, decisionEvents, componentSearch=null}) {
  if (typeof workspace !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/u.test(workspace)) {
    throw new TypeError('preparation workspace required');
  }
  const opportunities = new OpportunityRevisionStore(db, workspace, {clock});
  db.exec(schema);

  const find = db.prepare('SELECT user_ref, digest, task_id, updated_at FROM prep_request WHERE workspace=? AND request_id=?');
  const ids = db.prepare('SELECT proposal_id FROM prep_proposal WHERE workspace=? AND request_id=? ORDER BY ordinal');
  const insert = db.prepare('INSERT INTO prep_request VALUES(?,?,?,?,?,?,?,?,?)');
  const insertProposal = db.prepare('INSERT INTO prep_proposal VALUES(?,?,?,?,?)');
  const decisions = createDecisionLedger(db, {workspace, clock, opportunities, preparationWork, decisionEvents});

  function result(requestId, row) {
    return {
      schemaVersion: V1_SCHEMA_VERSION, requestId, taskId: row.task_id,
      state: 'proposal_ready', updatedAt: row.updated_at,
      proposalIds: ids.all(workspace, requestId).map(item => item.proposal_id),
    };
  }

  function accept(body, prepared) {
    if (!validateContract('prep-request', body)) throw new V1Error('invalid_field', 'invalid preparation request');
    const {requestId, userRef, opportunityId, revision} = body;
    const digest = bodyDigest(body);
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = find.get(workspace, requestId);
      let response;
      if (existing) {
        if (existing.user_ref !== userRef || existing.digest !== digest) {
          throw new V1Error('idempotency_conflict', 'preparation request conflicts with a saved request');
        }
        response = {status: 200, body: result(requestId, existing), headers: {'Idempotent-Replayed': 'true'}};
      } else {
        const latest = opportunities.get(opportunityId);
        if (!latest) throw new V1Error('not_found', 'opportunity not found');
        if (!validateContract('opportunity', latest) || latest.opportunityId !== opportunityId) {
          throw new V1Error('contract_violation', 'stored opportunity fails its contract');
        }
        if (latest.revision !== revision) {
          throw new V1Error('revision_conflict', 'preparation requires the current opportunity revision',
            {details: {latestRevision: latest.revision}});
        }
        const createdAt = new Date(clock()).toISOString();
        let draft;
        try {
          draft = draftOpportunityProposals(body, {get: () => latest}, {createdAt, componentSearch:prepared});
        } catch (error) {
          if (error instanceof DomainError && error.status === 409) {
            throw new V1Error('rule_violation', 'opportunity is unavailable for preparation');
          }
          throw error;
        }
        const taskId = 'TSK-' + bodyDigest([workspace, requestId]).slice(7, 47);
        insert.run(workspace, requestId, userRef, digest, taskId, opportunityId, revision,
          JSON.stringify(draft.preparationStages), createdAt);
        draft.proposals.forEach((proposal, ordinal) =>
          insertProposal.run(workspace, proposal.proposalId, requestId, ordinal, JSON.stringify(proposal)));
        response = {status: 201, body: result(requestId, {task_id: taskId, updated_at: createdAt})};
      }
      db.exec('COMMIT');
      return response;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    async prepare(body) {
      if(!validateContract('prep-request',body))throw new V1Error('invalid_field','invalid preparation request');
      let features;
      try{features=planningFeatures(body.features);}catch(error){if(error instanceof DomainError)throw new V1Error('invalid_field','invalid planning features');throw error;}
      const existing=find.get(workspace,body.requestId);
      if(existing){
        if(existing.user_ref!==body.userRef||existing.digest!==bodyDigest(body))throw new V1Error('idempotency_conflict','preparation request conflict');
        return undefined;
      }
      const opportunity=opportunities.get(body.opportunityId);
      if(!opportunity)throw new V1Error('not_found','opportunity not found');
      if(opportunity.revision!==body.revision)throw new V1Error('revision_conflict','current opportunity revision required');
      if(!isProposalOpportunityAvailable(opportunity,body.opportunityId,body.revision,clock()))throw new V1Error('rule_violation','opportunity is unavailable for preparation');
      if(opportunity.category!=='sw_contest'||!componentSearch)return {status:'disabled',byCapability:{}};
      if(db.isTransaction)throw new Error('component search cannot run in a transaction');
      return componentSearch.search(features);
    },
    accept,
    get(requestId, userRef) {
      const row = find.get(workspace, requestId);
      if (!row || row.user_ref !== userRef) requestNotFound();
      return result(requestId, row);
    },
    ...decisions,
  };
}

export function preparationRoutes(ledger) {
  function authorized(principal) {
    requireJebris(principal);
    if (!ledger) unavailable();
    return ledger;
  }
  return [
    {
      method: 'POST', path: /^\/v1\/decisions$/u, scope: 'decision:write', write: true,
      idempotencyKeyField: 'idempotencyKey', idempotencyInHandler: true,
      handler: ({principal, body}) => authorized(principal).decide(body),
    },
    {
      method: 'POST', path: /^\/v1\/prep-requests$/u, scope: 'prep:write', write: true,
      idempotencyKeyField: 'requestId', idempotencyInHandler: true,
      prepare: ({principal,body}) => authorized(principal).prepare?.(body),
      handler: ({principal, body, prepared}) => authorized(principal).accept(body,prepared),
    },
    {
      method: 'GET', path: /^\/v1\/prep-requests\/([A-Za-z0-9_-]{8,80})$/u,
      scope: 'prep:write', query: ['userRef'],
      handler: ({principal, params, query}) => ({
        status: 200, body: authorized(principal).get(params[0], readUserRef(query)),
      }),
    },
    {
      method: 'GET', path: /^\/v1\/proposals\/(PRP-[a-f0-9]{40})$/u,
      scope: 'proposal:read', query: ['userRef', 'version'],
      handler: ({principal, params, query}) => {
        const store = authorized(principal);
        const version = query.get('version');
        if (version !== null && (!/^[1-9][0-9]*$/u.test(version) || !Number.isSafeInteger(Number(version)))) {
          throw new V1Error('invalid_field', 'version must be a positive integer');
        }
        return {status: 200, body: store.proposal(params[0], readUserRef(query), version)};
      },
    },
  ];
}
