import { validateContract } from './contract-validate.mjs';
import { DomainError } from './store.mjs';

// Vocabulary for structured eligibility conditions recorded by the verifier.
// The related deadlines describe stages, so an application date cannot stand in for one.
const documentTypes = [
  ['recommendation_letter', 'school_nomination'],
  ['consent_form', 'guardian_consent'],
  ['certificate', 'document_submission']
];

function unknownDeadline(type) {
  return {
    deadlineId: null, type, date: null, datetime: null,
    timezone: 'Asia/Seoul', precision: 'unknown', evidenceRefs: [], state: 'unknown'
  };
}

function relatedDeadlines(deadlines, type) {
  const matches = deadlines.filter(deadline => deadline.type === type);
  if (matches.length === 0) return [unknownDeadline(type)];
  return matches.map(deadline => ({
    ...deadline,
    state: deadline.state === 'confirmed' ? 'confirmed' : 'unknown',
    evidenceRefs: [...deadline.evidenceRefs]
  }));
}

function documentStatus(facts) {
  if (facts.length > 0 && facts.every(fact => fact.verification === 'verified' && fact.value === true)) {
    return 'required';
  }
  if (facts.length > 0 && facts.every(fact => fact.verification === 'verified' && fact.value === false)) {
    return 'not_required';
  }
  return 'unknown';
}

// Accept a revision loaded from the caller's authorized P1-G ledger after source verification.
// Schema validation checks the boundary shape. The verifier owns evidence provenance.
export function buildPreparationChecklist(opportunity) {
  if (!validateContract('opportunity', opportunity) || opportunity.state === 'tombstone') {
    throw new DomainError(400, 'invalid opportunity revision');
  }
  const verified = opportunity.verifiedAt !== null && opportunity.state !== 'needs_review' &&
    opportunity.sourceRefs.some(source => source.kind === 'official');
  const eligibility = verified ? opportunity.eligibility : [];
  const deadlines = verified ? opportunity.deadlines : [];

  const items = documentTypes.map(([type, deadlineType]) => {
    const facts = eligibility.filter(fact => fact.condition === type);
    const status = documentStatus(facts);
    const evidenceRefs = [...new Set(facts.flatMap(fact => fact.evidenceRefs))].sort();
    const related = status === 'required' ? relatedDeadlines(deadlines, deadlineType) : [];
    return {
      type, status, evidenceRefs,
      relatedDeadlines: status === 'unknown' ? [unknownDeadline(deadlineType)] : related
    };
  });

  return {
    opportunityId: opportunity.opportunityId,
    revision: opportunity.revision,
    items,
    schoolNominationDeadlines: relatedDeadlines(deadlines, 'school_nomination')
  };
}
