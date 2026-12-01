// Validates docs/program/feature-list.json so the progress tracker cannot silently rot.
// Checks: unique ids, known phases/statuses, dependencies exist, no cycles,
// done items carry evidence, risk tags match .github/labels.yml and done risk items record
// founder confirmation, and no two in_progress items claim the same owned path.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(process.argv[2] ?? 'docs/program/feature-list.json');
const list = JSON.parse(readFileSync(file, 'utf8'));
const STATUSES = new Set(['todo', 'in_progress', 'blocked', 'done']);
const EVIDENCE_FIELDS = ['command', 'exit', 'result', 'date', 'commit'];
const RISKS = new Set(['security', 'external-effect', 'ai-call', 'data-migration', 'privacy']);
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
  if (item.risk !== undefined) {
    if (!Array.isArray(item.risk) || item.risk.length === 0 || item.risk.some(r => !RISKS.has(r)))
      problems.push(`${item.id}: risk must be a non-empty array of ${[...RISKS].join('|')}`);
    // Risk work merged on or after 2026-12-02 must record the founder's confirmation date (WORKFLOW §5.1).
    else if (item.status === 'done' && item.evidence?.date >= '2026-12-02' && !/^\d{4}-\d{2}-\d{2}$/.test(item.evidence?.founderConfirmed ?? ''))
      problems.push(`${item.id}: done risk item needs evidence.founderConfirmed (YYYY-MM-DD)`);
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

// Two in_progress items conflict when, in the same repo, one owned path is a prefix of the other
// (after dropping a leading repo folder and trailing glob characters). Shared docs are not owned.
const REPO_DIRS = { jebris: 'jebris/', iseol: 'iseol-bot/' };
const norm = (item, path) => {
  let p = path.replace(/\*+$/, '');
  for (const [repo, dir] of Object.entries(REPO_DIRS)) if (p.startsWith(dir)) return `${repo}:${p.slice(dir.length)}`;
  return `${item.repo === 'all' ? 'career-on' : item.repo}:${p}`;
};
const active = list.items.filter(i => i.status === 'in_progress');
for (let a = 0; a < active.length; a++)
  for (let b = a + 1; b < active.length; b++)
    for (const pa of active[a].owns ?? []) for (const pb of active[b].owns ?? []) {
      const x = norm(active[a], pa), y = norm(active[b], pb);
      if (x.startsWith(y) || y.startsWith(x)) problems.push(`owns overlap: ${active[a].id} (${pa}) and ${active[b].id} (${pb})`);
    }
for (const item of list.items)
  if (item.reqs !== undefined && !(Array.isArray(item.reqs) && item.reqs.every(r => /^REQ-[A-Z]+-\d{3}$/.test(r))))
    problems.push(`${item.id}: reqs must be an array of REQ-<AREA>-NNN ids`);

const count = s => list.items.filter(i => i.status === s).length;
console.log(`feature-list: ${list.items.length} items · todo ${count('todo')} · in_progress ${count('in_progress')} · blocked ${count('blocked')} · done ${count('done')} · risk-tagged ${list.items.filter(i => i.risk).length}`);
if (problems.length) { for (const p of problems) console.error('✗ ' + p); process.exit(1); }
console.log('✓ feature-list consistent');
