import {V1Error, V1_SCHEMA_VERSION} from './errors.mjs';
import {assertNoPersonalData} from './personal-data.mjs';

const id = /^[A-Za-z0-9_-]{1,80}$/u;
const states = new Set(['open', 'in_progress', 'blocked', 'in_review', 'rework', 'completed', 'cancelled']);

function parseGrants(raw, principals) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 64_000) return null;
  let entries;
  try { entries = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(entries) || !entries.length || entries.length > 256) return null;
  const grants = new Map();
  for (const entry of entries) {
    if (!entry || Object.keys(entry).sort().join(',') !== 'principalId,projectId,workspace') return null;
    const {principalId, projectId, workspace} = entry;
    if (!principals.some(principal => principal.id === principalId && principal.scopes.includes('team:read'))
        || typeof workspace !== 'string' || !id.test(workspace) || typeof projectId !== 'string' || !id.test(projectId)) return null;
    const key = principalId + '/' + projectId;
    if (grants.has(key)) return null;
    grants.set(key, workspace);
  }
  return grants;
}

function readCursor(value) {
  if (value === null) return '';
  if (!/^[A-Za-z0-9_-]{1,107}$/u.test(value)) throw new V1Error('invalid_field', 'invalid task cursor');
  const decoded = Buffer.from(value, 'base64url').toString('utf8');
  if (!id.test(decoded) || Buffer.from(decoded).toString('base64url') !== value) {
    throw new V1Error('invalid_field', 'invalid task cursor');
  }
  return decoded;
}

function publicTask(row) {
  try {
    assertNoPersonalData({title: row.title}, {location: 'response'});
    return row;
  } catch (error) {
    if (!(error instanceof V1Error) || error.code !== 'personal_data_forbidden') throw error;
    return {...row, title: null};
  }
}

export function projectTaskRoutes({db, projectTaskGrants, principals}) {
  const grants = parseGrants(projectTaskGrants, principals);
  return [{
    method: 'GET',
    path: /^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/tasks$/u,
    scope: 'team:read',
    query: ['status', 'cursor', 'limit'],
    handler: ({principal, params: [projectId], query}) => {
      if (!db || !grants) throw new V1Error('unavailable', 'project task lookup is not configured');
      const workspace = grants.get(principal.id + '/' + projectId);
      if (!workspace || !db.prepare('SELECT 1 FROM project WHERE workspace = ? AND id = ?').get(workspace, projectId)) {
        throw new V1Error('not_found', 'project not found');
      }
      const status = query.get('status');
      const rawLimit = query.get('limit') ?? '50';
      if ((status !== null && !states.has(status)) || !/^(?:[1-9][0-9]?|100)$/u.test(rawLimit)) {
        throw new V1Error('invalid_field', 'invalid task status or limit');
      }
      const limit = Number(rawLimit);
      const after = readCursor(query.get('cursor'));
      const rows = db.prepare(`
        SELECT id AS taskId, json_extract(data, '$.title') AS title, status, due_day AS end, version
        FROM task WHERE workspace = ? AND project_id = ? AND id > ? AND (? IS NULL OR status = ?)
        ORDER BY id LIMIT ?
      `).all(workspace, projectId, after, status, status, limit + 1);
      const tasks = rows.slice(0, limit).map(publicTask);
      return {status: 200, headers: {'Cache-Control': 'no-store'}, body: {
        schemaVersion: V1_SCHEMA_VERSION, projectId, tasks,
        nextCursor: rows.length > limit ? Buffer.from(tasks.at(-1).taskId).toString('base64url') : null,
      }};
    },
  }];
}
