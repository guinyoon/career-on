import {randomUUID} from 'node:crypto';
import {validateContract} from './contract-validate.mjs';
import {isProposalOpportunityAvailable} from './proposal-drafts.mjs';
import {V1Error, V1_SCHEMA_VERSION} from './api-v1/errors.mjs';
import {bodyDigest} from './api-v1/idempotency.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {EVENT_RETENTION_MS} from './events/log.mjs';

// Additive tables in the dedicated preparation database. Existing v1 drafts
// stay in prep_proposal so older ledgers can be reopened without rewriting them.
const schema = `
  CREATE TABLE IF NOT EXISTS prep_proposal_revision (
    workspace TEXT NOT NULL,
    proposal_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 1),
    document TEXT NOT NULL,
    PRIMARY KEY (workspace, proposal_id, version),
    FOREIGN KEY (workspace, proposal_id) REFERENCES prep_proposal (workspace, proposal_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS prep_decision (
    workspace TEXT NOT NULL,
    decision_id TEXT NOT NULL,
    proposal_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    proposal_digest TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope = 'development'),
    decision TEXT NOT NULL CHECK (decision IN ('approve','rework','reject','defer')),
    idempotency_key TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (workspace, decision_id),
    UNIQUE (workspace, idempotency_key),
    UNIQUE (workspace, proposal_id, version, decision),
    FOREIGN KEY (workspace, proposal_id) REFERENCES prep_proposal (workspace, proposal_id)
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS prep_decision_final
    ON prep_decision (workspace, proposal_id, version) WHERE decision != 'defer';
  CREATE TABLE IF NOT EXISTS prep_pending_work (
    workspace TEXT NOT NULL,
    intent_id TEXT NOT NULL,
    decision_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state = 'pending_manual_review'),
    PRIMARY KEY (workspace, intent_id),
    UNIQUE (workspace, decision_id),
    FOREIGN KEY (workspace, decision_id) REFERENCES prep_decision (workspace, decision_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS prep_work_delivery (
    workspace TEXT NOT NULL,
    intent_id TEXT NOT NULL,
    destination TEXT NOT NULL,
    task_id TEXT,
    PRIMARY KEY (workspace, intent_id),
    FOREIGN KEY (workspace, intent_id) REFERENCES prep_pending_work (workspace, intent_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS prep_decision_event_receipt (
    workspace TEXT NOT NULL,
    decision_id TEXT NOT NULL,
    PRIMARY KEY (workspace, decision_id),
    FOREIGN KEY (workspace, decision_id) REFERENCES prep_decision (workspace, decision_id)
  ) STRICT;
`;

function notFound() {
  throw new V1Error('not_found', 'preparation record not found');
}

function decodeProposal(raw, proposalId, version, opportunityRevision) {
  let proposal;
  try { proposal = JSON.parse(raw); }
  catch { throw new V1Error('contract_violation', 'stored proposal fails its contract'); }
  if (!validateContract('proposal', proposal) || proposal.proposalId !== proposalId ||
      proposal.version !== version || proposal.opportunityRevision !== opportunityRevision) {
    throw new V1Error('contract_violation', 'stored proposal fails its contract');
  }
  const {digest, ...unsigned} = proposal;
  if (digest !== bodyDigest(unsigned)) {
    throw new V1Error('contract_violation', 'stored proposal fails its digest check');
  }
  return proposal;
}

export function createDecisionLedger(db, {workspace, clock, opportunities, preparationWork, decisionEvents}) {
  db.exec(schema);
  const findProposal = db.prepare(`
    SELECT p.document, r.user_ref, r.opportunity_id, r.opportunity_revision
    FROM prep_proposal p JOIN prep_request r ON p.workspace=r.workspace AND p.request_id=r.request_id
    WHERE p.workspace=? AND p.proposal_id=?
  `);
  const latestRevision = db.prepare(`
    SELECT version, document FROM prep_proposal_revision
    WHERE workspace=? AND proposal_id=? ORDER BY version DESC LIMIT 1
  `);
  const findRevision = db.prepare(`
    SELECT document FROM prep_proposal_revision WHERE workspace=? AND proposal_id=? AND version=?
  `);
  const insertRevision = db.prepare('INSERT INTO prep_proposal_revision VALUES(?,?,?,?)');
  const findDecision = db.prepare(`
    SELECT d.decision_id, d.request_digest, d.created_at, w.intent_id FROM prep_decision d
    LEFT JOIN prep_pending_work w ON d.workspace=w.workspace AND d.decision_id=w.decision_id
    WHERE d.workspace=? AND d.idempotency_key=?
  `);
  const finalDecision = db.prepare(`
    SELECT decision FROM prep_decision WHERE workspace=? AND proposal_id=? AND version=? AND decision!='defer'
  `);
  const deferred = db.prepare(`
    SELECT 1 FROM prep_decision WHERE workspace=? AND proposal_id=? AND version=? AND decision='defer'
  `);
  const insertDecision = db.prepare('INSERT INTO prep_decision VALUES(?,?,?,?,?,?,?,?,?,?)');
  const insertIntent = db.prepare("INSERT INTO prep_pending_work VALUES(?,?,?,'pending_manual_review')");

  const delivery = db.prepare('SELECT destination, task_id FROM prep_work_delivery WHERE workspace=? AND intent_id=?');
  const pinDelivery = db.prepare('INSERT INTO prep_work_delivery VALUES(?,?,?,NULL) ON CONFLICT DO NOTHING');
  const recordDelivery = db.prepare('UPDATE prep_work_delivery SET task_id=? WHERE workspace=? AND intent_id=?');

  const decisionEventSent = db.prepare('SELECT 1 FROM prep_decision_event_receipt WHERE workspace=? AND decision_id=?');
  const recordDecisionEvent = db.prepare('INSERT INTO prep_decision_event_receipt VALUES(?,?)');

  function transaction(write) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = write();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function ownedProposal(proposalId, userRef, write = false) {
    const row = findProposal.get(workspace, proposalId);
    if (!row || (!write && row.user_ref !== userRef)) notFound();
    if (row.user_ref !== userRef) throw new V1Error('forbidden', 'proposal belongs to another preparation owner');
    return row;
  }

  function currentProposal(row, proposalId) {
    const latest = latestRevision.get(workspace, proposalId);
    return decodeProposal(latest?.document ?? row.document, proposalId, latest?.version ?? 1, row.opportunity_revision);
  }

  function availableOpportunity(row, now) {
    const latest = opportunities.get(row.opportunity_id);
    if (!isProposalOpportunityAvailable(latest, row.opportunity_id, row.opportunity_revision, now)) {
      throw new V1Error('revision_conflict', 'preparation requires a current open opportunity');
    }
    return latest;
  }

  function deliver(intentId, {proposalId, version, digest, userRef, decisionId, approvedAt}) {
    const saved = delivery.get(workspace, intentId);
    if (saved?.task_id || !preparationWork) return saved?.task_id;

    // Persist the destination before crossing database boundaries. A retry
    // cannot move an intent after its WorkStore transaction may have committed.
    if (!saved) transaction(() => pinDelivery.run(workspace, intentId, preparationWork.destination));
    return transaction(() => {
      const pinned = delivery.get(workspace, intentId);
      if (pinned.task_id) return pinned.task_id;
      if (pinned.destination !== preparationWork.destination) {
        throw new V1Error('unavailable', 'preparation work destination changed');
      }

      const sourceRow=ownedProposal(proposalId,userRef,true);
      const raw=version===1?sourceRow.document:findRevision.get(workspace,proposalId,version)?.document;
      const document=decodeProposal(raw,proposalId,version,sourceRow.opportunity_revision);
      if(document.digest!==digest)throw new V1Error('stale_proposal','approved proposal digest changed');
      const approved = {proposalId, version,...(document.planningKit?{digest,decisionId,approvedAt,planningKit:document.planningKit}:{})};
      let taskId = preparationWork.find(intentId, approved);
      if (!taskId) {
        const row = ownedProposal(proposalId, userRef, true);
        const current = currentProposal(row, proposalId);
        if (current.version !== version || current.digest !== digest) {
          throw new V1Error('stale_proposal', 'preparation work requires the approved proposal version');
        }
        availableOpportunity(row, clock());
        taskId = preparationWork.create(intentId, approved);
      }
      recordDelivery.run(taskId, workspace, intentId);
      return taskId;
    });
  }

  function publishDecision({decisionId, createdAt}) {
    if (!decisionEvents || Date.parse(createdAt) <= clock() - EVENT_RETENTION_MS) return;
    transaction(() => {
      if (decisionEventSent.get(workspace, decisionId)) return;
      decisionEvents.log().append({
        eventId: 'EVT-' + decisionId,
        type: 'decision.recorded',
        subjectRef: {kind: 'decision', id: decisionId},
        occurredAt: createdAt,
      });
      recordDecisionEvent.run(workspace, decisionId);
    });
  }

  function response({decisionId, intentId,createdAt}, approval) {
    const taskId = intentId && deliver(intentId, {...approval,decisionId,approvedAt:createdAt});
    return {schemaVersion: V1_SCHEMA_VERSION, decisionId, createdTaskIds: taskId ? [taskId] : [],
      ...(intentId && !taskId ? {pendingWorkIntentId: intentId} : {})};
  }

  return {
    decide(body) {
      if (!validateContract('decision', body)) throw new V1Error('invalid_field', 'invalid decision');
      const {proposalId, version, scope, decision, userRef, digest, idempotencyKey} = body;
      const requestDigest = bodyDigest(body);
      const result = transaction(() => {
        const row = ownedProposal(proposalId, userRef, true);
        const saved = findDecision.get(workspace, idempotencyKey);
        if (saved) {
          if (saved.request_digest !== requestDigest) {
            throw new V1Error('idempotency_conflict', 'Idempotency-Key was already used with a different decision');
          }
          return {status: 200, decisionId: saved.decision_id, intentId: saved.intent_id, createdAt: saved.created_at};
        }

        const current = currentProposal(row, proposalId);
        if (version !== current.version) {
          throw new V1Error('version_conflict', 'decision requires the current proposal version',
            {details: {latestVersion: current.version}});
        }
        if (digest !== current.digest) throw new V1Error('stale_proposal', 'decision requires the current proposal digest');
        const now = clock();
        const opportunity = availableOpportunity(row, now);
        const args = [workspace, proposalId, version];
        if (finalDecision.get(...args) || (decision === 'defer' && deferred.get(...args))) {
          throw new V1Error('already_decided', 'a decision was already recorded for this proposal version');
        }

        const decisionId = 'DEC-' + randomUUID();
        const createdAt = new Date(now).toISOString();
        insertDecision.run(workspace, decisionId, proposalId, version, digest, scope, decision, idempotencyKey,
          requestDigest, createdAt);
        // The approval and intent are durable before calling the separate WorkStore.
        let intentId;
        if (decision === 'approve' && opportunity.category === 'sw_contest') {
          intentId = 'WINT-' + randomUUID();
          insertIntent.run(workspace, intentId, decisionId);
        }
        return {status: 201, decisionId, intentId, createdAt};
      });
      const reply = response(result, body);
      publishDecision(result);
      return {status: result.status, body: reply,
        ...(result.status === 200 ? {headers: {'Idempotent-Replayed': 'true'}} : {})};
    },

    proposal(proposalId, userRef, version) {
      const row = ownedProposal(proposalId, userRef);
      if (version === null) return currentProposal(row, proposalId);
      const number = Number(version);
      if (number === 1) return decodeProposal(row.document, proposalId, number, row.opportunity_revision);
      const revision = findRevision.get(workspace, proposalId, number);
      if (!revision) notFound();
      return decodeProposal(revision.document, proposalId, number, row.opportunity_revision);
    },

    // Trusted server callers supply the revised document, with server-managed
    // version, timestamp and digest omitted. There is no HTTP publication route.
    publishRevision(proposalId, userRef, expectedVersion, document) {
      return transaction(() => {
        const row = ownedProposal(proposalId, userRef, true);
        const current = currentProposal(row, proposalId);
        if (expectedVersion !== current.version ||
            finalDecision.get(workspace, proposalId, current.version)?.decision !== 'rework') {
          throw new V1Error('version_conflict', 'publication requires rework on the current proposal version');
        }

        const now = clock();
        availableOpportunity(row, now);
        const content = ({digest, version, createdAt, ...rest}) => rest;
        const proposedContent = content(document ?? {});
        const unsigned = {...proposedContent, version: current.version + 1, createdAt: new Date(now).toISOString()};
        const proposal = {...unsigned, digest: bodyDigest(unsigned)};
        if (!validateContract('proposal', proposal) || proposal.proposalId !== proposalId ||
            proposal.opportunityRevision !== current.opportunityRevision ||
            bodyDigest(proposedContent) === bodyDigest(content(current))) {
          throw new V1Error('invalid_field', 'publication requires a valid, changed proposal');
        }
        assertNoPersonalData(proposal);
        insertRevision.run(workspace, proposalId, proposal.version, JSON.stringify(proposal));
        return proposal;
      });
    },
  };
}
