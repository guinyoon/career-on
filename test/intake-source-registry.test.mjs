// P1-D3: the backend source registry must name exactly the producers the Discord collector emits.
// apps/* is read as text only; root src/ and tests never import workspace code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COLLECTOR_PRODUCER_PREFIX, EXPECTED_SOURCES, SOURCE_DISPLAY_NAMES, SOURCE_REGISTRY, knownSource, sourceDisplayName,
} from '../src/intake/source-registry.mjs';

const collectorFile = new URL('../apps/discord/src/services/opportunity-candidates.ts', import.meta.url);

/** Parses `COLLECTOR_SOURCE_SLUGS = { "label": "slug", ... }` and `CANDIDATE_PRODUCER_PREFIX = "..."` from the TS source. */
function discordCollectorSlugs() {
  const text = readFileSync(collectorFile, 'utf8');
  const block = /export const COLLECTOR_SOURCE_SLUGS = \{([^}]*)\}/u.exec(text);
  assert.ok(block, 'COLLECTOR_SOURCE_SLUGS not found in ' + collectorFile.pathname);
  const pairs = [...block[1].matchAll(/"([^"]+)"\s*:\s*"([^"]+)"/gu)].map(([, label, slug]) => [label, slug]);
  // Every non-blank line of the object must be one parsed pair: an unparsed entry would hide a drift.
  const entries = block[1].split('\n').map(line => line.trim()).filter(Boolean);
  assert.equal(pairs.length, entries.length, 'unparsed COLLECTOR_SOURCE_SLUGS entry: ' + entries.join(' | '));
  const prefix = /export const CANDIDATE_PRODUCER_PREFIX = "([^"]+)"/u.exec(text)?.[1];
  assert.ok(prefix, 'CANDIDATE_PRODUCER_PREFIX not found');
  return { pairs, prefix };
}

test('registry matches the Discord collector slugs, prefix and display names one to one', () => {
  const { pairs, prefix } = discordCollectorSlugs();
  assert.equal(prefix, COLLECTOR_PRODUCER_PREFIX);
  assert.deepEqual(
    SOURCE_REGISTRY.map(s => [s.label, s.slug]),
    pairs,
    'src/intake/source-registry.mjs and apps/discord COLLECTOR_SOURCE_SLUGS must list the same sources in the same order',
  );
  for (const source of SOURCE_REGISTRY) assert.equal(source.producer, prefix + source.slug);
});

test('the seven portal collectors are expected; GPT research is known but optional', () => {
  assert.deepEqual(EXPECTED_SOURCES.map(p => SOURCE_DISPLAY_NAMES[p]), ['위비티', '씽굿', '콘테스트코리아', '올콘', '링커리어', '대티즌', '스펙토리']);
  assert.equal(knownSource('iseol.collector.gpt-research').expected, false);
  assert.equal(sourceDisplayName('iseol.collector.gpt-research'), 'GPT 리서치');
  assert.equal(knownSource('plugin.collector.unknown'), null);
  assert.equal(sourceDisplayName('plugin.collector.unknown'), 'plugin.collector.unknown', 'unknown producers keep their raw id');
  assert.equal(sourceDisplayName('__proto__'), '__proto__');
  assert.ok(Object.isFrozen(SOURCE_REGISTRY) && SOURCE_REGISTRY.every(Object.isFrozen) && Object.isFrozen(EXPECTED_SOURCES));
});
