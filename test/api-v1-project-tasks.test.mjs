import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {hashToken} from '../src/api-v1/principals.mjs';
import {createApiClient} from '../apps/mcp/src/http-client.mjs';
import {callTool} from '../apps/mcp/src/tools.mjs';
import {main} from '../apps/cli/src/cli.mjs';

test('project task read enforces both token scope and exact workspace/project grants', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'careeron-project-tasks-'));
  const store = new Store(join(directory, 'test.db'), {initialize: true});
  const {db} = store;
  const insertProject = db.prepare('INSERT INTO project VALUES (?, ?, 1, ?, NULL, ?)');
  const insertTask = db.prepare('INSERT INTO task VALUES (?, ?, ?, 1, ?, ?, ?, ?)');
  for (const [workspace, projectId] of [['A', 'PRJ-1'], ['A', 'PRJ-2'], ['B', 'PRJ-1']]) {
    insertProject.run(workspace, projectId, '{}', '2026-12-03');
  }
  for (const [workspace, project, id, title, state] of [
    ['A', 'PRJ-1', 'TASK-1', 'Visible task', 'open'],
    ['A', 'PRJ-1', 'TASK-2', 'sample@example.invalid', 'completed'],
    ['A', 'PRJ-2', 'TASK-3', 'Ungranted project', 'open'],
    ['B', 'PRJ-1', 'TASK-1', 'Other workspace', 'open'],
  ]) {
    insertTask.run(workspace, id, project, JSON.stringify({title, description: 'private body'}),
      '2026-12-04', state, '2026-12-03');
  }
  const scoped = randomBytes(32).toString('base64url');
  const other = randomBytes(32).toString('base64url');
  const noScope = randomBytes(32).toString('base64url');
  const principalsConfig = JSON.stringify([
    {id: 'plugin:task-a', scopes: ['team:read'], tokenSha256: hashToken(scoped)},
    {id: 'plugin:task-b', scopes: ['team:read'], tokenSha256: hashToken(other)},
    {id: 'plugin:opportunity', scopes: ['opportunity:read'], tokenSha256: hashToken(noScope)},
  ]);
  const projectTaskGrants = JSON.stringify([{principalId: 'plugin:task-a', workspace: 'A', projectId: 'PRJ-1'}]);
  const server = makeServer(store, {v1: {env: {}, principalsConfig, projectTaskGrants}});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    rmSync(directory, {recursive: true, force: true});
  });
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const route = '/v1/projects/PRJ-1/tasks';
  const request = (path, token, method) => fetch(baseUrl + path, {method, headers: token ? {Authorization: 'Bearer ' + token} : {}});
  assert.equal((await request(route)).status, 401);
  assert.equal((await request(route, noScope)).status, 403);
  assert.equal((await request(route, other)).status, 404);
  assert.equal((await request('/v1/projects/PRJ-2/tasks', scoped)).status, 404);
  assert.equal((await request(route, scoped, 'POST')).status, 405);
  assert.equal((await request(route + '?cursor=bad!', scoped)).status, 400);
  const first = await request(route + '?limit=1', scoped);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const page = await first.json();
  assert.deepEqual(page.tasks, [{taskId: 'TASK-1', title: 'Visible task', status: 'open', end: '2026-12-04', version: 1}]);
  const next = await (await request(route + '?cursor=' + page.nextCursor, scoped)).json();
  assert.equal(next.nextCursor, null);
  assert.deepEqual(next.tasks.map(({taskId, title}) => [taskId, title]), [['TASK-2', null]]);
  const client = createApiClient({base: {origin: baseUrl, pathPrefix: ''}, token: scoped, timeoutMs: 3000, maxResponseBytes: 32768});
  const tool = await callTool('list_project_tasks', {projectId: 'PRJ-1', status: 'open'}, {client, secret: scoped});
  assert.equal(tool.isError, false);
  assert.deepEqual(JSON.parse(tool.content[0].text).data.tasks, page.tasks);
  let stdout = '';
  const cliExit = await main(['tasks', 'PRJ-1', '--status', 'open', '--json'], {
    env: {CAREERON_API: baseUrl, CAREERON_API_TOKEN: scoped},
    stdout: text => { stdout += text; }, stderr: text => assert.fail(text),
  });
  assert.equal(cliExit, 0);
  assert.deepEqual(JSON.parse(stdout).data.tasks, page.tasks);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM task').get().n, 4);
});
