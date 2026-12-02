// Scholarship / student-support source parsers (P1-I).
//
// These producers are kept in their own list instead of SOURCE_REGISTRY (../source-registry.mjs): that
// registry is pinned one to one to the Discord collector's COLLECTOR_SOURCE_SLUGS by
// test/intake-source-registry.test.mjs, and these sources have no Discord collector. None of them is
// expected, so a run without them never blocks or claims a clean run; when a batch from one of them is
// recorded, source health reports it as an unexpected source under its raw producer id (source-health.mjs
// reads display names from SOURCE_REGISTRY only; scholarshipSourceLabel below gives the Korean name).
//
// Collection transport is out of scope: each parser turns a saved response into candidate records.
import { BOKJIRO_CENTRAL_SLUG, parseBokjiroCentralResponse } from './bokjiro-central.mjs';
import { KOSAF_AID_SLUG, parseKosafAidResponse } from './kosaf-aid.mjs';
import { parseYouthcenterPolicyResponse, YOUTHCENTER_POLICY_SLUG } from './youthcenter-policy.mjs';

export { buildCandidateBatch } from './candidate.mjs';

export const SCHOLARSHIP_PRODUCER_PREFIX = 'careeron.intake.';

const entry = (slug, label, format, parse) => Object.freeze({
  producer: SCHOLARSHIP_PRODUCER_PREFIX + slug, slug, label, expected: false, format, parse,
});

export const SCHOLARSHIP_SOURCES = Object.freeze([
  entry(KOSAF_AID_SLUG, '한국장학재단 학자금지원정보', 'json', parseKosafAidResponse),
  entry(YOUTHCENTER_POLICY_SLUG, '온통청년 청년정책', 'json', parseYouthcenterPolicyResponse),
  entry(BOKJIRO_CENTRAL_SLUG, '복지로 중앙부처복지서비스', 'xml', parseBokjiroCentralResponse),
]);

/** Registry entry for a scholarship producer, or null. */
export function scholarshipSource(producer) {
  return SCHOLARSHIP_SOURCES.find(s => s.producer === producer) ?? null;
}

/** Display name; an unknown producer keeps its raw id. */
export function scholarshipSourceLabel(producer) {
  return scholarshipSource(producer)?.label ?? producer;
}
