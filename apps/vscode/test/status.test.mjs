import test from 'node:test';
import assert from 'node:assert/strict';
import {loadConfig} from '../../mcp/src/config.mjs';
import {createApiClient} from '../../mcp/src/http-client.mjs';
import {callTool} from '../../mcp/src/tools.mjs';
import {deadlineText, readStatus} from '../status.mjs';
import extension from '../extension.cjs';

const secret = 'synthetic_token_for_vscode_tests_000001';
const selection = {opportunityId: 'OPP-1', projectId: 'PRJ-1'};
const now = new Date('2026-12-03T15:15:00Z');
const opportunity = {
  opportunityId: selection.opportunityId, revision: 4, state: 'open', title: '합성 공모전 $(warning) ' + secret,
  deadlines: [{type: 'application', date: '2026-12-04', state: 'confirmed'}],
};

function fixture(revision = 4) {
  const seen = [];
  const config = loadConfig({CAREERON_MCP_BASE_URL: 'http://127.0.0.1:8787', CAREERON_MCP_TOKEN: secret});
  const client = createApiClient({...config, fetchImpl: async (url, request) => {
    seen.push(url.pathname);
    assert.equal(request.method, 'GET');
    assert.equal(request.redirect, 'manual');
    assert.equal(request.headers.Authorization, 'Bearer ' + secret);
    if (url.pathname === '/v1/projects/PRJ-1/tasks') {
      assert.equal(url.searchParams.get('limit'), '1');
      const tasks = url.searchParams.get('status') === 'open' ? [{taskId: 'TASK-1', status: 'open', title: '현재 업무'}] : [];
      return Response.json({projectId: selection.projectId, tasks});
    }
    if (url.pathname.endsWith('/preparation-checklist')) {
      return Response.json({opportunityId: selection.opportunityId, revision, items: [
        {type: 'recommendation_letter', status: 'required'}, {type: 'consent_form', status: 'not_required'},
      ]});
    }
    return Response.json(opportunity);
  }});
  return {client, secret, now, seen};
}

test('reads current project task, opportunity deadline and checklist', async () => {
  const options = fixture();
  const status = await readStatus(selection, options);
  assert.deepEqual(options.seen.sort(), ['/v1/opportunities/OPP-1', '/v1/opportunities/OPP-1/preparation-checklist',
    '/v1/projects/PRJ-1/tasks', '/v1/projects/PRJ-1/tasks']);
  assert.equal(status.task, '현재 업무');
  assert.equal(status.deadline, 'D-day');
  assert.deepEqual(status.checklist.map(({status}) => status), ['필수', '불필요', '미확인']);
  assert.equal(status.title.includes(secret) || status.title.includes('$('), false);
});

test('preserves deadline state without presenting an inconsistent checklist revision', async () => {
  const options = fixture(5);
  const status = await readStatus(selection, {...options, run: (name, args, context) => {
    if (name !== 'list_project_tasks') return callTool(name, args, context);
    assert.deepEqual(args, {projectId: 'PRJ-1', status: 'in_progress', limit: 1});
    return {content: [{type: 'text', text: JSON.stringify({data: {projectId: 'PRJ-1', tasks: [
      {status: 'in_progress', title: '합성 업무'},
    ]}})}], isError: false};
  }});
  assert.equal(status.deadline, 'D-day');
  assert.equal(status.task, '합성 업무');
  assert.deepEqual(status.checklist, []);
  assert.equal(deadlineText({...opportunity, deadlines: [{...opportunity.deadlines[0], state: 'conflict'}]}, now), '마감 미확인');
  assert.equal(deadlineText({...opportunity, deadlines: [...opportunity.deadlines, ...opportunity.deadlines]}, now), '마감 미확인');
  assert.equal(deadlineText(opportunity, new Date('2026-12-02T15:15:00Z')), 'D-1');
});

test('invalid selection never contacts the backend', async () => {
  const options = fixture();
  await assert.rejects(readStatus({...selection, opportunityId: '../other'}, options), /invalid selection/);
  assert.deepEqual(options.seen, []);
});

test('extension activation offers selection and respects restricted workspaces', async () => {
  const commands = new Map();
  const bar = {show() { this.visible = true; }};
  const vscode = {
    workspace: {isTrusted: false},
    window: {createStatusBarItem: () => bar},
    StatusBarAlignment: {Left: 1},
    commands: {registerCommand(name, handler) { commands.set(name, handler); return {dispose() {}}; }},
  };
  const context = {workspaceState: new Map(), subscriptions: []};
  await extension.activate(context, vscode);
  assert.equal(commands.size, 0);
  vscode.workspace.isTrusted = true;
  await extension.activate(context, vscode);
  assert.equal(bar.command, 'careeron.select');
  assert.equal(bar.visible, true);
  assert.deepEqual([...commands.keys()], ['careeron.select', 'careeron.refresh', 'careeron.details']);
});
