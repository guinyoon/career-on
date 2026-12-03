'use strict';

async function activate(context, vscode = require('vscode')) {
  if (!vscode.workspace.isTrusted) return;
  const [{loadConfig}, {createApiClient}, {readStatus, validId, validProjectId}] = await Promise.all([
    import('../mcp/src/config.mjs'), import('../mcp/src/http-client.mjs'), import('./status.mjs'),
  ]);
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  const key = 'careeron.statusSelection';
  let snapshot;
  let generation = 0;
  let promptOpen = false;
  bar.name = 'Career On';
  context.subscriptions.push(bar, {dispose: () => { generation += 1; }});

  function display(text, command, tooltip) {
    bar.text = 'Career On · ' + text;
    bar.command = command;
    bar.tooltip = tooltip;
    bar.show();
  }

  async function refresh() {
    const revision = ++generation;
    snapshot = undefined;
    const selection = context.workspaceState.get(key);
    if (!validId(selection?.opportunityId) || (selection.projectId && !validProjectId(selection.projectId))) {
      display('공고 선택', 'careeron.select');
      return;
    }
    let config;
    try {
      config = loadConfig();
    } catch {
      display('API 설정 필요', 'careeron.refresh', 'CAREERON_MCP_BASE_URL과 CAREERON_MCP_TOKEN을 확인해 주세요.');
      return;
    }
    display('조회 중', 'careeron.refresh');
    try {
      const result = await readStatus(selection, {client: createApiClient(config), secret: config.token});
      if (revision !== generation) return;
      snapshot = result;
      const {task, deadline, checklist} = result;
      const required = checklist.filter(row => row.status === '필수').length;
      const unknown = checklist.filter(row => row.status === '미확인').length;
      const documents = checklist.length ? `서류 필수 ${required} · 미확인 ${unknown}` : '서류 조회 불가';
      display([task, deadline, documents].join(' · '), 'careeron.details', result.title);
    } catch {
      if (revision === generation) display('조회 실패', 'careeron.refresh');
    }
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('careeron.select', async () => {
      if (promptOpen) return;
      promptOpen = true;
      try {
        const former = context.workspaceState.get(key);
        const opportunityId = await vscode.window.showInputBox({
          title: '공고 ID', value: former?.opportunityId, ignoreFocusOut: true,
          validateInput: value => validId(value.trim()) ? undefined : '공고 ID를 확인해 주세요.',
        });
        if (opportunityId === undefined) return;
        const projectId = await vscode.window.showInputBox({
          title: '프로젝트 ID (선택)', value: former?.projectId, ignoreFocusOut: true,
          validateInput: value => !value.trim() || validProjectId(value.trim()) ? undefined : '프로젝트 ID를 확인해 주세요.',
        });
        if (projectId === undefined) return;
        await context.workspaceState.update(key, {opportunityId: opportunityId.trim(), projectId: projectId.trim()});
        await refresh();
      } finally {
        promptOpen = false;
      }
    }),
    vscode.commands.registerCommand('careeron.refresh', refresh),
    vscode.commands.registerCommand('careeron.details', async () => {
      if (!snapshot) return;
      const rows = [{label: snapshot.task}, {label: snapshot.deadline}];
      for (const row of snapshot.checklist) rows.push({label: row.name, description: row.status});
      if (!snapshot.checklist.length) rows.push({label: '서류 조회 불가'});
      const change = {label: '공고 및 프로젝트 변경'};
      const reload = {label: '새로고침'};
      const selected = await vscode.window.showQuickPick([...rows, reload, change], {title: snapshot.title});
      if (selected === change) await vscode.commands.executeCommand('careeron.select');
      if (selected === reload) await refresh();
    }),
  );
  await refresh();
}

module.exports = {activate};
