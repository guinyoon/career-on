// Validates docs/program/feature-list.json so the progress tracker cannot silently rot.
// Checks: unique ids, known phases/statuses, dependencies exist, no cycles,
// done items carry evidence, and no two in_progress items claim the same owned path.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(process.argv[2] ?? 'docs/program/feature-list.json');
const list = JSON.parse(readFileSync(file, 'utf8'));
const STATUSES = new Set(['todo', 'in_progress', 'blocked', 'done']);
const EVIDENCE_FIELDS = ['command', 'exit', 'result', 'date', 'commit'];
const problems = [];
const ids = new Map();

for (const item of list.items) {
  if (ids.has(item.id)) problems.push(`duplicate id ${item.id}`);
  ids.set(item.id, item);
  if (!(item.phase in list.phases)) problems.push(`${item.id}: unknown phase ${item.phase}`);
  if (!STATUSES.has(item.status)) problems.push(`${item.id}: unknown status ${item.status}`);
  if (!Array.isArray(item.acceptance) || item.acceptance.length === 0) problems.push(`${item.id}: acceptance required`);
  if (item.status === 'done') {
    const missing = EVIDENCE_FIELDS.filter(k => item.evidence?.[k] === undefined || item.evidence?.[k] === '');
    if (missing.length) problems.push(`${item.id}: done without evidence fields ${missing.join(',')}`);
  }
}
for (const item of list.items)
  for (const dep of item.depends_on) if (!ids.has(dep)) problems.push(`${item.id}: unknown dependency ${dep}`);

const state = new Map();
const visit = (id, path) => {
  if (state.get(id) === 1) { problems.push(`dependency cycle ${[...path, id].join(' > ')}`); return; }
  if (state.get(id) === 2) return;
  state.set(id, 1);
  for (const dep of ids.get(id)?.depends_on ?? []) visit(dep, [...path, id]);
  state.set(id, 2);
};
for (const id of ids.keys()) visit(id, []);

const claimed = new Map();
for (const item of list.items.filter(i => i.status === 'in_progress'))
  for (const path of item.owns ?? []) {
    if (claimed.has(path)) problems.push(`owns conflict on ${path}: ${claimed.get(path)} and ${item.id}`);
    claimed.set(path, item.id);
  }

const count = s => list.items.filter(i => i.status === s).length;
console.log(`feature-list: ${list.items.length} items · todo ${count('todo')} · in_progress ${count('in_progress')} · blocked ${count('blocked')} · done ${count('done')}`);
if (problems.length) { for (const p of problems) console.error('✗ ' + p); process.exit(1); }
console.log('✓ feature-list consistent');
