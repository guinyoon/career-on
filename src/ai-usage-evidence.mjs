import {createAiEvidenceMetadata,nativeArtifact,validateArtifactDeclaration,projectNativeEvidence,submissionSnapshot,projectSubmission,evidenceTotals} from './ai-usage-evidence-ledger.mjs';
import {readActivityRecord} from './activity-ledger.mjs';
import {contestAiUsageEvidenceContext} from './contest-workflow.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {V1Error} from './api-v1/errors.mjs';

const MAX_ROWS = 1000;
const MAX_BYTES = 64 * 1024;
const MAX_INPUT_BYTES = 128 * 1024;

function readBoundedRows(db, workspace, projectId) {
  // Keep the byte preflight and body read in the same SQLite snapshot.
  db.exec('BEGIN');
  try {
    const budget = db.prepare('SELECT count(*) AS rows, coalesce(sum(length(CAST(body AS BLOB))),0) AS bytes FROM (SELECT body FROM activity WHERE workspace=? AND project_id=? ORDER BY occurred_ms, activity_id LIMIT ?)')
      .get(workspace, projectId, MAX_ROWS + 1);
    if (budget.rows > MAX_ROWS || budget.bytes > MAX_INPUT_BYTES) {
      throw new V1Error('unavailable', 'AI evidence input limit exceeded');
    }
    const rows = db.prepare('SELECT * FROM activity WHERE workspace=? AND project_id=? ORDER BY occurred_ms, activity_id LIMIT ?')
      .all(workspace, projectId, MAX_ROWS + 1);
    db.exec('COMMIT');
    return rows;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Declarations come from the ingesting principal, not measured AI use.
export function aiUsageEvidenceRoutes({source, projectsDb, authorizeProject, requireTask, clock = Date.now}) {
  const metadata=source?createAiEvidenceMetadata(source.ledger.db,{clock}):null;
  return [{
    method: 'GET',
    path: /^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/ai-usage-evidence$/u,
    scope: 'activity:read', query:['submissionId'],
    handler({principal, params: [projectId], query}) {
      const workspace = authorizeProject(principal, projectId);
      const rows = readBoundedRows(source.ledger.db, workspace, projectId);
      const items = [];
      const totals = {records: 0, assisted: 0, unassisted: 0, unknown: 0};
      for (const row of rows) {
        const item = readActivityRecord(row);
        requireTask(workspace, projectId, item.taskId);
        if (item.kind !== 'commit' && item.kind !== 'design_version') continue;
        items.push({
          activityId: item.activityId, taskId: item.taskId, kind: item.kind,
          source: item.source, ...(item.repo === undefined ? {file: item.file} : {repo: item.repo}),
          occurredAt: item.occurredAt, url: item.url, digest: item.digest,
          aiAssisted: item.aiAssisted, declarationBasis: 'ingested_activity',
        });
        totals.records++;
        if (item.aiAssisted === true) totals.assisted++;
        else if (item.aiAssisted === false) totals.unassisted++;
        else totals.unknown++;
      }
      const nativeArtifacts=projectNativeEvidence(projectsDb,metadata,workspace,projectId);
      const nativeTotals=evidenceTotals(nativeArtifacts.map(item=>item.aiAssisted));
      const submissionId=query?.get('submissionId');
      if(submissionId&&!/^SUB-[A-Za-z0-9_-]{4,76}$/u.test(submissionId))throw new V1Error('invalid_field','invalid submission identifier');
      const submission=submissionId?projectSubmission(projectsDb,workspace,projectId,metadata.manifest(workspace,projectId,submissionId),items,nativeArtifacts):null;
      const rules = contestAiUsageEvidenceContext(projectsDb, workspace, projectId, clock());
      try { assertNoPersonalData(rules); } catch {
        throw new V1Error('contract_violation', 'stored AI rules cannot be exposed');
      }
      const reasons = ['output_specific_rules_require_review'];
      if(!nativeArtifacts.length||nativeArtifacts.some(item=>item.declarationBasis==='not_declared'))reasons.push('native_artifact_declarations_not_recorded');
      if(nativeArtifacts.some(item=>!item.currentContext))reasons.push('native_artifact_context_not_current');
      if (rules.state !== 'current_approved') reasons.push('current_approved_rules_unavailable');
      if (rules.applicationAiUse === 'application_allowed_with_limits') reasons.push('application_limits_require_review');
      if (!totals.records&&!nativeTotals.records) reasons.push('no_recorded_evidence');
      if (totals.unknown||nativeTotals.unknown) reasons.push('unknown_declarations');
      const body = {
        schemaVersion: 1, projectId,
        coverage: 'recorded_commits_and_design_versions', nativeArtifactCoverage: nativeArtifacts.length?'recorded_declarations_and_unknowns':'not_recorded',
        declarationVerifiedBySystem: false, items, totals, nativeArtifacts,nativeTotals,submission,
        unknownRatio: {numerator: totals.unknown, denominator: totals.records,
          value: totals.records ? totals.unknown / totals.records : null},
        rules,
        comparison: {status: 'needs_review', reasons, complianceVerified: false, outputPermissionVerified: false},
        submissionAuthorized: false, generatedWithAi: false,
      };
      if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BYTES) {
        throw new V1Error('unavailable', 'AI evidence response limit exceeded');
      }
      return {status: 200, headers: {'Cache-Control': 'no-store'}, body};
    },
  }, {
    method:'POST',path:/^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/ai-usage-evidence\/artifacts$/u,
    scope:'activity:ingest',write:true,idempotencyInHandler:true,
    handler({principal,params:[projectId],body,headers}){
      const workspace=authorizeProject(principal,projectId);validateArtifactDeclaration(body);
      const artifact=nativeArtifact(projectsDb,workspace,projectId,body.artifactId);
      if('sha256:'+artifact.digest!==body.digest)throw new V1Error('version_conflict','artifact digest differs');
      return metadata.declare({workspace,projectId,principalId:principal.id,path:`/v1/projects/${projectId}/ai-usage-evidence/artifacts`,key:headers['idempotency-key'],input:body});
    },
  }, {
    method:'POST',path:/^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/ai-usage-evidence\/submissions$/u,
    scope:'activity:ingest',write:true,idempotencyInHandler:true,
    handler({principal,params:[projectId],body,headers}){
      const workspace=authorizeProject(principal,projectId);
      const items=readBoundedRows(source.ledger.db,workspace,projectId).map(readActivityRecord).filter(item=>item.kind==='commit'||item.kind==='design_version');
      for(const item of items)requireTask(workspace,projectId,item.taskId);
      const stored=submissionSnapshot(projectsDb,workspace,projectId,body,items);
      return metadata.bind({workspace,projectId,principalId:principal.id,path:`/v1/projects/${projectId}/ai-usage-evidence/submissions`,key:headers['idempotency-key'],input:body,stored});
    },
  }];
}
