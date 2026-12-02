import { createHash } from 'node:crypto';
import { validateContract } from './contract-validate.mjs';
import { analyzeSchedule } from './schedule-analysis.mjs';

const minuteMs = 60_000;
const seoulDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
});
const seoulOffset = new Intl.DateTimeFormat('en', {
  timeZone: 'Asia/Seoul', timeZoneName: 'longOffset'
});

function startOfSeoulDate(date) {
  const noonUtc = Date.parse(date + 'T12:00:00Z');
  const offset = seoulOffset.formatToParts(noonUtc).find(part => part.type === 'timeZoneName').value;
  // Historical offsets may contain seconds. Convert the local midnight to a UTC instant.
  const [, sign, hours, minutes, seconds = '0'] = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(offset);
  const offsetMs = (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000;
  return noonUtc - 12 * 60 * minuteMs - (sign === '+' ? offsetMs : -offsetMs);
}

function utcSeconds(at) {
  const date = new Date(Math.floor(at / 1000) * 1000);
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) {
    throw new Error('preparation plan instant is outside the calendar range');
  }
  return date.toISOString().replace('.000Z', 'Z');
}

/** Build one JSON plan from a verified opportunity revision and supplied stage estimates. */
export function buildPreparationPlan({ opportunity, deadlineId, tasks, bufferMinutes = 0 }) {
  if (!validateContract('opportunity', opportunity)
      || opportunity.state !== 'open' || opportunity.verifiedAt === null) {
    throw new Error('open verified opportunity required');
  }

  const matchingDeadlines = opportunity.deadlines.filter(deadline => deadline.deadlineId === deadlineId);
  if (matchingDeadlines.length !== 1 || matchingDeadlines[0].state !== 'confirmed') {
    throw new Error('one selected confirmed deadline required');
  }
  const { type, date, datetime, timezone, precision } = matchingDeadlines[0];
  const dateOnly = precision === 'date';
  const deadlineMs = dateOnly ? startOfSeoulDate(date) : Date.parse(datetime);
  if (!Number.isFinite(deadlineMs) || seoulDate.format(deadlineMs) !== date) {
    throw new Error('invalid deadline Seoul date or datetime');
  }
  if (!Number.isSafeInteger(bufferMinutes) || bufferMinutes < 0
      || !Number.isSafeInteger(bufferMinutes * minuteMs)) {
    throw new Error('invalid preparation buffer minutes');
  }

  const schedule = analyzeSchedule({ tasks });
  const cutoffMs = deadlineMs - bufferMinutes * minuteMs;
  const originMs = cutoffMs - schedule.estimatedDurationMinutes * minuteMs;
  const planningCutoffAt = utcSeconds(cutoffMs);
  const startsAt = utcSeconds(originMs);
  const {
    estimatedDurationMinutes, serialWorkMinutes, oneCriticalPath, resourceCapacityModeled,
    calendarModeled, actualDurationVerified
  } = schedule;
  const stages = schedule.tasks.map(task => ({
    id: task.id,
    startsAt: utcSeconds(originMs + task.ls * minuteMs),
    endsAt: utcSeconds(originMs + task.lf * minuteMs),
    slackMinutes: task.slack,
    critical: task.critical
  })).sort((a, b) => a.startsAt.localeCompare(b.startsAt, 'en'));

  return {
    opportunityId: opportunity.opportunityId,
    revision: opportunity.revision,
    updatedAt: utcSeconds(Date.parse(opportunity.updatedAt)),
    deadline: { deadlineId, type, date, datetime, timezone, precision },
    cutoffBasis: dateOnly ? 'start_of_deadline_date' : 'confirmed_deadline_time',
    planningCutoffAt,
    bufferMinutes,
    startsAt,
    estimatedDurationMinutes,
    serialWorkMinutes,
    oneCriticalPath,
    resourceCapacityModeled,
    calendarModeled,
    actualDurationVerified,
    stages
  };
}

/** Format a plan for Discord. The caller owns authorization and delivery. */
export function formatPreparationPlanForDiscord(plan) {
  const timestamp = instant => '<t:' + Date.parse(instant) / 1000 + ':F>';
  const basis = plan.cutoffBasis === 'start_of_deadline_date'
    ? '\n공식 시각 확인 필요. 서울 기준 마감일 시작을 기준으로 계산했습니다.'
    : '';
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title: '준비 일정',
      description: '준비 마감 ' + timestamp(plan.planningCutoffAt) + basis,
      fields: plan.stages.map(stage => ({
        name: stage.id,
        value: timestamp(stage.startsAt) + ' → ' + timestamp(stage.endsAt)
      }))
    }]
  };
}

/** Serialize the stage intervals as an iCalendar document without publishing a feed. */
export function formatPreparationPlanForIcs(plan) {
  const timestamp = instant => instant.replaceAll('-', '').replaceAll(':', '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Career On//Preparation Plan//EN'];
  for (const stage of plan.stages) {
    const identity = JSON.stringify([plan.opportunityId, plan.deadline.deadlineId, stage.id]);
    const uid = createHash('sha256').update(identity).digest('hex').slice(0, 32) + '@career-on';
    lines.push('BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + timestamp(plan.updatedAt));
    // iCalendar integers are signed 32-bit. The opportunity contract permits larger revisions.
    if (plan.revision <= 2_147_483_647) lines.push('SEQUENCE:' + plan.revision);
    lines.push(
      'DTSTART:' + timestamp(stage.startsAt),
      'DTEND:' + timestamp(stage.endsAt),
      'SUMMARY:' + stage.id,
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}
