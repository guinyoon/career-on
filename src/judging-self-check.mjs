import {DomainError, text} from './store.mjs';

const digestPattern = /^[a-f0-9]{64}$/u;
const exact = (record, keys) => record && typeof record === 'object' && !Array.isArray(record)
  && Object.keys(record).length === keys.length && keys.every(key => Object.hasOwn(record, key));
const invalid = message => { throw new DomainError(400, message); };

export function buildJudgingSelfCheck({projectId, projectVersion, briefDigest, criteria, sources, findEvidence}, input) {
  if (!exact(input, ['briefDigest', 'checks']) || typeof input.briefDigest !== 'string' || !digestPattern.test(input.briefDigest)
      || !Array.isArray(input.checks) || input.checks.length > 50) {
    invalid('expected a judging brief digest and up to 50 checks');
  }
  if (input.briefDigest !== briefDigest) throw new DomainError(409, 'judging brief changed');

  const checked = new Map();
  for (const entry of input.checks) {
    if (!exact(entry, ['criterionNumber', 'artifactId', 'digest', 'location'])
        || !Number.isSafeInteger(entry.criterionNumber) || entry.criterionNumber < 1
        || entry.criterionNumber > criteria.length || checked.has(entry.criterionNumber)
        || typeof entry.artifactId !== 'string' || !/^ART-[A-Za-z0-9_-]{1,76}$/u.test(entry.artifactId)
        || typeof entry.digest !== 'string' || !digestPattern.test(entry.digest)) {
      invalid('invalid or duplicate judging check');
    }
    const location = text(entry.location, 200, 'artifact location');
    const artifact = findEvidence(entry.artifactId, entry.digest);
    if (!artifact) throw new DomainError(409, 'judging evidence must be a current accepted contest artifact');
    checked.set(entry.criterionNumber, {...artifact, location});
  }

  return {
    projectId, projectVersion, briefDigest, criteriaStatus: criteria.length ? 'recorded' : 'unknown',
    rows: criteria.map(({criterion, scoring, sourceRevision}, index) => {
      const source = sourceRevision && sources.find(row => row.id === sourceRevision.sourceId && row.digest === sourceRevision.digest);
      const evidence = checked.get(index + 1) ?? null;
      return {criterionNumber: index + 1, criterion, scoring: source ? scoring : 'unknown',
        officialSource: source ? {sourceId: source.id, digest: source.digest, url: source.source_url} : null,
        status: !source ? 'source_unknown' : evidence ? 'evidence_linked' : 'missing_evidence', evidence};
    }),
    scoresPredicted: false,
  };
}
