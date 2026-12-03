import {readActivityRecord} from './activity-ledger.mjs';

export function activityContributionRoutes({source, authorizeProject, requireTask}) {
  return [{
    method: 'GET',
    path: /^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/activity-contributions$/u,
    scope: 'activity:read',
    handler({principal, params: [projectId]}) {
      const workspace = authorizeProject(principal, projectId);
      const counts = new Map();
      const totals = {commitCount: 0, designVersionCount: 0};
      const rows = source.ledger.db.prepare(`
        SELECT * FROM activity WHERE workspace=? AND project_id=?
        ORDER BY occurred_ms, activity_id
      `).iterate(workspace, projectId);
      for (const row of rows) {
        const item = readActivityRecord(row);
        requireTask(workspace, projectId, item.taskId);
        if (item.kind !== 'commit' && item.kind !== 'design_version') continue;
        const actor = counts.get(item.actorRef) ?? {
          actorRef: item.actorRef, commitCount: 0, designVersionCount: 0,
        };
        if (item.kind === 'commit') {
          actor.commitCount++;
          totals.commitCount++;
        } else {
          actor.designVersionCount++;
          totals.designVersionCount++;
        }
        counts.set(item.actorRef, actor);
      }
      return {
        status: 200,
        headers: {'Cache-Control': 'no-store'},
        body: {
          schemaVersion: 1, projectId, countBasis: 'recorded_events',
          actors: [...counts.keys()].sort().map(actorRef => counts.get(actorRef)),
          totals, generatedWithAi: false,
        },
      };
    },
  }];
}
