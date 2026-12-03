import {WebhookOutbox} from '../outbox-discord.mjs';

const LABELS = {
  'collection.failed': '공고 수집에 실패했습니다. 관리자 포털의 수집 상태판을 확인하세요.',
  'opportunity.created': '새 공고가 등록됐어요.',
  'opportunity.revised': '공고 내용이 바뀌었어요.',
  'opportunity.state_changed': '공고 상태가 바뀌었어요.',
  'decision.recorded': '기획안 결정이 기록됐어요.',
};

// Transport is explicit so simply starting the server cannot send Discord messages.
export async function dispatchDiscordOnce(outbox, send) {
  if (typeof send !== 'function') throw new TypeError('an explicit Discord transport is required');
  const claim = outbox.claim();
  if (!claim) return null;

  let response;
  try {
    response = await send({
      allowed_mentions: {parse: []},
      embeds: [{description: LABELS[claim.type], footer: {text: claim.eventId}}],
    });
  } catch {
    return outbox.settle(claim, 'unknown');
  }
  const status = response?.status;
  if (Number.isInteger(status) && status >= 200 && status < 300) return outbox.settle(claim, 'sent');
  if (status === 429) {
    const delay = Number.isSafeInteger(response.retryAfterMs) && response.retryAfterMs > 0
      ? response.retryAfterMs
      : 0;
    return outbox.settle(claim, 'retry', delay);
  }
  if (Number.isInteger(status) && status >= 400 && status < 500 && status !== 408) {
    return outbox.settle(claim, 'dead');
  }
  // Discord does not guarantee event-id deduplication after an ambiguous response.
  return outbox.settle(claim, 'unknown');
}

// The injected transport owns the destination and timeout. The DB belongs to the caller.
export function attachDiscordWebhookWorker(server, {db, log, send, clock = Date.now,
  includeDecisions = false, includeCollectionFailures = false, intervalMs = 1000, onError = () => {}}) {
  if (!db || typeof log !== 'function' || typeof send !== 'function' || typeof onError !== 'function') {
    throw new TypeError('Discord worker needs a database, feed and explicit transport');
  }
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1 || intervalMs > 2_147_483_647) {
    throw new RangeError('invalid Discord worker interval');
  }

  let outbox;
  let running;
  let timer;
  let stopped = false;

  function runOnce() {
    if (stopped) return Promise.resolve(null);
    if (!running) {
      running = Promise.resolve().then(async () => {
        if (stopped) return null;
        const feed = log();
        if (!feed) return null;
        outbox ??= new WebhookOutbox(db, {clock, includeDecisions, includeCollectionFailures});
        outbox.stage(feed);
        return dispatchDiscordOnce(outbox, send);
      }).finally(() => { running = undefined; });
    }
    return running;
  }

  function schedule() {
    if (stopped) return;
    timer = setTimeout(() => {
      runOnce().catch(() => {
        // Errors may originate in the injected transport. Keep diagnostics free of destination details.
        try { onError('discord_outbox_tick_failed'); } catch { /* keep scheduling */ }
      }).finally(schedule);
    }, intervalMs);
    timer.unref();
  }

  function stop() {
    stopped = true;
    clearTimeout(timer);
    return running ?? Promise.resolve(null);
  }

  server.once('listening', schedule);
  server.once('close', () => { stop().catch(() => {}); });
  return {runOnce, stop};
}
