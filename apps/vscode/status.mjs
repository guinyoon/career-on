import {ApiError, redact} from '../mcp/src/http-client.mjs';
import {callTool} from '../mcp/src/tools.mjs';

const kst = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'});
const dayMs = 86_400_000;
const checklistNames = new Map([
  ['recommendation_letter', '추천서'], ['consent_form', '동의서'], ['certificate', '증명서'],
]);
const checklistStates = new Map([['required', '필수'], ['not_required', '불필요'], ['unknown', '미확인']]);

export function validId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/u.test(value) && !value.includes('..');
}

export const validProjectId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/u.test(value);

function plain(value, secret) {
  return typeof value === 'string' ? redact(value, secret)
    .replace(/[\p{C}]/gu, ' ').replaceAll('$(', '＄(').trim().slice(0, 100) : '';
}

function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value) ? ms : null;
}

export function deadlineText(opportunity, now) {
  if (opportunity.state !== 'open' || !Array.isArray(opportunity.deadlines)) return '마감 미확인';
  const application = opportunity.deadlines.filter(deadline => deadline?.type === 'application');
  if (application.length !== 1) return '마감 미확인';
  const [deadline] = application;
  const date = dateValue(deadline.date);
  if (deadline.state !== 'confirmed' || date === null) return '마감 미확인';
  const parts = Object.fromEntries(kst.formatToParts(now).map(({type, value}) => [type, value]));
  const today = dateValue([parts.year, parts.month, parts.day].join('-'));
  const gap = (date - today) / dayMs;
  return gap === 0 ? 'D-day' : gap < 0 ? 'D+' + Math.abs(gap) : 'D-' + gap;
}

async function readTool(run, name, args, context) {
  const result = await run(name, args, context);
  const body = JSON.parse(result.content[0].text);
  return result.isError ? {error: body.error?.code} : {data: body.data};
}

function currentTask(result, projectId, secret) {
  if (result.data?.projectId !== projectId || !Array.isArray(result.data.tasks)) return '업무 조회 불가';
  const task = result.data.tasks.find(row => row?.status === 'in_progress')
    ?? result.data.tasks.find(row => row?.status === 'open');
  return task ? plain(task.title, secret) || plain(task.taskId, secret) || '업무 제목 미확인'
    : result.data.nextCursor ? '업무 조회 불완전' : '진행 중인 업무 없음';
}

async function readCurrentTask(run, projectId, context) {
  const preferred = await readTool(run, 'list_project_tasks', {projectId, status: 'in_progress', limit: 1}, context);
  if (preferred.data?.projectId !== projectId || !Array.isArray(preferred.data.tasks) || preferred.data.tasks.length > 0) return preferred;
  return readTool(run, 'list_project_tasks', {projectId, status: 'open', limit: 1}, context);
}

function checklistText(checklist, opportunity) {
  if (checklist?.opportunityId !== opportunity.opportunityId || checklist?.revision !== opportunity.revision
      || !Array.isArray(checklist?.items)) return [];
  return [...checklistNames].map(([type, name]) => {
    const items = checklist.items.filter(item => item?.type === type);
    return {name, status: items.length === 1 ? checklistStates.get(items[0].status) ?? '미확인' : '미확인'};
  });
}

async function readChecklist(client, id) {
  try {
    return (await client.get('/v1/opportunities/' + encodeURIComponent(id) + '/preparation-checklist')).body;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return null;
  }
}

export async function readStatus(selection, {client, secret, run = callTool, now = new Date()} = {}) {
  const {opportunityId, projectId} = selection;
  if (!validId(opportunityId) || (projectId && !validProjectId(projectId))) throw new Error('invalid selection');
  const context = {client, secret};
  const [opportunity, checklist, work] = await Promise.all([
    readTool(run, 'get_opportunity_deadlines', {opportunityId}, context),
    readChecklist(client, opportunityId),
    projectId ? readCurrentTask(run, projectId, context) : Promise.resolve(null),
  ]);
  const task = work ? currentTask(work, projectId, secret) : '프로젝트 미선택';
  if (!opportunity.data || opportunity.data.opportunityId !== opportunityId) {
    return {title: '공고 조회 불가', deadline: '마감 미확인', task, checklist: []};
  }
  return {
    title: plain(opportunity.data.title, secret) || '공고',
    deadline: deadlineText(opportunity.data, now),
    task,
    checklist: checklistText(checklist, opportunity.data),
  };
}
