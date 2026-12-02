import { randomBytes } from 'node:crypto';
import { hashToken } from '../src/api-v1/principals.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { makeServer } from '../src/server.mjs';
import { Store } from '../src/store.mjs';
import { OpportunityRevisionStore } from '../src/opportunity-revision.mjs';
import {
  buildPreparationPlan, formatPreparationPlanForDiscord, formatPreparationPlanForIcs
} from '../src/prep-plan.mjs';

const fixture = JSON.parse(readFileSync(new URL(
  '../contracts/v1/fixtures/valid/opportunity/date-only-and-datetime-deadlines.json', import.meta.url
), 'utf8'));

const tasks = [
  { id: 'research', durationMinutes: 60, predecessors: [] },
  { id: 'draft', durationMinutes: 120, predecessors: ['research'] },
  { id: 'collect', durationMinutes: 30, predecessors: ['research'] },
  { id: 'submit', durationMinutes: 15, predecessors: ['draft', 'collect'] }
];
const input = {
  opportunity: fixture,
  deadlineId: 'DL-application-2',
  tasks,
  bufferMinutes: 30
};

test('reverse plans latest windows for a dependency graph with parallel work', () => {
  const plan = buildPreparationPlan(input);
  assert.equal(plan.deadline.datetime, '2026-12-20T18:00:00+09:00');
  assert.equal(plan.planningCutoffAt, '2026-12-20T08:30:00Z');
  assert.equal(plan.estimatedDurationMinutes, 195);
  assert.equal(plan.resourceCapacityModeled, false);
  assert.equal(plan.calendarModeled, false);
  assert.equal(plan.actualDurationVerified, false);
  assert.deepEqual(plan.stages.map(stage => [
    stage.id, stage.startsAt, stage.endsAt, stage.slackMinutes
  ]), [
    ['research', '2026-12-20T05:15:00Z', '2026-12-20T06:15:00Z', 0],
    ['draft', '2026-12-20T06:15:00Z', '2026-12-20T08:15:00Z', 0],
    ['collect', '2026-12-20T07:45:00Z', '2026-12-20T08:15:00Z', 90],
    ['submit', '2026-12-20T08:15:00Z', '2026-12-20T08:30:00Z', 0]
  ]);
  assert.deepEqual(buildPreparationPlan({
    ...input,
    tasks: [...tasks].reverse().map(task => ({ ...task, predecessors: task.predecessors.toReversed() }))
  }), plan);
});

test('uses the selected date-only deadline from the revision ledger', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const ledger = new OpportunityRevisionStore(db, 'synthetic', {
    clock: () => Date.parse('2026-12-02T01:00:00Z')
  });
  ledger.ingest(fixture);
  const plan = buildPreparationPlan({
    ...input,
    opportunity: ledger.get(fixture.opportunityId),
    deadlineId: 'DL-school_nomination-2',
    bufferMinutes: 0
  });
  assert.equal(plan.deadline.date, '2026-12-14');
  assert.equal(plan.deadline.type, 'school_nomination');
  assert.equal(plan.deadline.datetime, null);
  assert.equal(plan.cutoffBasis, 'start_of_deadline_date');
  assert.equal(plan.planningCutoffAt, '2026-12-13T15:00:00Z');
  assert.equal(plan.stages.at(-1).endsAt, '2026-12-13T15:00:00Z');
});

test('fails closed for unverified, non-open, missing or ambiguous deadlines', () => {
  const selected = fixture.deadlines[1];
  const unknown = { ...selected, state: 'unknown', precision: 'unknown',
    date: null, datetime: null, evidenceRefs: [] };
  const conflict = { ...unknown, state: 'conflict', evidenceRefs: ['ev:a', 'ev:b'] };
  for (const opportunity of [
    { ...fixture, verifiedAt: null },
    { ...fixture, state: 'closed' },
    { ...fixture, deadlines: [fixture.deadlines[0]] },
    { ...fixture, deadlines: [selected, selected] },
    { ...fixture, deadlines: [unknown] },
    { ...fixture, deadlines: [conflict] },
    { ...fixture, deadlines: [{ ...selected, datetime: '2026-12-20T18:00:00Z' }] }
  ]) {
    assert.throws(() => buildPreparationPlan({ ...input, opportunity }), /opportunity|deadline/);
  }
});

test('rejects cyclic stage estimates and invalid submission buffers', () => {
  assert.throws(() => buildPreparationPlan({
    ...input,
    tasks: [tasks[0], { ...tasks[1], predecessors: ['collect'] },
      { ...tasks[2], predecessors: ['draft'] }]
  }), /cyclic schedule/);
  for (const bufferMinutes of [-1, 0.5, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => buildPreparationPlan({ ...input, bufferMinutes }), /buffer/);
  }
});

test('Jebris data, Discord timestamps and ICS events carry the same stage intervals', () => {
  const plan = buildPreparationPlan(input);
  const jebris = JSON.parse(JSON.stringify(plan));
  const discord = formatPreparationPlanForDiscord(plan);
  const ics = formatPreparationPlanForIcs(plan);
  assert.deepEqual(discord.allowed_mentions, { parse: [] });
  assert.equal(discord.embeds[0].fields.length, jebris.stages.length);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal(ics.match(/^BEGIN:VEVENT$/gm)?.length, jebris.stages.length);
  assert.ok(ics.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  for (const { id, startsAt, endsAt } of jebris.stages) {
    const field = discord.embeds[0].fields.find(entry => entry.name === id);
    const unix = field.value.match(/<t:(-?\d+):F>/g).map(tag => Number(tag.split(':')[1]));
    assert.deepEqual(unix, [Date.parse(startsAt) / 1000, Date.parse(endsAt) / 1000]);

    const event = ics.split('BEGIN:VEVENT\r\n').find(entry => entry.includes('SUMMARY:' + id + '\r\n'));
    const compact = timestamp => timestamp.replaceAll('-', '').replaceAll(':', '');
    assert.ok(event.includes('DTSTART:' + compact(startsAt) + '\r\n'));
    assert.ok(event.includes('DTEND:' + compact(endsAt) + '\r\n'));
  }
});

test('keeps calendar event identities stable when the deadline is revised', () => {
  const previous = formatPreparationPlanForIcs(buildPreparationPlan(input));
  const moved = { ...fixture.deadlines[1], date: '2026-12-21',
    datetime: '2026-12-21T18:00:00+09:00', changedAtRevision: 2 };
  const revised = formatPreparationPlanForIcs(buildPreparationPlan({
    ...input,
    opportunity: { ...fixture, revision: 2, deadlines: [fixture.deadlines[0], moved] }
  }));
  assert.deepEqual(previous.match(/^UID:.*$/gm), revised.match(/^UID:.*$/gm));
  assert.ok(revised.includes('SEQUENCE:2\r\n'));
  assert.ok(revised.includes('DTEND:20261221T083000Z\r\n'));
  assert.equal(formatPreparationPlanForIcs(buildPreparationPlan(input)), previous);
});

test('authenticated /v1 preparation preview supplies identical stages to all three formats', async t => {
  const token = randomBytes(32).toString('base64url');
  const root = mkdtempSync(join(tmpdir(), 'prep-plan-server-'));
  const preparation = join(root, 'preparation');
  mkdirSync(preparation);
  const store = new Store(join(root, 'enterprise'), {initialize: true});
  const env = {CAREERON_V1_PREPARATION_DIR: preparation, CAREERON_V1_PREPARATION_WORKSPACE: 'synthetic'};
  const principalsConfig = JSON.stringify([{id: 'jebris', tokenSha256: hashToken(token), scopes: ['opportunity:read']}]);
  const server = makeServer(store, {v1: {env, principalsConfig}});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    rmSync(root, {recursive: true, force: true});
  });
  const db = new DatabaseSync(join(preparation, 'preparation.sqlite'));
  let opportunity;
  try {
    const ledger = new OpportunityRevisionStore(db, 'synthetic');
    ledger.ingest(fixture);
    opportunity = ledger.get(fixture.opportunityId);
  } finally {
    db.close();
  }
  const endpoint = 'http://127.0.0.1:' + server.address().port +
    '/v1/opportunities/' + fixture.opportunityId + '/preparation-plan';
  const query = new URLSearchParams({revision: opportunity.revision, deadlineId: input.deadlineId,
    tasks: JSON.stringify(tasks), bufferMinutes: input.bufferMinutes});
  const headers = {Authorization: 'Bearer ' + token};

  assert.equal((await fetch(endpoint + '?' + query)).status, 401);
  const data = await fetch(endpoint + '?' + query, {headers});
  assert.equal(data.status, 200);
  const plan = await data.json();
  assert.deepEqual(plan, buildPreparationPlan({...input, opportunity}));
  assert.equal(data.headers.get('cache-control'), 'no-store');

  const discord = await fetch(endpoint + '?' + query + '&format=discord', {headers});
  assert.equal(discord.status, 200);
  assert.deepEqual(await discord.json(), formatPreparationPlanForDiscord(plan));
  const ics = await fetch(endpoint + '?' + query + '&format=ics', {headers});
  assert.equal(ics.status, 200);
  assert.match(ics.headers.get('content-type'), /^text\/calendar/);
  assert.equal(await ics.text(), formatPreparationPlanForIcs(plan));

  query.set('revision', String(opportunity.revision + 1));
  assert.equal((await fetch(endpoint + '?' + query, {headers})).status, 409);
  query.set('revision', opportunity.revision);
  query.set('tasks', '{');
  assert.equal((await fetch(endpoint + '?' + query, {headers})).status, 400);
  query.set('tasks', JSON.stringify([{...tasks[0], phoneNumber: 'sample'}]));
  assert.equal((await fetch(endpoint + '?' + query, {headers})).status, 422);
});
