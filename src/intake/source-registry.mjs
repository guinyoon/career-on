// Known candidate producers (P1-D3). The backend owns this list; source health (source-health.mjs) and any
// other reader take the expected sources and display names from here instead of repeating them.
//
// Producer ids follow the Discord collector: CANDIDATE_PRODUCER_PREFIX + COLLECTOR_SOURCE_SLUGS[label] in
// apps/discord/src/services/opportunity-candidates.ts. Root src/ must not import from apps/*, so the list is
// repeated here and test/intake-source-registry.test.mjs reads that TypeScript file as text to pin both
// lists together.
//
// `expected: true` marks the seven portal collectors (REQ-OPP-001) that must complete before a clean run may
// be claimed. GPT research leads only appear when supplied, so that producer is known (it has a display name)
// but not expected. Producers that are not listed here are still reported by readers, under their raw id.

export const COLLECTOR_PRODUCER_PREFIX = 'iseol.collector.';

const entry = (slug, label, expected) => Object.freeze({ producer: COLLECTOR_PRODUCER_PREFIX + slug, slug, label, expected });

export const SOURCE_REGISTRY = Object.freeze([
  entry('wevity', '위비티', true),
  entry('thinkcontest', '씽굿', true),
  entry('contestkorea', '콘테스트코리아', true),
  entry('allcon', '올콘', true),
  entry('linkareer', '링커리어', true),
  entry('detizen', '대티즌', true),
  entry('spectory', '스펙토리', true),
  entry('gpt-research', 'GPT 리서치', false),
]);

/** Producers that must complete the latest run before "새 공고 없음" may be said, in display order. */
export const EXPECTED_SOURCES = Object.freeze(SOURCE_REGISTRY.filter(s => s.expected).map(s => s.producer));

/** Display name per known producer. */
export const SOURCE_DISPLAY_NAMES = Object.freeze(Object.fromEntries(SOURCE_REGISTRY.map(s => [s.producer, s.label])));

/** Registry entry for a producer, or null for an unknown producer. */
export function knownSource(producer) {
  return SOURCE_REGISTRY.find(s => s.producer === producer) ?? null;
}

/** Display name; an unknown producer is shown under its raw id, never hidden. */
export function sourceDisplayName(producer) {
  return Object.hasOwn(SOURCE_DISPLAY_NAMES, producer) ? SOURCE_DISPLAY_NAMES[producer] : producer;
}
