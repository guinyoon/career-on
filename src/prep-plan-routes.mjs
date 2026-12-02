import {V1Error} from './api-v1/errors.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {validateContract} from './contract-validate.mjs';
import {buildPreparationPlan, formatPreparationPlanForDiscord, formatPreparationPlanForIcs} from './prep-plan.mjs';

const formats = new Map([
  ['json', {render: plan => plan}],
  ['discord', {render: formatPreparationPlanForDiscord}],
  ['ics', {render: formatPreparationPlanForIcs, contentType: 'text/calendar; charset=utf-8'}],
]);

function readInteger(raw, field, pattern) {
  const value = Number(raw);
  if (!pattern.test(raw) || !Number.isSafeInteger(value)) {
    throw new V1Error('invalid_field', field + ' must be an integer in range', {details: {field}});
  }
  return value;
}

function readTasks(raw) {
  if (!raw || raw.length > 10_000) {
    throw new V1Error('invalid_field', 'tasks must contain a bounded JSON array');
  }
  let tasks;
  try {
    tasks = JSON.parse(raw);
  } catch {
    throw new V1Error('invalid_field', 'tasks must be valid JSON');
  }
  assertNoPersonalData({tasks}, {location: 'query'});
  return tasks;
}

export function preparationPlanRoutes(opportunities, opportunityIdPattern) {
  return [{
    method: 'GET',
    path: new RegExp('^/v1/opportunities/' + opportunityIdPattern + '/preparation-plan$', 'u'),
    scope: 'opportunity:read',
    query: ['revision', 'deadlineId', 'tasks', 'bufferMinutes', 'format'],
    handler: ({params: [id], query}) => {
      const revision = readInteger(query.get('revision'), 'revision', /^[1-9][0-9]{0,15}$/u);
      const bufferMinutes = readInteger(query.get('bufferMinutes') ?? '0', 'bufferMinutes', /^(0|[1-9][0-9]{0,15})$/u);
      const deadlineId = query.get('deadlineId');
      if (!deadlineId) throw new V1Error('invalid_field', 'deadlineId is required');
      const format = formats.get(query.get('format') ?? 'json');
      if (!format) throw new V1Error('invalid_field', 'format must be json, discord, or ics');
      const tasks = readTasks(query.get('tasks'));

      const opportunity = opportunities.get(id, {revision: null});
      if (!opportunity) throw new V1Error('not_found', 'opportunity not found');
      if (!validateContract('opportunity', opportunity) || opportunity.opportunityId !== id) {
        throw new V1Error('contract_violation', 'stored opportunity does not satisfy the v1 contract');
      }
      if (opportunity.revision !== revision) {
        throw new V1Error('revision_conflict', 'preparation planning requires the current opportunity revision',
          {details: {latestRevision: opportunity.revision}});
      }

      let plan;
      try {
        plan = buildPreparationPlan({opportunity, deadlineId, tasks, bufferMinutes});
      } catch {
        throw new V1Error('rule_violation', 'planning requires an open verified opportunity, a confirmed deadline, and a valid schedule');
      }

      const headers = {'Cache-Control': 'no-store'};
      if (format.contentType) headers['Content-Type'] = format.contentType;
      return {status: 200, body: format.render(plan), headers};
    },
  }];
}
