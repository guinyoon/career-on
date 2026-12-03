import {V1Error} from '../api-v1/errors.mjs';
import {USER_REF, assertNoPersonalData} from '../api-v1/personal-data.mjs';
import {parsePrincipals, requireScope} from '../api-v1/principals.mjs';
import {projectTaskRoutes} from '../api-v1/project-tasks.mjs';
import {bodyDigest} from '../api-v1/idempotency.mjs';
import {publicDevlogRoute} from './devlog-public.mjs';

export const DEVLOG_INTENTS = Object.freeze(['devlog.pr_summary', 'devlog.team_activity',
  'devlog.progress', 'devlog.design_changes', 'devlog.remaining', 'devlog.ci_status']);
const id = /^[A-Za-z0-9_-]{1,80}$/u;
const invalid = () => { throw new V1Error('invalid_field', 'invalid devlog request'); };
const unavailable = () => { throw new V1Error('unavailable', 'devlog lookup unavailable'); };
const missing = () => { throw new V1Error('not_found', 'project not found'); };
const boundedSet = (map, key, value) => {
  if (!map.has(key) && map.size >= 128) map.delete(map.keys().next().value);
  map.set(key, value);
};
function snapshot(db, read) {
  if (!db) return read();
  if (db.isTransaction) unavailable();
  db.exec('BEGIN');
  try { const value = read(); db.exec('COMMIT'); return value; }
  catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
}

function bindings(raw, principals) {
  try {
    if (typeof raw !== 'string' || raw.length > 64_000) return null;
    const list = JSON.parse(raw), result = new Map();
    if (!Array.isArray(list) || !list.length || list.length > 128) return null;
    for (const entry of list) {
      if (!entry || Object.keys(entry).sort().join(',') !== 'principalId,projectIds,userRef,workspace'
          || !principals.some(p => p.id === entry.principalId && p.scopes.includes('activity:read'))
          || !USER_REF.test(entry.userRef) || typeof entry.workspace !== 'string' || !id.test(entry.workspace) || !Array.isArray(entry.projectIds)
          || !entry.projectIds.length || entry.projectIds.length > 20
          || !entry.projectIds.every(value => typeof value === 'string' && id.test(value))
          || new Set(entry.projectIds).size !== entry.projectIds.length) return null;
      const key = JSON.stringify([entry.principalId, entry.userRef]);
      if (result.has(key)) return null;
      result.set(key, {projectIds: entry.projectIds, workspace: entry.workspace});
    }
    return result;
  } catch { return null; }
}

function request(body) {
  if (!body || Object.keys(body).sort().join(',') !== 'intent,locale,outputs,schemaVersion,slots,userRef'
      || body.schemaVersion !== 1 || !DEVLOG_INTENTS.includes(body.intent)
      || !USER_REF.test(body.userRef) || body.locale !== 'ko-KR'
      || !Array.isArray(body.outputs) || !body.outputs.length || body.outputs.length > 2
      || new Set(body.outputs).size !== body.outputs.length
      || body.outputs.some(output => !['voice', 'card'].includes(output))
      || !body.slots || typeof body.slots !== 'object' || Array.isArray(body.slots)
      || Object.keys(body.slots).some(key => key !== 'projectId')
      || (body.slots.projectId !== undefined && (typeof body.slots.projectId !== 'string' || !id.test(body.slots.projectId)))) invalid();
}

function collect(handler, context, filters = {}) {
  const items = [], cursors = new Set();
  let cursor = null;
  do {
    const query = new URLSearchParams({...filters, limit: '100'});
    if (cursor) query.set('cursor', cursor);
    const page = handler({...context, query}).body;
    const batch = page.items ?? page.tasks;
    if (!Array.isArray(batch) || items.length + batch.length > 1000) unavailable();
    items.push(...batch);
    cursor = page.nextCursor;
    if (cursor !== null && (typeof cursor !== 'string' || !cursor || cursors.has(cursor))) unavailable();
    cursors.add(cursor);
    if (cursor && items.length >= 1000) unavailable();
  } while (cursor);
  return items;
}

function mondayKst(now) {
  const local = new Date(now + 9 * 3600_000);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()
    - (local.getUTCDay() + 6) % 7) - 9 * 3600_000;
}

/** Read-only extension. Existing activity/task routes recheck the project grant on every call.
 * Optional enrichment and summarization are synchronous injected test ports, never HTTP clients.
 * Production defaults use only F-1 metadata and deterministic Korean templates, with zero AI calls.
 */
export function devlogRoutes({activity, db, activityDb = null, env, principalsConfig, extensionManifests, clock = Date.now,
  readPullRequest = null, summarize = null, github = null}) {
  const auth = parsePrincipals(principalsConfig, {extensionManifests});
  const links = bindings(env.CAREERON_V1_DEVLOG_BINDINGS, auth.principals);
  const grantList = key => { try { const list = JSON.parse(env[key]); return Array.isArray(list) ? list : []; } catch { return []; } };
  const activityGrants = grantList('CAREERON_V1_ACTIVITY_PROJECT_GRANTS');
  const taskGrants = grantList('CAREERON_V1_PROJECT_TASK_GRANTS');
  const sameWorkspace = (grants, principalId, projectId, workspace) => grants.some(grant =>
    grant.principalId === principalId && grant.projectId === projectId && grant.workspace === workspace);
  const activityRead = activity.find(route => route.method === 'GET' && route.path.test('/v1/projects/fixture/activity'))?.handler;
  const taskRead = projectTaskRoutes({db, projectTaskGrants: env.CAREERON_V1_PROJECT_TASK_GRANTS,
    principals: auth.principals})[0].handler;
  const cache = new Map(), designSeen = new Map();
  const route = {method: 'POST', path: /^\/v1\/ext\/devlog$/u, scope: 'activity:read', readBody: true,
    handler({principal, body}) {
      request(body);
      if (!links || !activityRead) unavailable();
      const link = links.get(JSON.stringify([principal.id, body.userRef]));
      if (!link) missing();
      const {projectIds, workspace} = link;
      if (body.slots.projectId && !projectIds.includes(body.slots.projectId)) missing();
      // Validate all offered choices with the same authoritative route, never expose config-only IDs.
      const available = body.slots.projectId ? [body.slots.projectId] : projectIds;
      for (const projectId of available) {
        if (!sameWorkspace(activityGrants, principal.id, projectId, workspace)) unavailable();
        activityRead({principal, params: [projectId], query: new URLSearchParams({limit: '1'})});
      }
      const response = (speech, data) => {
        assertNoPersonalData({speech, data}, {location: 'response'});
        return {status: 200, headers: {'Cache-Control': 'no-store'}, body: {schemaVersion: 1,
          intent: body.intent, speech, data, generatedWithAi: false}};
      };
      if (available.length > 1) return response('어느 프로젝트인지 골라 주세요. ' + available.slice(0, 3).join(', '),
        {needsProject: true, projectIds: available.slice(0, 3), moreProjects: available.length > 3});
      const projectId = available[0], context = {principal, params: [projectId]};
      const now = clock();
      const taskIntent = body.intent === 'devlog.progress' || body.intent === 'devlog.remaining';
      const filters = body.intent === 'devlog.team_activity' ? {since: new Date(mondayKst(now)).toISOString()}
        : body.intent === 'devlog.pr_summary' ? {kind:'pr',since:new Date(now - 7 * 86400_000).toISOString()}
        : body.intent === 'devlog.ci_status' ? {kind:'ci',since:new Date(now - 7 * 86400_000).toISOString()}
        : {kind:'design_version'};
      const items = taskIntent ? [] : snapshot(activityDb, () => collect(activityRead, context, filters))
        .filter(item => Date.parse(item.occurredAt) <= now);
      const scope = [principal.id, body.userRef, workspace, projectId];
      const data = {projectId, records: [], facts: {}, summaryStatus: 'template'};
      let lines, designUpdate = null;
      if (body.intent === 'devlog.progress' || body.intent === 'devlog.remaining') {
        requireScope(principal, 'team:read');
        if (!sameWorkspace(taskGrants, principal.id, projectId, workspace)) unavailable();
        const {tasks, stages} = snapshot(db, () => ({tasks: collect(taskRead, context), stages: db.prepare(`SELECT s.task_id AS taskId,s.stage FROM contest_stage s
          JOIN project p ON p.workspace=s.workspace AND p.id=s.project_id AND p.version=s.project_version
          WHERE s.workspace=? AND s.project_id=? AND json_extract(p.data,'$.kind')='contest'`).all(workspace, projectId)}));
        const completed = tasks.filter(task => task.status === 'completed').length;
        const stageByTask = new Map(stages.filter(row => /^(?:research|plan|audit|package|output-(?:document|prototype|presentation|video|design|data))$/u.test(row.stage))
          .map(row => [row.taskId, row.stage]));
        const counts = new Map();
        for (const task of tasks) {
          const stage = stageByTask.get(task.taskId) ?? 'unknown';
          const count = counts.get(stage) ?? {stage, total:0, completed:0};
          count.total++; if(task.status === 'completed') count.completed++;
          counts.set(stage,count);
        }
        data.stages = [...counts.values()];
        data.facts = {total: tasks.length, completed};
        if (body.intent === 'devlog.progress') lines = [`업무 ${tasks.length}개 중 ${completed}개 완료했어요.`,
          ...data.stages.map(stage => `${stage.stage === 'unknown' ? '단계 미확인' : stage.stage}: ${stage.total}개 중 ${stage.completed}개 완료예요.`)];
        else {
          const open = tasks.filter(task => !['completed', 'cancelled'].includes(task.status));
          const today = new Date(now + 9 * 3600_000).toISOString().slice(0,10);
          const dated = open.filter(task => /^\d{4}-\d{2}-\d{2}$/u.test(task.end ?? ''));
          const dates = dated.map(task => task.end).filter(day => day >= today).sort();
          const deadline = dates[0] ?? null;
          const remaining = deadline ? dated.filter(task => task.end <= deadline) : open;
          const overdue = dated.filter(task => task.end < today).length;
          const unscheduled = open.length - dated.length;
          data.facts = {...data.facts, remaining: remaining.length, allRemaining:open.length,
            nearestDeadline: deadline, overdue, unscheduled};
          data.tasks = remaining;
          lines = [`가장 가까운 업무 마감은 ${deadline ?? '미확인'}이에요. ${deadline ? '이 마감까지' : '전체'} 남은 업무는 ${remaining.length}개예요. 기한 초과 ${overdue}개, 마감 미확인 ${unscheduled}개예요.`,
            ...remaining.slice(0,3).map(task => `${typeof task.title === 'string' && task.title.length <= 100 ? task.title : task.taskId}: ${task.status}이에요.`),
            ...(remaining.length > 3 ? [`나머지 ${remaining.length - 3}개는 목록에서 확인해 주세요.`] : [])];
        }
      } else {
        let selected = items;
        if (body.intent === 'devlog.team_activity') selected = items.filter(item => Date.parse(item.occurredAt) >= mondayKst(now));
        if (body.intent === 'devlog.pr_summary') {
          // A PR's activity can recur; count distinct canonical PR URLs, keeping the latest receipt.
          selected = [...new Map(items.filter(item => item.kind === 'pr').map(item => [item.url, item])).values()];
        }
        if (body.intent === 'devlog.ci_status') selected = items.filter(item => item.kind === 'ci');
        if (body.intent === 'devlog.design_changes') {
          const key = JSON.stringify(scope), prior = designSeen.get(key);
          const designs = items.filter(item => item.source === 'figma' && item.kind === 'design_version');
          selected = designs.filter(item => !prior?.has(item.digest));
          designUpdate = [key, new Set(designs.map(item => item.digest))];
          data.facts.firstCheck = !prior;
        }
        data.records = selected.map(item => ({activityId: item.activityId, actorRef: item.actorRef,
          source: item.source, repo: item.repo ?? null,
          occurredAt: item.occurredAt, kind: item.kind, url: item.url, stage: item.stage,
          digest: item.digest, aiAssisted: item.aiAssisted}));
        data.facts.count = selected.length;
        if (body.intent === 'devlog.pr_summary') {
          for (const [index, item] of selected.entries()) {
            const extra = readPullRequest?.(item);
            if (extra && (!/^[a-f0-9]{40,64}$/u.test(extra.headSha ?? '') || !['open', 'closed', 'merged'].includes(extra.state)
                || typeof extra.authorRef !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u.test(extra.authorRef))) unavailable();
            Object.assign(data.records[index], {state: extra?.state ?? 'unknown', headSha: extra?.headSha ?? null,
              authorRef: extra?.authorRef ?? 'unknown'});
          }
          lines = [`최근 7일 기록된 PR은 ${selected.length}개예요.`, ...data.records.map(record =>
            `PR 작성자는 ${record.authorRef === 'unknown' ? '미확인' : record.authorRef}, 상태는 ${record.state === 'unknown' ? '미확인' : record.state}이에요.`)];
        } else if (body.intent === 'devlog.ci_status') lines = [`최근 7일 CI 기록은 ${selected.length}건이에요. 성공·실패 상태와 실패 단계·로그는 이 원장에 없어 확인하지 못했어요.`];
        else if (body.intent === 'devlog.design_changes') lines = [data.facts.firstCheck
          ? `첫 확인이에요. 기록된 디자인 버전은 ${selected.length}건이에요.` : `지난 확인 뒤 새 디자인 버전은 ${selected.length}건이에요.`];
        else lines = [`이번 주 월요일부터 지금까지 팀 활동은 ${selected.length}건이에요.`];
      }
      const speech = lines.join(' ');
      // Never silently truncate a supposedly complete voice answer.
      if (speech.length > 1300) unavailable();
      const result = response(speech, data);
      if (Buffer.byteLength(JSON.stringify(result.body), 'utf8') > 60 * 1024) unavailable();
      const maySummarize = summarize && body.intent === 'devlog.pr_summary' && data.records.length
        && data.records.every(record => record.headSha);
      if (maySummarize) {
        const key = bodyDigest(['devlog-v1', ...scope, body.intent, data]);
        let summary = cache.get(key);
        if (!summary) {
          try {
            const proposed = summarize(Object.freeze({lines: Object.freeze([...lines]),
              maxTokens: 300, intent: body.intent, cacheKey: key}));
            // Only a permutation of the verified sentences is accepted. No new facts or omissions.
            if (Array.isArray(proposed) && proposed.length === lines.length
                && JSON.stringify([...proposed].sort()) === JSON.stringify([...lines].sort())) {
              summary = proposed.join(' ');
              boundedSet(cache, key, summary);
            }
          } catch { /* Invalid/unavailable summaries use the verified template. */ }
        }
        if (summary) Object.assign(result.body, {speech: summary, generatedWithAi: true,
          data: {...data, summaryStatus: 'verified'}});
      }
      // Update the view marker only after a valid complete response, per linked user/project.
      if (designUpdate) boundedSet(designSeen, ...designUpdate);
      return result;
    }};
  return [github ? publicDevlogRoute(route,github,{clock}) : route];
}
