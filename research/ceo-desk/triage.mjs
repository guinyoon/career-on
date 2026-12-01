// Pure, read-only research prioritization. Never grants approval.
const day = ms => new Date(ms + 9*3600000).toISOString().slice(0,10);
const validDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0,10) === s;
const instant = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(s) &&
  validDay(s.slice(0,10)) && Number.isFinite(Date.parse(s));
export function deadlineState(project, asOf) {
  if (!instant(asOf)) throw Error('as-of must be an ISO timestamp with timezone');
  const now = Date.parse(asOf), today = day(now), d = project.deadline;
  const precision = validDay(d ?? '') ? 'date' : instant(d) ? 'instant' : 'unknown';
  const kstDate = precision === 'date' ? d : precision === 'instant' ? day(Date.parse(d)) : null;
  const verified = project.officialDeadlineReverified === true;
  const remainingMinutes = verified && precision === 'instant' ? Math.floor((Date.parse(d)-now)/60000) : null;
  let lane;
  if (project.track === 'retrospective') lane = 'retrospective';
  else if (!verified || precision === 'unknown') lane = 'verify_deadline';
  else if (kstDate < today || (precision === 'instant' && Date.parse(d) <= now)) lane = 'expired';
  else if (kstDate === today) lane = 'due_today';
  else lane = 'upcoming';
  return {lane, precision, kstDate, verified, remainingMinutes};
}
export function buildTriage(projects, tasks, asOf = new Date().toISOString()) {
  if (!instant(asOf)) throw Error('as-of must be an ISO timestamp with timezone');
  const byId = new Map(tasks.map(t=>[t.id,t]));
  const passed = t => t?.status === 'done' && t.gate === 'PASS';
  const unmet = t => t.dependencies.filter(id=>!passed(byId.get(id)));
  const rows = projects.map(p=>{
    const own = tasks.filter(t=>t.projectId===p.id);
    const state = deadlineState(p,asOf);
    const pending = own.filter(t=>t.status==='pending');
    const roots = t => {
      if (passed(t)) return [];
      const deps = unmet(t);
      return deps.length ? [...new Set(deps.flatMap(id=>roots(byId.get(id))))] : [t.id];
    };
    const waiting = pending.filter(t=>unmet(t).length);
    const bottlenecks = own.filter(t=>!passed(t) && !unmet(t).length)
      .map(t=>({id:t.id,status:t.status,gate:t.gate,blockedReason:t.blockedReason??null,
        downstreamWaiting:waiting.filter(w=>roots(w).includes(t.id)).length}))
      .sort((a,b)=>b.downstreamWaiting-a.downstreamWaiting||a.id.localeCompare(b.id));
    return {id:p.id,name:p.name??p.organizer,deadline:p.deadline,...state,
      decision:p.decision,nextAction:p.nextAction,submissionStatus:p.submissionStatus,
      continue:own.filter(t=>t.status==='in_progress').map(t=>t.id),
      start:pending.filter(t=>!unmet(t).length).map(t=>t.id),
      blocked:own.filter(t=>t.status==='blocked').map(t=>t.id),
      awaitingGate:own.filter(t=>t.status==='done'&&!passed(t)).map(t=>t.id),
      waiting:waiting.map(t=>({id:t.id,unmet:unmet(t),rootBlockers:roots(t)})),
      bottlenecks,submissionAuthorized:false,executionAuthorized:false};
  });
  const lanes=['due_today','upcoming','verify_deadline','expired','retrospective'];
  rows.sort((a,b)=>lanes.indexOf(a.lane)-lanes.indexOf(b.lane)||
    (a.kstDate??'9999').localeCompare(b.kstDate??'9999')||a.id.localeCompare(b.id));
  return {asOf,timezone:'Asia/Seoul',scope:'research_only',executionAuthorized:false,
    submissionAuthorized:false,additionalSpendKrw:0,
    note:'Deadline lanes are based on stored evidence, not a live official recheck. Date-only deadlines have no assumed closing time. Research readiness is not submission readiness.',
    lanes:Object.fromEntries(lanes.map(l=>[l,rows.filter(r=>r.lane===l)]))};
}
