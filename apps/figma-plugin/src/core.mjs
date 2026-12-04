const MAX_IMPORT = 32768;
const id = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/;
const internalId = /^[A-Za-z0-9_-]{1,80}$/;
const fileId = /^[A-Za-z0-9]{1,64}$/;
const versionId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const digestId = /^[a-f0-9]{64}$/;
// Same contact-value rules as src/api-v1/personal-data.mjs, before a version effect.
function contact(value) {
  return typeof value === 'string' && (/[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/.test(value)
    || /(?<![0-9])01[016789][-. ]\d{3,4}[-. ]\d{4}(?![0-9])|\+82[-. ]?1[016789][-. ]?\d{3,4}[-. ]?\d{4}(?![0-9])/.test(value)
    || /^(?:01[016789]\d{7,8}|\+?821[016789]\d{7,8})$/.test(value.trim()));
}
function fail(code) { throw new Error(code); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function exact(value, keys) {
  return object(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
}
function text(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('invalid_brief_text');
  return value.trim();
}
function freeze(value) {
  if (object(value) || Array.isArray(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
function deadline(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d\+09:00$/.test(value)) fail('invalid_deadline');
  const day = new Date(value.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) fail('invalid_deadline');
  return value;
}
export function parseBrief(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_IMPORT) fail('brief_import_too_large');
  let value;
  try { value = JSON.parse(raw); } catch { fail('invalid_brief_json'); }
  if (!exact(value, ['projectId', 'projectVersion', 'digest', 'approved', 'body'])
      || typeof value.projectId !== 'string' || !internalId.test(value.projectId)
      || !Number.isSafeInteger(value.projectVersion) || value.projectVersion < 1
      || typeof value.digest !== 'string' || !digestId.test(value.digest)
      || value.approved !== true || !object(value.body)) fail('invalid_brief_envelope');
  const body = value.body;
  const criteria = body.judgingCriteria === undefined ? [] : body.judgingCriteria;
  if (!Array.isArray(criteria) || criteria.length > 50) fail('invalid_judging_criteria');
  const judgingCriteria = criteria.map(entry => {
    if (!exact(entry, ['criterion', 'scoring', 'sourceRevision'])) fail('invalid_judging_criterion');
    const criterion = text(entry.criterion, 200), scoring = text(entry.scoring, 100);
    let sourceRevision = null;
    if (entry.sourceRevision === null) {
      if (scoring !== 'unknown') fail('scoring_revision_required');
    } else {
      const revision = entry.sourceRevision;
      if (!exact(revision, ['sourceId', 'digest']) || typeof revision.sourceId !== 'string'
          || !id.test(revision.sourceId) || typeof revision.digest !== 'string' || !digestId.test(revision.digest)) fail('invalid_source_revision');
      sourceRevision = {sourceId: revision.sourceId, digest: revision.digest};
    }
    return {criterion, scoring, sourceRevision};
  });
  return freeze({projectId: value.projectId, projectVersion: value.projectVersion,
    digest: value.digest, approved: true, body: {deadlineKst: deadline(body.deadlineKst),
      submissionFormat: text(body.submissionFormat, 2000), requirements: text(body.requirements, 2000), judgingCriteria}});
}
function parseBinding(value, brief, actualFile) {
  if (!exact(value, ['projectId', 'fileKey', 'taskId', 'actorRef', 'aiAssisted'])
      || value.projectId !== brief.projectId || typeof value.fileKey !== 'string' || !fileId.test(value.fileKey)
      || (value.taskId !== null && (typeof value.taskId !== 'string' || !internalId.test(value.taskId)))
      || typeof value.actorRef !== 'string' || !id.test(value.actorRef)
      || Object.values(value).some(contact)
      || ![true, false, 'unknown'].includes(value.aiAssisted)) fail('invalid_activity_binding');
  if (typeof actualFile !== 'string' || !fileId.test(actualFile)) fail('private_file_key_unavailable');
  if (actualFile !== value.fileKey) fail('file_binding_mismatch');
  return freeze({...value});
}
export function createPluginController(api, {clock = Date.now} = {}) {
  let configured = null, busy = false, latest = null;
  function instant() {
    const date = new Date(clock());
    if (!Number.isFinite(date.valueOf())) fail('invalid_local_clock');
    return date.toISOString();
  }
  return {
    configure(raw, input) {
      if (busy) fail('version_save_in_progress');
      configured = null;
      const brief = parseBrief(raw);
      const binding = parseBinding(input, brief, api.fileKey);
      configured = freeze({brief, binding});
      return configured;
    },
    snapshot() { return {busy, configured}; },
    recover() { return latest; },
    async save() {
      if (busy) fail('version_save_in_progress');
      if (!configured) fail('configure_before_recording');
      const captured = configured;
      parseBinding(captured.binding, captured.brief, api.fileKey);
      if (typeof api.saveVersionHistoryAsync !== 'function') fail('version_api_unavailable');
      instant();
      busy = true;
      try {
        let result;
        try {
          result = await api.saveVersionHistoryAsync('Career On ' + captured.binding.projectId,
            'Imported brief ' + captured.brief.digest + '; approval/freshness not verified by this plugin.');
        } catch { fail('version_save_failed_or_unknown_check_figma_before_retry'); }
        if (!object(result) || typeof result.id !== 'string' || !versionId.test(result.id)) fail('version_result_unavailable_check_figma_before_retry');
        if (api.fileKey !== captured.binding.fileKey) fail('file_changed_after_save_no_receipt_check_figma');
        const b = captured.binding;
        const receipt = {schemaVersion: 1, items: [{activityId: 'figma:version:' + b.fileKey + ':' + result.id,
          actorRef: b.actorRef, occurredAt: instant(), url: 'https://www.figma.com/design/' + b.fileKey + '?version-id=' + encodeURIComponent(result.id),
          projectId: b.projectId, taskId: b.taskId, aiAssisted: b.aiAssisted, source: 'figma', file: b.fileKey, kind: 'design_version'}]};
        latest = freeze(receipt);
        return latest;
      } finally { busy = false; }
    },
  };
}
