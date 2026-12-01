// Generates docs/program/erd/career-on.md from the real schema.
// Creates a throwaway database in a temp directory via the production Store,
// reads sqlite_master + PRAGMA foreign_key_list, and writes a Mermaid ERD.
// Never touches .enterprise-data or any operational database.
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Store } from '../src/store.mjs';

const out = resolve(process.argv[2] ?? 'docs/program/erd/career-on.md');
const tmp = mkdtempSync(join(tmpdir(), 'careeron-erd-'));
try {
  const store = new Store(join(tmp, 'db'), { initialize: true }); // Store requires a not-yet-existing directory
  const db = store.db;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);
  const cols = new Map(), fks = [];
  for (const t of tables) {
    cols.set(t, db.prepare(`PRAGMA table_info("${t}")`).all());
    // A composite foreign key appears as several rows sharing one id; keep it as one relation.
    const byId = new Map();
    for (const fk of db.prepare(`PRAGMA foreign_key_list("${t}")`).all()) {
      const rel = byId.get(fk.id) ?? { from: t, to: fk.table, cols: [] };
      rel.cols.push(fk.from); byId.set(fk.id, rel);
    }
    for (const rel of byId.values()) fks.push({ from: rel.from, to: rel.to, col: rel.cols.join('+') });
  }
  store.close();

  const ident = s => s.replace(/[^A-Za-z0-9_]/g, '_');
  const type = s => (s || 'ANY').split(/[\s(]/)[0].toUpperCase();
  const lines = [];
  lines.push('# 구인윤(career-on) ERD — 자동 생성', '');
  lines.push(`생성: \`node scripts/generate-erd.mjs\` · 테이블 ${tables.length}개 · 외래키 ${fks.length}개`);
  lines.push('실제 스키마(`src/*-schema.mjs`, `store.mjs`)로 임시 DB를 만들어 읽은 결과다. 손으로 고치지 말고 스크립트를 다시 실행한다.', '');
  lines.push('대부분의 테이블은 `workspace` 열로 격리되고, JSON `data` 열에 도메인 값을 담는다. 외래키가 선언되지 않은 논리 관계(예: id 참조)는 아래 그림에 나타나지 않는다.', '');
  lines.push('## 외래키 관계', '', '```mermaid', 'erDiagram');
  const seen = new Set();
  for (const f of fks) {
    const k = `${f.to}>${f.from}>${f.col}`;
    if (seen.has(k)) continue; seen.add(k);
    lines.push(`  ${ident(f.to)} ||--o{ ${ident(f.from)} : "${f.col}"`);
  }
  lines.push('```', '', '## 전체 테이블과 열', '');
  for (const t of tables) {
    lines.push(`### ${t}`, '', '| 열 | 타입 | PK | NOT NULL |', '|---|---|---|---|');
    for (const c of cols.get(t)) lines.push(`| ${c.name} | ${type(c.type)} | ${c.pk ? c.pk : ''} | ${c.notnull ? 'Y' : ''} |`);
    lines.push('');
  }
  mkdirSync(resolve(out, '..'), { recursive: true });
  writeFileSync(out, lines.join('\n'));
  console.log(`ERD written: ${out} (${tables.length} tables, ${fks.length} foreign keys)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
