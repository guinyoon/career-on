import {CandidateLedger} from './candidate-ledger.mjs';
import {deriveSourceHealth} from './source-health.mjs';

export function readCollectionStatus(db, workspace, {clock = Date.now} = {}) {
  const ledger = new CandidateLedger(db, workspace, {clock});
  const report = deriveSourceHealth(ledger.exportView({includeDuplicateGroups: false}));
  return {
    latestRunAt: report.latestRunAt,
    sources: report.sources.map(({producer, label, status, lastAttemptAt, lastSuccessAt, pagesFetched, candidateCount}) =>
      ({producer, label, status, lastAttemptAt, lastSuccessAt, pagesFetched,
        candidateCount: status === 'missing' || status === 'not_run' ? null : candidateCount})),
  };
}
