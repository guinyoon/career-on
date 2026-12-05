import {V1Error} from './api-v1/errors.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {activityInstant, readActivityRecord} from './activity-ledger.mjs';

const dayMs = 86_400_000;
const kstOffset = 9 * 60 * 60 * 1000;
const actorId = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const limit = 20;

export function parseActorGrants(raw, projectGrants) {
  if (!(projectGrants instanceof Map) || typeof raw !== 'string' || !raw.trim() || raw.length > 64_000) return null;
  let entries;
  try { entries = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(entries) || !entries.length || entries.length > 256) return null;
  const grants = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)
        || Object.keys(entry).sort().join(',') !== 'actorRef,principalId,projectId,workspace') return null;
    const {principalId, workspace, projectId, actorRef} = entry;
    if (typeof actorRef !== 'string' || !actorId.test(actorRef)
        || typeof principalId !== 'string' || typeof projectId !== 'string' || typeof workspace !== 'string'
        || projectGrants.get(JSON.stringify([principalId, projectId])) !== workspace) return null;
    try { assertNoPersonalData({actorRef}); } catch { return null; }
    const key = JSON.stringify([principalId, workspace, projectId, actorRef]);
    if (grants.has(key)) return null;
    grants.add(key);
  }
  return grants;
}

export function activityScrumDraftRoutes({
  source, projectGrants, actorGrants: rawActorGrants, authorizeProject, requireTask, clock = Date.now,
}) {
  const grants = parseActorGrants(rawActorGrants, projectGrants);
  return [{
    method: 'GET',
    path: /^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/scrum-draft$/u,
    scope: 'activity:read',
    query: ['actorRef', 'date'],
    handler({principal, params: [projectId], query}) {
      const workspace = authorizeProject(principal, projectId);
      if (!source || !grants) throw new V1Error('unavailable', 'activity scrum drafts are not configured');
      const actorRef = query.get('actorRef');
      if (typeof actorRef !== 'string' || !actorId.test(actorRef)) throw new V1Error('invalid_field', 'invalid activity actor');
      if (!grants.has(JSON.stringify([principal.id, workspace, projectId, actorRef]))) {
        throw new V1Error('not_found', 'activity actor not found');
      }
      const date = query.get('date');
      const today = new Date(clock() + kstOffset).toISOString().slice(0, 10);
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(date) || date !== today) {
        throw new V1Error('invalid_field', 'current KST date required');
      }
      const end = activityInstant(date + 'T00:00:00+09:00');
      const start = end - dayMs;
      const sourceDate = new Date(start + kstOffset).toISOString().slice(0, 10);
      const rows = source.ledger.db.prepare(`
        SELECT * FROM activity WHERE workspace=? AND project_id=?
          AND occurred_ms>=? AND occurred_ms<?
          AND json_extract(body, '$.actorRef')=?
          AND kind IN ('commit', 'pr', 'design_version')
        ORDER BY occurred_ms, activity_id LIMIT ?
      `).all(workspace, projectId, start, end, actorRef, limit + 1);
      const did = rows.slice(0, limit).map(row => {
        const item = readActivityRecord(row);
        requireTask(workspace, projectId, item.taskId);
        return {
          text: (item.source === 'github' ? 'GitHub' : 'Figma') + ' ' + item.kind + ' 기록',
          citations: [{activityId: item.activityId, url: item.url}],
        };
      });
      return {
        status: 200, headers: {'Cache-Control': 'no-store'},
        body: {schemaVersion: 1, projectId, actorRef, date, sourceDate, did, generatedWithAi: false,
          truncated: rows.length > limit},
      };
    },
  }];
}
