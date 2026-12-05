import {projectCompletedRoutes} from './api-v1/project-completed.mjs';
import {portfolioEvidenceRoutes} from './portfolio-evidence.mjs';
import {aiUsageEvidenceRoutes} from './ai-usage-evidence.mjs';
import {activityContributionRoutes} from './activity-contribution.mjs';
import {activityScrumDraftRoutes} from './activity-scrum-draft.mjs';
import {V1Error} from './api-v1/errors.mjs';
import {parsePrincipals} from './api-v1/principals.mjs';
import {validateActivityBody} from './activity-ledger.mjs';
import {buildPortfolio} from './portfolio.mjs';

const internalId = /^[A-Za-z0-9_-]{1,80}$/u;
const stageName = /^(?:research|plan|audit|package|output-(?:document|prototype|presentation|video|design|data))$/u;
function parseGrants(raw, principalsConfig, extensionManifests) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 64_000) return null;
  const auth = parsePrincipals(principalsConfig, {extensionManifests});
  if (auth.state !== 'ok') return null;
  let entries;
  try { entries = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(entries) || !entries.length || entries.length > 256) return null;
  const grants = new Map();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)
        || Object.keys(entry).sort().join(',') !== 'principalId,projectId,workspace') return null;
    const {principalId, workspace, projectId} = entry;
    const principal = auth.principals.find(value => value.id === principalId);
    if (!principal || !principal.scopes.some(scope => scope === 'activity:read' || scope === 'activity:ingest' || scope === 'portfolio:read')
        || typeof workspace !== 'string' || !internalId.test(workspace)
        || typeof projectId !== 'string' || !internalId.test(projectId)) return null;
    const key = JSON.stringify([principalId, projectId]);
    if (grants.has(key)) return null;
    grants.set(key, workspace);
  }
  return grants;
}
function missing() { throw new V1Error('not_found', 'project or task not found'); }

export function activityRoutes({source, projectsDb, grants: grantsRaw, principalsConfig, extensionManifests, actorGrants, portfolioActorGrants, clock = Date.now}) {
  const grants = parseGrants(grantsRaw, principalsConfig, extensionManifests);
  function requireSource() {
    if (!source || !projectsDb || !grants) throw new V1Error('unavailable', 'activity source is not configured');
  }
  function projectWorkspace(principal, projectId) {
    requireSource();
    const workspace = grants.get(JSON.stringify([principal.id, projectId]));
    if (!workspace || !projectsDb.prepare('SELECT 1 FROM project WHERE workspace=? AND id=?').get(workspace, projectId)) missing();
    return workspace;
  }
  function requireTask(workspace, projectId, taskId) {
    if (taskId === null) return;
    if (!projectsDb.prepare('SELECT 1 FROM task WHERE workspace=? AND project_id=? AND id=?').get(workspace, projectId, taskId)) missing();
  }
  function currentStage(workspace, projectId, taskId) {
    if (taskId === null) return 'unknown';
    const row = projectsDb.prepare(`
      SELECT s.stage FROM contest_stage s
      JOIN project p ON p.workspace=s.workspace AND p.id=s.project_id AND p.version=s.project_version
      JOIN task t ON t.workspace=s.workspace AND t.id=s.task_id AND t.project_id=s.project_id
      WHERE s.workspace=? AND s.project_id=? AND s.task_id=? AND json_extract(p.data, '$.kind')='contest'
    `).get(workspace, projectId, taskId);
    return row && stageName.test(row.stage) ? row.stage : 'unknown';
  }
  function readPage({principal, params: [projectId], query}) {
    const workspace = projectWorkspace(principal, projectId);
    const rawLimit = query.get('limit') ?? '50';
    if (!/^(?:[1-9][0-9]?|100)$/u.test(rawLimit)) throw new V1Error('invalid_field', 'invalid activity limit');
    const page = source.ledger.list({workspace, projectId, kind: query.get('kind'), since: query.get('since'),
      after: query.get('cursor'), limit: Number(rawLimit)});
    return {...page, items: page.items.map(item => {
      requireTask(workspace, projectId, item.taskId);
      return {...item, stage: currentStage(workspace, projectId, item.taskId)};
    })};
  }
  const query = ['kind', 'since', 'cursor', 'limit'];
  return [...projectCompletedRoutes({projectsDb,authorizeProject:projectWorkspace}),...portfolioEvidenceRoutes({source,projectsDb,projectGrants:grants,actorGrants:portfolioActorGrants,authorizeProject:projectWorkspace,requireTask}),...aiUsageEvidenceRoutes({source,projectsDb,authorizeProject:projectWorkspace,requireTask,clock}),...activityContributionRoutes({source,authorizeProject:projectWorkspace,requireTask}),...activityScrumDraftRoutes({source,projectGrants:grants,actorGrants,authorizeProject:projectWorkspace,requireTask,clock}),{
    method: 'POST', path: /^\/v1\/activity$/u, scope: 'activity:ingest', write: true,
    bodyLimit: 1024 * 1024, idempotencyInHandler: true,
    handler({principal, body, headers}) {
      requireSource();
      validateActivityBody(body);
      const resolved = body.items.map(item => {
        const workspace = projectWorkspace(principal, item.projectId);
        requireTask(workspace, item.projectId, item.taskId);
        return {workspace, item};
      });
      return source.ledger.ingestRequest(principal.id, headers['idempotency-key'], body, resolved);
    },
  }, {
    method: 'GET', path: /^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/activity$/u, scope: 'activity:read', query,
    handler(context) { return {status: 200, headers: {'Cache-Control': 'no-store'}, body: readPage(context)}; },
  }, {
    method: 'GET', path: /^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/portfolio$/u, scope: 'activity:read', query,
    handler(context) { return {status: 200, headers: {'Cache-Control': 'no-store'}, body: buildPortfolio(readPage(context))}; },
  }];
}
