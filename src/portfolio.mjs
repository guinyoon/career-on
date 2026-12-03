// Render only recorded metadata. Each sentence carries its own immutable evidence reference.
export function buildPortfolio(page) {
  return {
    schemaVersion: 1,
    projectId: page.projectId,
    sentences: page.items.map(item => ({
      text: item.occurredAt + '에 ' + item.source + '의 ' + item.kind + ' 활동이 ' + (item.repo ?? item.file) + '에 기록됐습니다.',
      aiAssisted: item.aiAssisted,
      stage: item.stage ?? 'unknown',
      citations: [{activityId: item.activityId, url: item.url}],
    })),
    nextCursor: page.nextCursor,
    generatedWithAi: false,
  };
}
