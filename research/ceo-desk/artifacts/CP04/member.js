// Participant account screens: login Â· signup Â· verify Â· forgot Â· reset Â· ë´ ì°¸ê°(#my).
// Served unprefixed by the Worker; app.js passes the (mount-prefixed) API base.
const MEMBER_ROUTES = ['verify', 'reset', 'my', 'account'];   // pages in #kw-page-host (account = ë´ ì ë³´)
const AUTH_VIEWS = ['login', 'signup', 'forgot'];   // modal over the current screen
const AFFILIATIONS = ['ëíì', 'ëíìì', 'ì¬ì§ì', 'ì¼ë°'];
// submitted: ìë²ê° ê²°ê³¼ ê³µê°(11-26 13:00 ì  ì ìë¶ì 11-26 13:00, ê·¸ ë¤ë ì±ì ì´ ëëë ì¦ì) ì  ì ì¶ì ì´ íëë¡ë§ ë³´ë¸ë¤(ì§í ìíë stage, expectView ì°¸ê³ ). ëë¨¸ì§ë ë¯¸ë¦¬ë³´ê¸° ì ì¶ê³¼ ê³µê° ë¤ ê¸°ë¡ìë§ ì¨ë¤.
const STATUS = { submitted: 'ì ì¶ ìë£', queued: 'ì¤í ëê¸°', running: 'ì¤í ì¤', scored: 'ì±ì  ìë£', failed: 'ì¤í¨' };
const CODES = { OK: 'ì±ì  ìë£', E01: 'ZIP êµ¬ì¡° ì¤ë¥', E02: 'í¨í¤ì§ ì¤ì¹ ì¤í¨', E03: 'ì¤í ì¤ë¥', E04: 'ìê° ì´ê³¼', E05: 'ìì íë ì´ê³¼', E06: 'ê²°ê³¼ íì¼ ììÂ·íì ì¤ë¥', E07: 'ë³´ì ê·ì¹ ìë° ê°ì§' };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(label, className, onClick, type = 'button') {
  const b = el('button', className, label); b.type = type; if (onClick) b.addEventListener('click', onClick); return b;
}
function anchor(label, hash, className = '') { const a = el('a', className, label); a.href = '#' + hash; return a; }
// emptyÂ·short: ë¹ì¹¸Â·ì§§ì ê¸ìì¼ ë ì¤ë¥ ì¤ì ë³´ì¬ ì¤ ìë´(ë¸ë¼ì°ì  ê¸°ë³¸ ë§íì  ëì ).
function input(type, { name, required = true, min, max, autocomplete, placeholder, value, empty, short } = {}) {
  const node = el('input', 'bd-input'); node.type = type; node.required = required;
  if (name) node.name = name; if (min) node.minLength = min; if (max) node.maxLength = max;
  if (autocomplete) node.autocomplete = autocomplete; if (placeholder) node.placeholder = placeholder; if (value) node.value = value;
  if (empty) node.dataset.empty = empty; if (short) node.dataset.short = short;
  return node;
}
// Forms run with noValidate; this checks the same rules (required Â· minlength Â· email Â· pattern) and
// ë°ì¹¨ ì ë¬´ë¡ ì¡°ì¬ë¥¼ ê³ ë¥¸ë¤(ãì´ë¦ìããë©ëª¨ë¥¼ã). íê¸ë¡ ëëì§ ìì¼ë©´ ãì(ë¥¼)ã.
const josa = (word, withFinal, withoutFinal) => { const c = word.charCodeAt(word.length - 1) - 0xac00; return word + (!(c >= 0 && c < 11172) ? `${withFinal}(${withoutFinal})` : c % 28 ? withFinal : withoutFinal); };
// returns the first problem as a site message, so the red error line is the one place that speaks.
function firstProblem(form) {
  for (const node of form.elements) {
    if (node.disabled || !node.willValidate || !['INPUT', 'SELECT', 'TEXTAREA'].includes(node.tagName)) continue;
    const label = form.querySelector(`label[for="${node.id}"]`)?.textContent || node.placeholder || '';
    if (node.type === 'checkbox') { if (node.required && !node.checked) return { node, message: node.dataset.empty || 'íì í­ëª©ì ëìí´ ì£¼ì¸ì.' }; continue; }
    if (node.type === 'file') { if (node.required && !node.files.length) return { node, message: node.dataset.empty || `${label} íì¼ì ì íí´ ì£¼ì¸ì.` }; continue; }
    const value = node.value.trim();
    if (!value) { if (node.required) return { node, message: node.dataset.empty || (node.tagName === 'SELECT' ? `${josa(label, 'ì', 'ë¥¼')} ì íí´ ì£¼ì¸ì.` : `${josa(label, 'ì', 'ë¥¼')} ìë ¥í´ ì£¼ì¸ì.`) }; continue; }
    if (node.minLength > 0 && [...value].length < node.minLength) return { node, message: node.dataset.short || `${josa(label, 'ì', 'ë')} ${node.minLength}ì ì´ì ìë ¥í´ ì£¼ì¸ì.` };
    if (node.type === 'email' && node.validity.typeMismatch) return { node, message: 'ì´ë©ì¼ ì£¼ì íìì íì¸í´ ì£¼ì¸ì.' };
    if (node.validity.patternMismatch) return { node, message: node.dataset.short || `${label} íìì íì¸í´ ì£¼ì¸ì.` };
  }
  return null;
}
let fieldSeq = 0;
function field(label, control, hint) {
  const wrap = el('div', 'bd-field');
  control.id ||= `mb-field-${++fieldSeq}`;
  const name = el('label', 'bd-label', label); name.htmlFor = control.id;
  wrap.append(name, control);
  if (hint) { const note = el('span', 'mb-hint', hint); note.id = control.id + '-hint'; control.setAttribute('aria-describedby', note.id); wrap.append(note); }
  return wrap;
}
function check(text, required = true, empty = '', detail = '') {
  const box = el('input'); box.type = 'checkbox'; box.required = required; if (empty) box.dataset.empty = empty;
  const label = el('label', 'bd-check mb-check'); label.append(box, el('span', '', text));
  if (!detail) return { label, box };
  const wrap = el('div', 'mb-check-item'); wrap.append(label, el('p', 'mb-check-detail', detail));
  return { label: wrap, box };
}
// ëíë¥¼ ìê² ë ê²½ë¡(ê°ì íì). ãê¸°íãë ì§ì  ìë ¥
const REFERRALS = ['íêµ ê³µì§ ì¬í­ ë° ìë´', 'ìììê³µì¬', 'SNS', 'ì»¤ë®¤ëí° ê³µëª¨ì  ì¬ì´í¸', 'ì§ì¸ ìê°', 'ì¸ë¡ ', 'ê¸°í'];
let referralSeq = 0;
function referralPicker(initial = null) {
  const node = el('fieldset', 'mb-referral');
  node.append(el('legend', 'bd-label', 'ëíë¥¼ ìê² ë ê²½ë¡ (íì)'), el('p', 'mb-hint', 'íë³´ ì±ëì ì ê²íë ë°ë§ ìëë¤. ì¬ì¬ì ë°ìëì§ ììµëë¤.'));
  const chips = el('div', 'mb-chips'); const name = `mb-referral-${++referralSeq}`; const radios = [];
  REFERRALS.forEach((label, i) => {
    const r = el('input'); r.type = 'radio'; r.name = name; r.value = label; 
    const chip = el('label', 'mb-chip'); chip.append(r, el('span', '', label)); chips.append(chip); radios.push(r);
  });
  const etc = input('text', { required: false, max: 40, placeholder: 'ê¸°í ê²½ë¡ë¥¼ ì ì´ ì£¼ì¸ì', empty: 'ê¸°í ê²½ë¡ë¥¼ ì ì´ ì£¼ì¸ì.' }); etc.hidden = true;
  const sync = () => { const on = radios.at(-1).checked; etc.hidden = !on; etc.required = on; radios.forEach(r => r.closest('.mb-chip').classList.toggle('is-on', r.checked)); };
  radios.forEach(r => r.addEventListener('change', () => { sync(); if (radios.at(-1).checked) etc.focus(); }));
  if (initial && REFERRALS.includes(initial.source)) { radios.find(r => r.value === initial.source).checked = true; if (initial.source === 'ê¸°í') etc.value = initial.etc || ''; sync(); }
  node.append(chips, etc);
  return { node, value: () => ({ source: radios.find(r => r.checked)?.value || '', etc: etc.hidden ? '' : etc.value.trim() }) };
}
// ã2026.11.25 02:51ã íì
const fullDate = iso => { const p = Object.fromEntries(new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(x => [x.type, x.value])); return `${p.year}.${p.month}.${p.day} ${p.hour}:${p.minute}`; };
// ì°¸ê° ì ì²­ì ìì½ì ë¤ ë²ì§¸ ì¹¸. ãí ìì±ì¼ãë¡ ë°ê¿ ëë ì´ í ê³³ë§ ê³ ì¹ë¤(ê° í¨ìë me ë¥¼ ë°ëë¤).
const APPLICATION_DATE_FIELD = { label: 'ì ì²­ì¼', value: me => me.application?.submittedAt || me.application?.updatedAt };
const kst = (iso, withYear = false) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${withYear ? p.year + '.' : ''}${p.month}/${p.day} ${p.hour}:${p.minute}`;
};
const RECENT = 5;   // ê¸°ë¡ì ìµê·¼ 5ê±´ë§ í¼ì³ ëê³  ëë¨¸ì§ë ãì´ì  ì ì¶ Nê±´ ë ë³´ê¸°ã
// ê²°ê³¼ ê³µê° ìê°: 2026-11-26 13:00 KST ì  ì ìë¶(11-25Â·11-26 ì¤ì )ì 11-26 13:00 KST ì íêº¼ë²ì, ê·¸ ë¤ ì ìë¶ì ì±ì (LLM íê° í¬í¨)ì´ ëëë ì¦ì.
// ìë² scoreReleaseAt ê³¼ ê°ì ê³ì°(íì¸ ëª¨ë¬ì ìë¡ë ì ì ë³´ì¬ ì¤ë¤). 13:00 ë¶í° ì ìë¶ì ìì ë°ì ìê°(etaAt)ì ìë²ê° ê³ì°íë¤(member-api.mjs ETA).
const DAY_MS = 86400000, KST_MS = 9 * 3600000;
export const BATCH_RELEASE_AT = Date.parse('2026-11-26T13:00:00+09:00');
const nearSwitch = ms => ms >= BATCH_RELEASE_AT - 3600000;   // 13:00 ì§ì  1ìê°: ìë¡ëê° 13:00 ë¥¼ ëê¸¸ ì ìë¤
export const releaseAt = ms => new Date(ms >= BATCH_RELEASE_AT ? ms : Math.min(BATCH_RELEASE_AT, (Math.floor((ms + KST_MS) / DAY_MS) + 1) * DAY_MS + 13 * 3600000 - KST_MS)).toISOString();
// ã11/26(ëª©) 15:40ã íì
const kstDay = iso => { const p = Object.fromEntries(new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(x => [x.type, x.value])); return `${p.month}/${p.day}(${p.weekday}) ${p.hour}:${p.minute}`; };
// ê²°ê³¼ê° ìì§ ë³´ì´ì§ ìë ì ì¶(status submitted)ì ì§í ìíì ë°ì ìë´. ê¸°ë¡ ì¹´ëÂ·ì ì¶ ìë£ ëª¨ë¬Â·ë¦¬ëë³´ëê° ê°ì ë§ì ì´ë¤.
// ì¤í ìê°Â·ëê¸° ìë²Â·ë¨ì ìê°ì ë³´ì´ì§ ìëë¤(2026-11-25 ì ì§ì°). ìì ìê°ì ëê¸°ë©´ ãê¸¸ì´ì§ê³  ììµëë¤ãë¡ ë°ê¾¼ë¤.
const STAGE = { queued: 'ì±ì  ëê¸° ì¤', running: 'ì±ì  ì¤' };
export const LATE_TEXT = 'ì±ì ì´ ê¸¸ì´ì§ê³  ììµëë¤. ëëë ëë¡ ë°ìë©ëë¤';
// ãë´ ì°¸ê°ã ê¸°ë¡ ìë ê°±ì (ê²°ê³¼ ì  ì ì¶ì´ ìì ëë§). ì¹´ëê° ë°ëë ì¡°ê±´: ìíÂ·ì ìÂ·ì¤í¨ ì½ëÂ·ìì ìê°, ê·¸ë¦¬ê³  ìì ìê°ì ëê²¨ ãê¸¸ì´ì§ê³  ììµëë¤ãë¡ ë°ë ë.
export const POLL_MS = 45000;
export const waitingResult = s => s.status === 'submitted' || s.judgePending === true;
export const recordKey = (s, now = Date.now()) => JSON.stringify([s.status, s.stage || null, s.publicScore ?? null, s.judgePending === true, s.code || null, s.message || null,
  s.etaAt || null, s.scoreReleaseAt || null, s.status === 'submitted' && expectView(s, now).late]);
export function expectView(s, now = Date.now()) {
  const due = s.scoreReleaseAt || s.etaAt;
  const batch = !!s.scoreReleaseAt;
  const late = !!due && Date.parse(due) <= now;
  const when = !due ? 'ì±ì ì´ ëëë ëë¡ ë°ì' : batch ? `${kstDay(due)} ì¼ê´ ë°ì` : `ìì ë°ì ${kstDay(due)}ê¹ì§`;
  return { stage: s.stage ? STAGE[s.stage] : null, batch, late, when,
    text: late ? LATE_TEXT : batch ? when : `${when} Â· ì ì¶ì´ ëª°ë¦¬ê±°ë ì±ì ì´ ê¸¸ì´ì§ë©´ ë¦ì´ì§ ì ììµëë¤` };
}
// Summary line, best score and folding for the records list (GET /submissions; subs newest first).
// ì°¸ê°ììê²ë ì¤í ì§í ìíë¥¼ ë³´ì´ì§ ìì¼ë¯ë¡ ìì½ ì¤ì ë¨ì íìì ìµì¢ ì ì¶ë§ ë§íë¤.
export function recordView(data) {
  const subs = data.subs || [];
  const scoredNow = subs.filter(s => typeof s.publicScore === 'number');
  const best = scoredNow.reduce((top, s) => (!top || s.publicScore > top.publicScore || (s.publicScore === top.publicScore && s.at < top.at) ? s : top), null);
  const final = subs.find(s => s.id === data.finalId) || null;
  const summary = [];
  if (data.open) summary.push({ label: 'ì¤ë ë¨ì íì', value: `${data.remaining}/${data.dailyLimit}`, strong: true });
  if (final && typeof final.publicScore === 'number') summary.push({ label: 'ìµì¢:', value: `${kst(final.at)} (${final.publicScore.toFixed(2)})`, strong: true });
  const hidden = new Set(subs.slice(RECENT).filter(s => s.id !== data.finalId).map(s => s.id));
  // ìµì¢ ì§ì ì ì ìê° ê³µê°ë ì ì¶ë§(ìë²ë ê°ì ê·ì¹).
  const canPick = subs.some(s => s.status === 'scored' && typeof s.publicScore === 'number' && !s.preview && s.id !== data.finalId);
  // ìµì¢ ì ì¶ ë°©ì: íì¥ì´ ì§ì íì§ ììì¼ë©´ ìë ì í(ìë²ê° ë§ê° ë¤ ê³µê° ì ìê¹ì§ ë£ì´ ìµê³  Public ì ê³ ë¦), ì§ì íì¼ë©´ ì§ì  ì í.
  const showMode = subs.some(s => !s.preview);
  const mode = data.autoFinal === false ? 'pick' : 'auto';
  return { summary, best, final, hidden, canPick, showMode, mode };
}
// ì ì¶ íì¸ ëª¨ë¬ì ì¬ì¤ ì¸ ì¤(íì¼Â·ë¨ì íìÂ·ê²°ê³¼ ê³µê°). preview: ë¯¸ë¦¬ë³´ê¸° ì ì¶(íìì ë£ì§ ìê³  ê²°ê³¼ ë°ë¡).
export function confirmFacts({ name, size, remaining, dailyLimit, preview = false, now = Date.now() }) {
  return {
    rows: [
      ['íì¼', `${name} Â· ${sizeText(size)}`],
      ['ì¤ë ë¨ì íì', preview ? `${remaining}/${dailyLimit} (ë¯¸ë¦¬ë³´ê¸° ì ì¶ì íìì ë£ì§ ììµëë¤)` : `${remaining} â ${Math.max(0, remaining - 1)}`],
    ],
    result: preview ? 'ë¯¸ë¦¬ë³´ê¸° ì ì¶ì ì¤íì´ ëëë©´ ë°ë¡ ê²°ê³¼ë¥¼ ë³¼ ì ììµëë¤.'
      // ê³µê° ìê°ì ìë²ê° ìë¡ëê° ëë ìê°ì¼ë¡ ì íë¤. 11-26 13:00 ë¶í°ë ì±ì ì´ ëëë ëë¡, ìì ìê°ì ì ì ë¤ì ìë ¤ ì¤ë¤.
      : now >= BATCH_RELEASE_AT ? 'ê²°ê³¼ë ì±ì ì´ ëëë ëë¡ ë°ìë©ëë¤. ìì ë°ì ìê°ì ì ì¶ ë¤ ê¸°ë¡ìì ë³¼ ì ììµëë¤.'
      // 13:00 ì§ì  1ìê°ìë ìë¡ëê° 13:00 ë¥¼ ëê¸¸ ì ìì´ ìê°ì ë¨ì íì§ ìëë¤.
      : nearSwitch(now) ? `ê²°ê³¼ë 13:00 ì ì ìë¡ëê° ëëë©´ ${kst(releaseAt(now))}ì íêº¼ë²ì, 13:00 ë¤ì ëëë©´ ì±ì ì´ ëëë ëë¡ ë°ìë©ëë¤.`
      : `ê²°ê³¼ë ${kst(releaseAt(now))}ì íì¸í  ì ììµëë¤.`,
  };
}
const ICON = {
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  spark: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
};
function svgIcon(paths, className = '', size = 18) {
  const span = el('span', `mb-icon ${className}`); span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  return span;
}
const sizeText = n => (n >= 1073741824 ? `${+(n / 1073741824).toFixed(1)}GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const SINGLE_UPLOAD_MAX = 90 * 1048576;   // above this the ZIP goes up in parts (server: 95MB per request)
export const RESUME_HINT = 'ëê²¨ë ê°ì íì¼ì ë¤ì ê³ ë¥´ë©´ ì´ì´ì ì¬ë ¤ì';
// Drag-and-drop area around a file input; the input stays focusable for keyboard users.
function dropZone(file, ext) {
  const zone = el('div', 'mb-drop');
  const text = el('span', 'mb-drop-text', `${ext} íì¼ì ì¬ê¸°ë¡ ëì´ë¤ ëê±°ë í´ë¦­í´ ì ííì¸ì`);
  const name = el('span', 'mb-drop-name');
  const error = el('span', 'mb-drop-error'); error.setAttribute('role', 'alert');   // ìë¡ë ìê° ê±°ì (E01)ë ì¹¸ ììì ë§íë¤
  zone.append(svgIcon('<path d="M12 16V4"/><path d="m6 10 6-6 6 6"/><path d="M4 20h16"/>', 'mb-drop-icon', 28), text, name, error);
  const allowed = file.accept.split(',').map(x => x.trim().toLowerCase()).filter(x => x.startsWith('.'));
  const show = () => {
    const f = file.files[0];
    const bad = f && allowed.length && !allowed.some(x => f.name.toLowerCase().endsWith(x));
    if (bad) { reject(`${ext} íì¼ë§ ì¬ë¦´ ì ììµëë¤ (ì íí íì¼: ${f.name})`); return; }
    zone.classList.remove('is-error'); error.textContent = '';
    name.textContent = f ? `${f.name} Â· ${sizeText(f.size)}` : ''; zone.classList.toggle('has-file', Boolean(f));
  };
  // ê±°ì : ê³ ë¥¸ íì¼ì ë¹ì°ê³  ê±°ì  ë¬¸êµ¬ë¥¼ ì¹¸ ìì ëë¤(ë¤ì íì¼ì ê³ ë¥´ë©´ ì¬ë¼ì§ë¤).
  const reject = message => { file.value = ''; name.textContent = ''; error.textContent = message; zone.classList.add('is-error'); zone.classList.remove('has-file'); };
  zone.reject = reject;
  zone.busy = on => { zone.classList.toggle('is-uploading', on); file.disabled = on; };
  file.classList.add('mb-file-hidden'); file.addEventListener('change', show);
  zone.addEventListener('click', event => { if (event.target !== file && !file.disabled) file.click(); });
  ['dragenter', 'dragover'].forEach(type => zone.addEventListener(type, event => { event.preventDefault(); if (!file.disabled) zone.classList.add('is-over'); }));
  ['dragleave', 'dragend'].forEach(type => zone.addEventListener(type, () => zone.classList.remove('is-over')));
  zone.addEventListener('drop', event => {
    event.preventDefault(); zone.classList.remove('is-over');
    const dropped = event.dataTransfer?.files; if (!dropped?.length || file.disabled) return;
    const holder = new DataTransfer(); holder.items.add(dropped[0]); file.files = holder.files; show();
  });
  return zone;
}
function fileField(label, file, hint, ext) {
  const wrap = field(label, file, hint);
  const zone = dropZone(file, ext); file.replaceWith(zone); zone.prepend(file);
  wrap.zone = zone;
  return wrap;
}

// Small modal (ì ì¶ íì¸Â·ì ì ìë£): focus stays inside, Esc and a click outside run onClose, focus returns to the opener.
let modalSeq = 0;
function openModal({ title, nodes = [], actions = [], onClose = () => {}, focus = null, className = '' }) {
  const backdrop = el('div', 'mb-auth-backdrop mb-modal-backdrop');
  const box = el('div', `mb-auth mb-modal ${className}`.trim()); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  const heading = el('h2', 'mb-auth-title mb-modal-title', title); heading.id = `mb-modal-title-${++modalSeq}`; box.setAttribute('aria-labelledby', heading.id);
  const body = el('div', 'mb-modal-body'); body.id = `mb-modal-body-${modalSeq}`; body.append(...nodes); box.setAttribute('aria-describedby', body.id);
  const row = el('div', 'mb-modal-actions'); row.append(...actions);
  box.append(heading, body, row); backdrop.append(box);
  const returnFocus = document.activeElement;
  let open = true;
  const close = ({ restore = true } = {}) => {
    if (!open) return; open = false;
    document.removeEventListener('keydown', keys, true);
    backdrop.remove(); document.documentElement.classList.remove('mb-auth-open');
    if (restore && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  };
  function keys(event) {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if (event.key !== 'Tab') return;
    const items = [...box.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex="0"]')].filter(n => n.offsetParent !== null);
    if (!items.length) { event.preventDefault(); return; }
    const first = items[0], last = items.at(-1);
    if (!box.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  backdrop.addEventListener('mousedown', event => { if (event.target === backdrop) onClose(); });
  document.addEventListener('keydown', keys, true);
  document.documentElement.classList.add('mb-auth-open');
  document.body.append(backdrop);
  (focus || actions.at(-1) || box).focus();
  return { close, box };
}
const factList = rows => {
  const list = el('dl', 'mb-modal-facts');
  rows.forEach(([k, v]) => { const row = el('div'); row.append(el('dt', '', k), el('dd', '', v)); list.append(row); });
  return list;
};

export function createMember({ api, onChange = () => {}, refreshPage = () => {}, isAdmin = () => false, onAdminLogin = null, onAdminLogout = null, rulesHash = () => 'rules' }) {
  const state = { me: null, loading: null };
  let justJoined = false;
  async function call(path, { body, method } = {}) {
    const init = { cache: 'no-store' };
    if (body !== undefined) { init.method = method || 'POST'; init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(body); }
    const res = await fetch(api + path, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'ìì²­ì ì²ë¦¬íì§ ëª»íìµëë¤. ì ì í ë¤ì ìëí´ ì£¼ì¸ì.'), { status: res.status, data });
    return data;
  }
  async function refresh() {
    try { state.me = await call('/me'); } catch { state.me = { authenticated: false }; }
    onChange(state.me);
    return state.me;
  }
  const ready = () => (state.loading ??= refresh());
  const csrf = () => state.me?.csrf || '';
  const go = hash => { location.hash = hash; };

  async function logout() {
    const admin = isAdmin();
    try {
      if (admin) await onAdminLogout();
      if (state.me?.authenticated && !state.me.operator) await call('/logout', { body: { csrf: csrf() } });
    } catch {}
    if (admin) { location.reload(); return; }
    state.loading = null; await ready(); refreshPage();
  }
  // ---------- topbar ----------
  function topbar(adminEntry = null) {
    const bar = el('div', adminEntry ? 'mb-bar kw-admin-menu' : 'mb-bar');
    bar.setAttribute('aria-label', adminEntry ? 'ì°¸ê°ì ë° ê´ë¦¬ì ë©ë´' : 'íì ë©ë´');
    const draw = () => {
      bar.replaceChildren();
      const me = state.me;
      if (me?.authenticated) {
        // ãë´ ì°¸ê°ãë ììª½ í­ì ìì¼ë¯ë¡ ì¬ê¸°ìë ê³ì  ë©ë´ë§ ëë¤.
        const info = anchor('ë´ ì ë³´', 'account', 'mb-bar-link');
        if (location.hash.replace(/^#/, '').split(/[/?]/)[0] === 'account') info.setAttribute('aria-current', 'page');
        bar.append(el('span', 'mb-bar-name', `${me.user.name}ë`), info);
      }
      if (adminEntry) bar.append(adminEntry);
      if (adminEntry || me?.authenticated) bar.append(button('ë¡ê·¸ìì', 'mb-bar-link', logout));
      else if (me) bar.append(button('ë¡ê·¸ì¸', 'mb-bar-link', () => openAuth('login')), button('íìê°ì', 'mb-bar-link is-strong', () => openAuth('signup')));
    };
    bar.redraw = draw; draw();
    return bar;
  }

  // ---------- shared page pieces ----------
  const page = (host, title, ...nodes) => {
    const wrap = el('div', 'bd-wrap mb-wrap');
    const head = el('div', 'bd-head'); head.append(el('h1', '', title));
    wrap.append(head, ...nodes); host.replaceChildren(wrap);
    return wrap;
  };
  const errorLine = () => { const p = el('p', 'bd-error'); p.setAttribute('role', 'alert'); return p; };
  const notice = (text, kind = 'info') => el('p', `mb-notice is-${kind}`, text);
  function submitting(form, submit, err, work) {
    form.noValidate = true;   // ë¸ë¼ì°ì  ê¸°ë³¸ ë§íì  ëì  ì¤ë¥ ì¤(err)ë¡ ìë¦°ë¤
    form.addEventListener('submit', async event => {
      event.preventDefault(); err.textContent = '';
      const problem = firstProblem(form);
      if (problem) { err.textContent = problem.message; problem.node.focus(); return; }
      submit.disabled = true;
      try { await work(); } catch (error) { err.textContent = error.message; } finally { submit.disabled = false; }
    });
  }
  const linkButton = (label, onClick) => button(label, 'mb-link-btn', onClick);

  // ---------- login Â· signup Â· forgot as a modal over the current screen ----------
  const AUTH_TITLES = { login: 'ë¡ê·¸ì¸', signup: 'íìê°ì', forgot: 'ë¹ë°ë²í¸ ì°¾ê¸°' };
  let auth = null; // { backdrop, box, title, body, view, next, fromHash, returnFocus }
  function closeAuth() {
    if (!auth) return;
    const { backdrop, fromHash, returnFocus } = auth;
    auth = null;
    document.removeEventListener('keydown', authKeys, true);
    backdrop.remove(); document.documentElement.classList.remove('mb-auth-open');
    if (fromHash && AUTH_VIEWS.includes(location.hash.slice(1))) history.replaceState(null, '', location.pathname + location.search);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }
  function authKeys(event) {
    if (!auth) return;
    if (event.key === 'Escape') { event.preventDefault(); closeAuth(); return; }
    if (event.key !== 'Tab') return;
    const items = [...auth.box.querySelectorAll('a[href], button:not([disabled]), input:not([type=hidden]), select, textarea')].filter(n => n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items.at(-1);
    if (!auth.box.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  // next: hash to open after a successful login/signup ('my' to continue to the application form).
  async function openAuth(view = 'login', { next = '', fromHash = false } = {}) {
    await ready();
    if (fromHash && auth?.view === view) return; // hashchange + popstate for the same navigation
    if (state.me.authenticated) { if (fromHash) history.replaceState(null, '', location.pathname + location.search); if (next) go(next); return; }
    if (!auth) {
      const backdrop = el('div', 'mb-auth-backdrop');
      const box = el('div', 'mb-auth'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'mb-auth-title');
      const close = button('Ã', 'mb-auth-close', closeAuth); close.setAttribute('aria-label', 'ë«ê¸°');
      const title = el('h2', 'mb-auth-title'); title.id = 'mb-auth-title';
      const body = el('div', 'mb-auth-body bd-wrap');
      box.append(close, title, body); backdrop.append(box);
      backdrop.addEventListener('mousedown', event => { if (event.target === backdrop) closeAuth(); });
      auth = { backdrop, box, title, body, returnFocus: document.activeElement };
      document.addEventListener('keydown', authKeys, true);
      document.documentElement.classList.add('mb-auth-open');
      document.body.append(backdrop);
    }
    Object.assign(auth, { view, next: next || auth.next || '', fromHash: fromHash || auth.fromHash });
    auth.title.textContent = AUTH_TITLES[view] || AUTH_TITLES.login;
    auth.body.replaceChildren();
    ({ login: authLogin, signup: authSignup, forgot: authForgot }[view] || authLogin)(auth.body);
  }
  async function afterAuth() {
    const next = auth?.next || '';
    closeAuth();
    state.loading = null; await ready();
    if (next && location.hash !== '#' + next) go(next);
    else refreshPage();
  }
  function authLogin(body) {
    const form = el('form', 'mb-form');
    // type=text: ì´ìì ìì´ë(@ ìì)ë ë°ê¸° ìí´ ë¸ë¼ì°ì  ì´ë©ì¼ ê²ì¬ë¥¼ ë. íì ì´ë©ì¼ì ìë²ê° ê²ì¬.
    const email = input('text', { autocomplete: 'username', max: 254, empty: 'ìì´ë(ì´ë©ì¼)ë¥¼ ìë ¥í´ ì£¼ì¸ì.' }); email.inputMode = 'email';
    const pw = input('password', { autocomplete: 'current-password', max: 64, empty: 'ë¹ë°ë²í¸ë¥¼ ìë ¥í´ ì£¼ì¸ì.' });
    const err = errorLine();
    const submit = button('ë¡ê·¸ì¸', 'bd-btn is-primary is-wide', null, 'submit');
    const extra = el('div', 'mb-extra');
    form.append(field('ìì´ë', email), field('ë¹ë°ë²í¸', pw), err, submit, extra);
    const links = el('p', 'mb-links'); links.append(el('span', '', 'ì²ìì´ì ê°ì?'), linkButton('íìê°ì', () => openAuth('signup')), el('span', 'bd-dot', 'Â·'), linkButton('ë¹ë°ë²í¸ ì°¾ê¸°', () => openAuth('forgot')));
    body.append(form, links);
    submitting(form, submit, err, async () => {
      extra.replaceChildren();
      if (onAdminLogin && !email.value.includes('@')) { await onAdminLogin(email.value.trim(), pw.value); closeAuth(); return; }
      try { await call('/login', { body: { email: email.value, password: pw.value } }); }
      catch (error) {
        if (error.data?.unverified) {
          extra.append(notice('ë©ì¼ ì¸ì¦ì ìë£í´ ì£¼ì¸ì. ì¸ì¦ ë©ì¼ì´ ìë¤ë©´ ë¤ì ë³´ë¼ ì ììµëë¤.', 'warn'),
            button('ì¸ì¦ ë©ì¼ ë¤ì ë³´ë´ê¸°', 'bd-btn is-ghost', async event => {
              event.currentTarget.disabled = true;
              try { const r = await call('/resend', { body: { email: email.value } }); extra.replaceChildren(notice(r.message, 'ok')); }
              catch (x) { extra.replaceChildren(notice(x.message, 'warn')); }
            }));
          return;
        }
        throw error;
      }
      await afterAuth();
    });
    email.focus();
  }
  function authSignup(body) {
    const form = el('form', 'mb-form');
    const email = input('email', { autocomplete: 'email', max: 254, empty: 'ì´ë©ì¼ì ìë ¥í´ ì£¼ì¸ì.' });
    const name = input('text', { autocomplete: 'name', min: 2, max: 20, empty: 'ì´ë¦ì ìë ¥í´ ì£¼ì¸ì.', short: 'ì´ë¦ì 2ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
    const phone = input('tel', { autocomplete: 'tel', placeholder: '010-0000-0000', empty: 'í´ëí° ë²í¸ë¥¼ ìë ¥í´ ì£¼ì¸ì.' }); phone.inputMode = 'tel';
    const pw = input('password', { autocomplete: 'new-password', min: 8, max: 64, empty: 'ë¹ë°ë²í¸ë¥¼ ìë ¥í´ ì£¼ì¸ì.', short: 'ë¹ë°ë²í¸ë 8ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
    const pw2 = input('password', { autocomplete: 'new-password', min: 8, max: 64, empty: 'ë¹ë°ë²í¸ íì¸ì ìë ¥í´ ì£¼ì¸ì.', short: 'ë¹ë°ë²í¸ë 8ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
    const agreeBoth = 'ì´ì©ì½ê´ê³¼ ê°ì¸ì ë³´ ìì§Â·ì´ì©ì ëìí´ ì£¼ì¸ì.';
    const terms = check('[íì] ì´ì©ì½ê´ ëì', true, agreeBoth);
    const privacy = check('[íì] ê°ì¸ì ë³´ ìì§Â·ì´ì©ì ëìí©ëë¤', true, agreeBoth, 'ìì§ í­ëª©: ì´ë©ì¼ Â· ì´ë¦ Â· í´ëí° ë²í¸ Â· ëíë¥¼ ìê² ë ê²½ë¡ / ëª©ì : íì ê´ë¦¬, ëí ì´ìê³¼ ìë´ ë°ì¡ / ë³´ì  ê¸°ê°: ëí ì¢ë£ í 1ë ë³´ê´ ë¤ íê¸°');
    const referral = referralPicker();
    const all = check('ì ì²´ ëì', false); all.label.classList.add('is-all');
    all.box.addEventListener('change', () => { terms.box.checked = privacy.box.checked = all.box.checked; });
    const agreements = el('div', 'mb-agree'); agreements.append(all.label, terms.label, privacy.label);
    const err = errorLine();
    const verifyMode = state.me?.emailVerify === true;
    const submit = button('ê°ìíê¸°', 'bd-btn is-primary is-wide', null, 'submit');
    const mailCode = verifyMode ? mailCodeStep(email) : null;
    const row = el('div', 'bd-row'); row.append(field('ë¹ë°ë²í¸', pw, '8ì ì´ì'), field('ë¹ë°ë²í¸ íì¸', pw2));
    const emailField = field('ì´ë©ì¼', email, verifyMode ? 'ë¡ê·¸ì¸ ìì´ëë¡ ì¬ì©íê³ , ì¸ì¦ë²í¸ë¥¼ ë°ì ì£¼ììëë¤' : 'ë¡ê·¸ì¸ ìì´ëë¡ ì¬ì©í©ëë¤');
    if (mailCode) { const line = el('div', 'mb-mailcode-line'); email.replaceWith(line); line.append(email, mailCode.send); }
    form.append(emailField, ...(mailCode ? [mailCode.node] : []), field('ì´ë¦', name), field('í´ëí°', phone, 'ì°¸ê° ì ì²­ìì ê·¸ëë¡ ì±ìì§ëë¤'), row, referral.node, agreements, err, submit);
    const links = el('p', 'mb-links'); links.append(el('span', '', 'ì´ë¯¸ ê°ìíì¨ëì?'), linkButton('ë¡ê·¸ì¸', () => openAuth('login')));
    body.append(form, links);
    submitting(form, submit, err, async () => {
      if (pw.value !== pw2.value) throw new Error('ë¹ë°ë²í¸ê° ìë¡ ë¤ë¦ëë¤.');
      if (mailCode && !/^\d{6}$/.test(mailCode.value())) throw new Error('ë©ì¼ë¡ ë°ì ì¸ì¦ë²í¸ 6ìë¦¬ë¥¼ ìë ¥í´ ì£¼ì¸ì.');
      if (!referral.value().source) throw new Error('ëíë¥¼ ìê² ë ê²½ë¡ë¥¼ ì íí´ ì£¼ì¸ì.');
      const result = await call('/signup', { body: { email: email.value, name: name.value, phone: phone.value, password: pw.value, referral: referral.value(), agreeTerms: terms.box.checked, agreePrivacy: privacy.box.checked, ...(mailCode ? { code: mailCode.value() } : {}) } });
      if (!result.authenticated) { sentView(body, email.value, result.resent ? result.message : ''); return; }
      justJoined = true;
      if (auth && !auth.next) auth.next = 'my';
      await afterAuth();
    });
    email.focus();
  }
  function sentView(body, address, note = '') {
    const box = el('div', 'mb-done');
    box.append(el('h2', '', 'ì¸ì¦ ë©ì¼ì ë³´ëìµëë¤'));
    if (note) box.append(notice(note, 'warn'));
    box.append(el('p', '', `${address} ë©ì¼í¨ìì ì¸ì¦ ë§í¬ë¥¼ ëë¬ ì£¼ì¸ì. ë§í¬ë 24ìê° ëì ì í¨í©ëë¤.`));
    const resend = button('ì¸ì¦ ë©ì¼ ë¤ì ë³´ë´ê¸°', 'bd-btn is-ghost', async () => {
      resend.disabled = true;
      try { const r = await call('/resend', { body: { email: address } }); resend.replaceWith(notice(r.message, 'ok')); } catch (x) { resend.replaceWith(notice(x.message, 'warn')); }
    });
    box.append(resend);
    body.replaceChildren(box);
  }
  function authForgot(body) {
    if (!state.me?.emailVerify) {
      const box = el('div', 'mb-done');
      box.append(el('p', '', 'cs@illusionists.co.kr ë¡ ê°ìí ì´ë©ì¼ê³¼ ì´ë¦ì ì ì´ ìì²­í´ ì£¼ì¸ì. ì´ìì¬ë¬´êµ­ì´ íì¸ í ìì ë¹ë°ë²í¸ë¥¼ ë©ì¼ë¡ ìë´í©ëë¤.'),
        el('p', '', 'ìì ë¹ë°ë²í¸ë¡ ë¡ê·¸ì¸í ë¤ ë´ ì°¸ê°ìì ë¹ë°ë²í¸ë¥¼ ë°ê¿ ì£¼ì¸ì.'));
      const request = el('a', 'bd-btn is-primary', 'ë©ì¼ë¡ ìì²­íê¸°'); request.href = 'mailto:cs@illusionists.co.kr';
      const actions = el('div', 'mb-actions'); actions.append(request, button('ë¡ê·¸ì¸ì¼ë¡ ëìê°ê¸°', 'bd-btn is-ghost', () => openAuth('login')));
      box.append(actions); body.append(box);
      return;
    }
    const form = el('form', 'mb-form');
    const email = input('email', { autocomplete: 'email', empty: 'ê°ìí ì´ë©ì¼ì ìë ¥í´ ì£¼ì¸ì.' });
    const err = errorLine(); const submit = button('ì¬ì¤ì  ë©ì¼ ë°ê¸°', 'bd-btn is-primary is-wide', null, 'submit');
    form.append(field('ê°ìí ì´ë©ì¼', email), err, submit);
    const links = el('p', 'mb-links'); links.append(linkButton('ë¡ê·¸ì¸ì¼ë¡ ëìê°ê¸°', () => openAuth('login')));
    body.append(form, links);
    submitting(form, submit, err, async () => {
      const r = await call('/forgot', { body: { email: email.value } });
      const box = el('div', 'mb-done'); box.append(el('h2', '', 'ë©ì¼ì íì¸í´ ì£¼ì¸ì'), el('p', '', `${r.message} ë§í¬ë 1ìê° ëì ì í¨í©ëë¤.`));
      form.replaceWith(box);
    });
    email.focus();
  }

  // ---------- lock card Â· participation banner ----------
  function lockCard(text, next = 'my') {
    const box = el('section', 'mb-lock');
    const admin = isAdmin();
    const message = admin ? 'ì´ ê´ë¦¬ì ê³ì ì ì°¸ê° íë¡íì´ ì¤ì ëì§ ìììµëë¤.' : text ?? 'ì°¸ê°íë ¤ë©´ ë¡ê·¸ì¸ì´ íìí©ëë¤';
    box.append(svgIcon(ICON.lock, 'mb-lock-icon', 28), el('p', 'mb-lock-text', message));
    if (admin) return box;
    const login = button('', 'bd-btn is-primary mb-lock-btn', () => openAuth('login', { next }));
    login.append(svgIcon(ICON.user, '', 18), el('span', '', 'ë¡ê·¸ì¸'));
    box.append(login);
    return box;
  }
  // D-n in KST calendar days ('D-DAY' on the day).
  function dday(targetIso, nowIso) {
    const day = iso => Math.floor((Date.parse(iso) + 9 * 3600000) / 86400000);
    const n = day(targetIso) - day(nowIso);
    return n <= 0 ? 'D-DAY' : `D-${n}`;
  }
  function ctaState(me) {
    const s = me.schedule; const now = Date.parse(s.now);
    const open = Date.parse(s.submitOpen), teamClose = Date.parse(s.teamClose), submitClose = Date.parse(s.submitClose);
    const board = { label: 'ë¦¬ëë³´ë ë³´ê¸°', hash: 'leaderboard' };
    // teamClose is the first instant after 12/6 23:59, so count days to the minute before it.
    const lastDay = new Date(teamClose - 1).toISOString();
    if (!me.authenticated) {
      if (isAdmin()) return {
        title: 'ëí ì°¸ê°',
        sub: ['ê´ë¦¬ì ê³ì ì ì°¸ê° íë¡í ì¤ì ì íì¸í´ ì£¼ì¸ì.'],
        action: { label: 'ë´ ì°¸ê°', hash: 'my' },
      };
      // ì°¸ê° ì ì²­ì ê³µê³ (11/20)ë¶í° ì´ë ¤ ìê³ , ëí ìì(submitOpen, 11/25)ì ì ì¶ ììë§ ë»íë¤.
      if (now < teamClose) return { title: 'ì°¸ê° ì ì²­ ê°ë¥', sub: ['ë§ê°ê¹ì§ ', dday(lastDay, s.now), ' ë¨ììµëë¤'], action: { label: 'ë¡ê·¸ì¸íê³  ì°¸ê°íê¸°', auth: 'login' } };
      return { title: 'ì°¸ê° ì ì²­ ë§ê°', sub: ['ì ê· ì°¸ê° ì ì²­ì´ ë§ê°ëììµëë¤'], action: board };
    }
    const t = me.team;
    if (!me.application) {
      if (now >= teamClose) return { title: 'ì°¸ê° ì ì²­ ë§ê°', sub: ['ì ê· ì°¸ê° ì ì²­ì´ ë§ê°ëììµëë¤'], action: board };
      return { title: 'ì°¸ê° ì ì²­ìë¥¼ ìì±í´ ì£¼ì¸ì', sub: ['ì ì²­ ë§ê°ê¹ì§ ', dday(lastDay, s.now), ' ë¨ììµëë¤'], action: { label: 'ì°¸ê° ì ì²­íê¸°', hash: 'my' } };
    }
    if (!t) {
      if (now >= teamClose) return { title: 'í êµ¬ì± ë§ê°', sub: ['í êµ¬ì±ì´ ë§ê°ëììµëë¤'], action: board };
      return { title: 'íì ë§ë¤ê±°ë ì´ë ì½ëë¡ í©ë¥íì¸ì', sub: ['í¼ì ì°¸ê°í´ë í ì´ë¦ë§ ì íë©´ ë©ëë¤ Â· ë§ê°ê¹ì§ ', dday(lastDay, s.now)], action: { label: 'í êµ¬ì±íê¸°', hash: 'my' } };
    }
    if (!t.submissions) {
      if (now < open && me.preview) return { title: 'í êµ¬ì± ìë£', sub: ['ê³µê° ì  ë¯¸ë¦¬ë³´ê¸° ì ì¶ì í  ì ììµëë¤'], action: { label: 'ë¯¸ë¦¬ë³´ê¸° ì ì¶íê¸°', hash: 'my' } };
      if (now < open) return { title: 'í êµ¬ì± ìë£', sub: [`ì ì¶ì ${kst(s.submitOpen)}ë¶í° í  ì ììµëë¤`], action: { label: 'ë´ ì°¸ê° ë³´ê¸°', hash: 'my' } };
      if (now >= submitClose) return { title: 'ì ì¶ ë§ê°', sub: ['ì ì¶ ê¸°ê°ì´ ëë¬ìµëë¤'], action: board };
      return { title: 'ì²« ì ì¶ì í´ ë³´ì¸ì', sub: ['ì¤ë ë¨ì íì ', `${t.remainingToday}/${me.limits.dailyLimit}`, ''], action: { label: 'ì ì¶íê¸°', hash: 'my' } };
    }
    return { title: 'ì°¸ê° ì¤', sub: typeof t.bestPublic === 'number' ? ['ìµê³  Public ì ì ', t.bestPublic.toFixed(2), ''] : ['ì±ì  ê²°ê³¼ë¥¼ ê¸°ë¤ë¦¬ê³  ììµëë¤'], action: { label: 'ë´ ì°¸ê° ë³´ê¸°', hash: 'my' } };
  }
  function cta() {
    const wrap = el('div', 'mb-cta');
    const draw = () => {
      wrap.replaceChildren();
      const me = state.me;
      if (!me?.schedule) return;
      if (!me.authenticated && !isAdmin()) wrap.append(lockCard());
      const info = ctaState(me);
      const band = el('section', 'mb-band'); band.setAttribute('aria-label', 'ì°¸ê° ìí');
      const text = el('div', 'mb-band-text');
      const sub = el('p', 'mb-band-sub');
      info.sub.forEach((part, i) => sub.append(i === 1 ? el('strong', '', part) : part));
      text.append(el('p', 'mb-band-title', info.title), sub);
      band.append(svgIcon(ICON.spark, 'mb-band-icon', 22), text);
      if (info.action) {
        const label = [el('span', '', info.action.label), svgIcon(ICON.chevron, '', 18)];
        let act;
        if (info.action.auth) act = button('', 'bd-btn is-primary mb-band-btn', () => openAuth(info.action.auth, { next: 'my' }));
        else { act = anchor('', info.action.hash, 'bd-btn is-primary mb-band-btn'); }
        act.append(...label); band.append(act);
      }
      wrap.append(band);
    };
    wrap.redraw = draw; draw();
    return wrap;
  }

  async function renderVerify(host, token) {
    const wrap = page(host, 'ë©ì¼ ì¸ì¦', notice('ì¸ì¦íê³  ììµëë¤â¦'));
    try {
      await call('/verify', { body: { token } });
      history.replaceState(null, '', location.pathname + location.search + '#verify');
      const card = el('div', 'bd-card mb-done');
      card.append(el('h2', '', 'ë©ì¼ ì¸ì¦ì´ ìë£ëììµëë¤'), el('p', '', 'ë¡ê·¸ì¸í ë¤ ì°¸ê° ì ì²­ìë¥¼ ìì±í´ ì£¼ì¸ì.'), button('ë¡ê·¸ì¸', 'bd-btn is-primary', () => openAuth('login', { next: 'my' })));
      wrap.lastChild.replaceWith(card);
    } catch (error) {
      const card = el('div', 'bd-card mb-done');
      card.append(el('h2', '', token ? 'ì¸ì¦ ë§í¬ê° ë§ë£ëìê±°ë ì´ë¯¸ ì¬ì©ëììµëë¤' : 'ì¸ì¦ ë§í¬ë¥¼ íì¸í´ ì£¼ì¸ì'), el('p', '', 'ì´ë¯¸ ì¸ì¦íë¤ë©´ ë¡ê·¸ì¸í´ ì£¼ì¸ì. ì ì¸ì¦ ë©ì¼ì´ íìíë©´ ê°ìí ì´ë©ì¼ì ìë ¥í´ ì£¼ì¸ì.'));
      const form = el('form', 'bd-inline-form'); const email = input('email', { autocomplete: 'email', placeholder: 'ê°ìí ì´ë©ì¼', empty: 'ê°ìí ì´ë©ì¼ì ìë ¥í´ ì£¼ì¸ì.' });
      const submit = button('ì¸ì¦ ë©ì¼ ë¤ì ë³´ë´ê¸°', 'bd-btn is-primary', null, 'submit'); const err = errorLine();
      form.append(email, submit, err);
      submitting(form, submit, err, async () => { const r = await call('/resend', { body: { email: email.value } }); form.replaceWith(notice(r.message, 'ok')); });
      card.append(form, button('ë¡ê·¸ì¸', 'bd-btn is-ghost', () => openAuth('login', { next: 'my' })));
      wrap.lastChild.replaceWith(card);
    }
  }

  function renderReset(host, token) {
    const form = el('form', 'bd-card mb-form');
    const pw = input('password', { autocomplete: 'new-password', min: 8, max: 64, empty: 'ì ë¹ë°ë²í¸ë¥¼ ìë ¥í´ ì£¼ì¸ì.', short: 'ë¹ë°ë²í¸ë 8ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
    const pw2 = input('password', { autocomplete: 'new-password', min: 8, max: 64, empty: 'ì ë¹ë°ë²í¸ íì¸ì ìë ¥í´ ì£¼ì¸ì.', short: 'ë¹ë°ë²í¸ë 8ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
    const err = errorLine(); const submit = button('ë¹ë°ë²í¸ ë³ê²½', 'bd-btn is-primary is-wide', null, 'submit');
    form.append(field('ì ë¹ë°ë²í¸', pw, '8ì ì´ì'), field('ì ë¹ë°ë²í¸ íì¸', pw2), err, submit);
    page(host, 'ë¹ë°ë²í¸ ì¬ì¤ì ', form);
    submitting(form, submit, err, async () => {
      if (pw.value !== pw2.value) throw new Error('ë¹ë°ë²í¸ê° ìë¡ ë¤ë¦ëë¤.');
      await call('/reset', { body: { token, password: pw.value } });
      history.replaceState(null, '', location.pathname + location.search + '#reset');
      state.loading = null; await ready();
      const card = el('div', 'bd-card mb-done');
      card.append(el('h2', '', 'ë¹ë°ë²í¸ë¥¼ ë³ê²½íìµëë¤'), el('p', '', 'ì ë¹ë°ë²í¸ë¡ ë¤ì ë¡ê·¸ì¸í´ ì£¼ì¸ì.'), button('ë¡ê·¸ì¸', 'bd-btn is-primary', () => openAuth('login', { next: 'my' })));
      form.replaceWith(card);
    });
    pw.focus();
  }

  // ---------- ë´ ì°¸ê° ----------
  // ë´ ì°¸ê° ìì ë í­: ì°¸ê°Â·ì ì¶(#my), ì¸ë¶ ë°ì´í° ì ê³ (#my/data)
  function myTabs(current) {
    const nav = el('nav', 'mb-tabs'); nav.setAttribute('aria-label', 'ë´ ì°¸ê° ë©ë´');
    for (const [key, label, hash] of [['main', 'ì°¸ê°Â·ì ì¶', 'my'], ['data', 'ì¸ë¶ ë°ì´í° ì ê³ ', 'my/data']]) {
      const a = anchor(label, hash, 'mb-tab'); if (key === current) a.setAttribute('aria-current', 'page'); nav.append(a);
    }
    return nav;
  }
  async function renderMy(host, tab = 'main') {
    const me = await ready();
    if (!me.authenticated) { page(host, 'ë´ ì°¸ê°', tab === 'data' ? lockCard('ì¸ë¶ ë°ì´í°ë¥¼ ì ê³ íë ¤ë©´ ë¡ê·¸ì¸í´ ì£¼ì¸ì', 'my/data') : lockCard()); return; }
    if (tab === 'data') return renderDataReports(host, me);
    const wrap = page(host, 'ë´ ì°¸ê°', myTabs('main'));
    if (justJoined) { justJoined = false; wrap.append(notice(`${me.user.name}ë, ê°ìì´ ìë£ëììµëë¤. ìë ììëë¡ ì°¸ê° ì ì²­ì ìì± â í êµ¬ì± â ì ì¶ì ì§íí´ ì£¼ì¸ì.`, 'ok')); }
    const now = Date.parse(me.schedule.now);
    const teamOpen = now < Date.parse(me.schedule.teamClose);
    const steps = [
      [me.emailVerify ? 'ë©ì¼ ì¸ì¦' : 'íìê°ì', true],
      ['ì°¸ê° ì ì²­', Boolean(me.application)],
      ['í êµ¬ì±', Boolean(me.team)],
      ['ì ì¶', Boolean(me.team?.submissions)],
    ];
    const current = steps.findIndex(s => !s[1]);
    const stepper = el('ol', 'mb-steps');
    steps.forEach(([label, done], i) => {
      const li = el('li', `mb-step${done ? ' is-done' : ''}${i === current ? ' is-current' : ''}`);
      li.append(el('span', 'mb-step-no', done ? 'â' : String(i + 1)), el('span', '', label)); stepper.append(li);
    });
    const next = !me.application ? 'ì°¸ê° ì ì²­ìë¥¼ ìì±í´ ì£¼ì¸ì.'
      : !me.team ? 'íì ë§ë¤ê±°ë ì´ë ì½ëë¡ í©ë¥íì¸ì. í¼ì ì°¸ê°í´ë í ì´ë¦ì ì í´ 1ëª íì¼ë¡ ë§ë­ëë¤.'
      : me.team.nameUnset ? 'í ì´ë¦ì ì í´ ì£¼ì¸ì.'   // ë¦¬ëë³´ë íì ì´ë¦ì í ì¹´ë ê²½ê³ ê° ë§íë¤
      : !me.team.submissions ? 'submission.zipì ì ì¶í´ ì£¼ì¸ì.'   // ì ì¶ ê¸°ê°ì ê²°ê³¼ë¬¼ ì ì¶ ì¹´ëê° ë§íë¤
      : 'ì ì¶ ì´ë ¥ê³¼ ì ìë¥¼ íì¸íê³ , ë§ê° ì ì ìµì¢ ì ì¶ì ì§ì íì¸ì.';
    const status = el('section', 'bd-card mb-card mb-status'); status.append(stepper, el('p', 'mb-next', next));
    wrap.append(status, applicationCard(me, teamOpen), teamCard(me, teamOpen));
    if (me.team) wrap.append(await submissionCard(me));   // ê²°ê³¼ íì¼ íì ê²ì¬ë ê²°ê³¼ë¬¼ ì ì¶ ì¹´ë ì(ìë¡ë ì¹¸ ìë)
  }

  // ---------- ì¸ë¶ ë°ì´í° ì ê³ (#my/data): ë°ì´í° íëì í ê±´, íì ëª¨ë ê°ì ëª©ë¡ì ë³¸ë¤. ë§ê° ë¤ìë ë³´ê¸°ë§ ----------
  const DATA_FIELDS = [
    ['dataName', 'ë°ì´í° ì´ë¦'], ['provider', 'ì ê³µ ê¸°ê´ ëë ì ìê¶ì'], ['url', 'ë°ì ê³³ ì£¼ì(URL)'], ['license', 'ë¼ì´ì ì¤'], ['terms', 'ì´ì© ì¡°ê±´'],
    ['freeForAll', 'ëêµ¬ë ë¬´ë£ë¡ ë°ì ì ìëì§'], ['purpose', 'ì¬ì© ëª©ì '], ['imageCount', 'ì¬ì© ì´ë¯¸ì§ ì'], ['method', 'ì§ì Â·AI ì ì ë°©ë²'],
    ['aiModel', 'ì¬ì©í AI ëª¨ë¸'], ['selfLabeled', 'ì§ì  ë¼ë²¨ë§ ì¬ë¶'], ['noEvalData', 'íê° ì¬ì§Â·ë¼ë²¨ ë¯¸ì¬ì© íì¸'],
  ];
  let dataJustSent = '';
  async function renderDataReports(host, me) {
    const wrap = page(host, 'ë´ ì°¸ê°', myTabs('data'));
    const box = card('ì¸ë¶ ë°ì´í° ì ê³ ');
    box.append(el('p', 'mb-lead', 'ëíìì ì¤ ë°ì´í° ë§ê³  ë¤ë¥¸ ë°ì´í°ë¥¼ ì°ë©´ ë°ì´í°ë§ë¤ í ê±´ì© ì ê³ í´ ì£¼ì¸ì. ë±ë¡íë©´ ì ê³ ê° ëëì.'));
    wrap.append(box);
    if (!me.application) { box.append(notice('ì°¸ê° ì ì²­ìë¥¼ ë¨¼ì  ë´ ì£¼ì¸ì.', 'muted'), anchor('ì°¸ê° ì ì²­íë¬ ê°ê¸°', 'my', 'bd-btn is-primary')); return; }
    let data;
    try { data = await call('/data-reports'); } catch (error) { box.append(notice(error.message, 'warn')); return; }
    if (!data.team) { box.append(notice('íì ë§ë¤ê±°ë í©ë¥íë©´ ì ê³ í  ì ìì´ì.', 'muted'), anchor('í êµ¬ì±íë¬ ê°ê¸°', 'my', 'bd-btn is-primary')); return; }
    const facts = el('ul', 'mb-rule-list');
    ['ë§ê°: 12/6(ì¼) 23:59', 'ë©ì¼ë¡ ì´ë¯¸ ë³´ë¸ ì ê³ ë ë¤ì íì§ ììë ë¼ì. ì´ ëª©ë¡ì ãë©ì¼ë¡ ì ì¶ãë¡ í¨ê» ë³´ì¬ì.', 'íì ëêµ¬ë ì ê³ í  ì ìê³ , íì ëª¨ë ê°ì ëª©ë¡ì ë´ì.']
      .forEach(text => facts.append(el('li', '', text)));
    box.append(facts);
    if (dataJustSent) { box.append(notice(`ã${dataJustSent}ã ì ê³ ê° ì ìëììµëë¤.`, 'ok')); dataJustSent = ''; }
    wrap.append(dataReportList(data));
    wrap.append(data.open ? dataReportForm() : card('ì ì ê³ ', notice('ì ê³ ë 12/6(ì¼) 23:59ì ë§ê°ëì´ì. ë±ë¡í ì ê³ ë§ ë³¼ ì ìì´ì.', 'muted')));
  }
  function dataReportList(data) {
    const box = card(`ì°ë¦¬ í ì ê³  ${data.reports.length}ê±´`);
    if (!data.reports.length) { box.append(notice('ìì§ ì ê³ í ë°ì´í°ê° ìì´ì.', 'muted')); return box; }
    const list = el('ul', 'mb-data-list');
    for (const r of data.reports) {
      const li = el('li', 'mb-data-item');
      const head = el('div', 'mb-data-head');
      head.append(el('strong', 'mb-data-name', r.fields.dataName || '(ì´ë¦ ìì)'), el('span', 'mb-chip is-done', r.source === 'mail' ? 'ë©ì¼ë¡ ì ì¶' : 'ì ì¶ ìë£'));
      li.append(head);
      li.append(el('p', 'mb-hint', [r.byName, r.source === 'mail' ? '' : r.at ? fullDate(r.at) + ' ë±ë¡' : ''].filter(Boolean).join(' Â· ')));
      const more = el('details', 'mb-data-more'); more.append(el('summary', '', 'ì ê³  ë´ì© ë³´ê¸°'));
      const dl = el('dl', 'mb-data-dl');
      for (const [key, label] of DATA_FIELDS) {
        const value = r.fields[key];
        const row = el('div'); row.append(el('dt', '', label), el('dd', '', value === true ? 'íì¸í¨' : value === false ? '-' : value || '-')); dl.append(row);
      }
      more.append(dl); li.append(more); list.append(li);
    }
    box.append(list);
    return box;
  }
  function dataReportForm() {
    const form = el('form', 'mb-form');
    const area = (name, { placeholder, max, required = true } = {}) => { const t = el('textarea', 'bd-textarea'); t.name = name; t.rows = 2; t.maxLength = max; t.required = required; if (placeholder) t.placeholder = placeholder; return t; };
    const yesNo = name => { const s = el('select', 'bd-select'); s.name = name; s.required = true; for (const [v, t] of [['', 'ì í'], ['ì', 'ì'], ['ìëì', 'ìëì']]) { const o = el('option', '', t); o.value = v; s.append(o); } return s; };
    const c = {
      dataName: input('text', { max: 200, placeholder: 'ì: AI Hub ê±´ì¤ íì¥ ìí ìí íë¨ ë°ì´í°' }),
      provider: input('text', { max: 200, placeholder: 'ì: íêµ­ì§ë¥ì ë³´ì¬íì§í¥ì(NIA)' }),
      url: input('url', { max: 500, placeholder: 'https://', short: 'ë°ì ê³³ ì£¼ìë https:// ë¡ ììíë ì£¼ìë¡ ìë ¥í´ ì£¼ì¸ì.' }),
      license: input('text', { max: 200, placeholder: 'ì: CC BY 4.0, ê³µê³µëë¦¬ ì 1ì í' }),
      terms: area('terms', { max: 1000, placeholder: 'ì: ì¶ì² íì, ììì  ì´ì© ê¸ì§' }),
      freeForAll: yesNo('freeForAll'),
      purpose: area('purpose', { max: 1000, placeholder: 'ì: ìí ì í ë¶ë¥ê¸° ë³´ì¡° íìµ' }),
      imageCount: input('text', { max: 100, placeholder: 'ì: ì½ 3,000ì¥' }),
      method: area('method', { max: 1000, placeholder: 'ì: ê³µê° ë°ì´í°ë¥¼ ê·¸ëë¡ ì¬ì©' }),
      aiModel: input('text', { required: false, max: 200, placeholder: 'ì: Stable Diffusion XL (ìì¼ë©´ ë¹ì ëì¸ì)' }),
      selfLabeled: yesNo('selfLabeled'),
    };
    c.url.pattern = 'https?://.+';
    const confirm = check('[íì] íê° ì¬ì§ê³¼ íê° ë¼ë²¨ì ì°ì§ ììì´ì', true, 'íê° ì¬ì§Â·ë¼ë²¨ì ì°ì§ ììëì§ íì¸íê³  ì²´í¬í´ ì£¼ì¸ì.');
    const pair = (...fields) => { const row = el('div', 'bd-row'); row.append(...fields); return row; };
    form.append(
      field('ë°ì´í° ì´ë¦', c.dataName),
      pair(field('ì ê³µ ê¸°ê´ ëë ì ìê¶ì', c.provider), field('ë¼ì´ì ì¤', c.license)),
      field('ë°ì ê³³ ì£¼ì(URL)', c.url, 'ë°ì´í°ë¥¼ ë´ë ¤ë°ì íì´ì§ ì£¼ìë¥¼ ì ì´ ì£¼ì¸ì.'),
      field('ì´ì© ì¡°ê±´', c.terms),
      pair(field('ëêµ¬ë ë¬´ë£ë¡ ë°ì ì ìëì§', c.freeForAll), field('ì¬ì© ì´ë¯¸ì§ ì', c.imageCount)),
      field('ì¬ì© ëª©ì ', c.purpose),
      field('ì§ì Â·AI ì ì ë°©ë²', c.method, 'ë°ì ë°ì´í°ë¥¼ ê·¸ëë¡ ì°ë©´ ãê·¸ëë¡ ì¬ì©ãì´ë¼ê³  ì ì´ ì£¼ì¸ì.'),
      pair(field('ì¬ì©í AI ëª¨ë¸', c.aiModel, 'AIë¡ ë§ë  ë°ì´í°ë§ ì ì´ ì£¼ì¸ì.'), field('ì§ì  ë¼ë²¨ë§ ì¬ë¶', c.selfLabeled)),
      confirm.label,
    );
    const err = errorLine(); const submit = button('ì ê³ íê¸°', 'bd-btn is-primary', null, 'submit');
    const actions = el('div', 'mb-actions'); actions.append(submit);
    form.append(err, actions);
    submitting(form, submit, err, async () => {
      const body = { csrf: csrf(), noEvalData: confirm.box.checked };
      for (const [key, node] of Object.entries(c)) body[key] = node.value;
      const { report } = await call('/data-reports', { body });
      dataJustSent = report.fields.dataName;
      await renderDataReports(document.getElementById('kw-page-host'), state.me);
      document.getElementById('kw-page-host')?.scrollIntoView({ block: 'start' });
    });
    const box = card('ì ì ê³ ', el('p', 'mb-hint', 'ë°ì´í° íëì í ê±´ì© ì ì´ ì£¼ì¸ì. ì¬ì©í AI ëª¨ë¸ ë§ê³ ë ëª¨ë íììì.'), form);
    return box;
  }

  // ---------- ë´ ì ë³´: ê³ì  ì ë³´(ë³´ê¸°ë§), ë¹ë°ë²í¸ ë³ê²½, ë¡ê·¸ìì ----------
  async function renderAccount(host) {
    const me = await ready();
    if (!me.authenticated) { page(host, 'ë´ ì ë³´', lockCard('ë´ ì ë³´ë¥¼ ë³´ë ¤ë©´ ë¡ê·¸ì¸ì´ íìí©ëë¤', 'account')); if (!isAdmin()) openAuth('login', { next: 'account' }); return; }
    const wrap = page(host, 'ë´ ì ë³´');
    const r = me.user.referral;
    const list = el('dl', 'mb-dl is-four');
    [['ì´ë¦', me.user.name], ['ì´ë©ì¼', me.user.email], ['ê°ìì¼', me.user.createdAt ? fullDate(me.user.createdAt) : '-'], ['ëíë¥¼ ìê² ë ê²½ë¡', !r ? 'ë¯¸ìë ¥' : r.source === 'ê¸°í' && r.etc ? `ê¸°í (${r.etc})` : r.source]]
      .forEach(([k, v]) => { const row = el('div'); row.append(el('dt', '', k), el('dd', '', v)); list.append(row); });
    const info = card('ê³ì  ì ë³´', list, el('p', 'mb-hint', 'ì´ë©ì¼ ë³ê²½ì´ë íì íí´ë cs@illusionists.co.kr ë¡ ìì²­í´ ì£¼ì¸ì.'));
    info.querySelector('.mb-card-title').append(button('ë¡ê·¸ìì', 'bd-btn is-ghost mb-title-action', logout));
    wrap.append(info);
    if (!me.operator) { const pw = passwordCard(); pw.open = true; wrap.append(pw); }
  }
  const rerender = () => { const host = document.getElementById('kw-page-host'); if (host) { state.loading = null; return renderMy(host); } return Promise.resolve(); };
  function card(title, ...nodes) {
    const box = el('section', 'bd-card mb-card'); box.append(el('h2', 'mb-card-title', title), ...nodes); return box;
  }

  // Signup mail code (me.emailVerify): ãì¸ì¦ë²í¸ ë°ê¸°ã mails a 6-digit code that signup checks.
  function mailCodeStep(email) {
    const node = el('div', 'mb-mailcode');
    const send = button('ì¸ì¦ë²í¸ ë°ê¸°', 'bd-btn is-primary mb-mailcode-btn', null, 'button');
    const code = input('text', { autocomplete: 'one-time-code', placeholder: 'ì«ì 6ìë¦¬', max: 6, empty: 'ë©ì¼ë¡ ë°ì ì¸ì¦ë²í¸ 6ìë¦¬ë¥¼ ìë ¥í´ ì£¼ì¸ì.', short: 'ë©ì¼ë¡ ë°ì ì¸ì¦ë²í¸ 6ìë¦¬ë¥¼ ìë ¥í´ ì£¼ì¸ì.' }); code.inputMode = 'numeric'; code.pattern = '\\d{6}';
    const status = el('span', 'mb-hint mb-mailcode-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    node.append(field('ì¸ì¦ë²í¸', code, 'ë©ì¼ë¡ ë°ì 6ìë¦¬ ì«ìë¥¼ ìë ¥í´ ì£¼ì¸ì.'), status);
    let timer = null;
    const wait = seconds => {
      clearInterval(timer); send.disabled = true;
      const tick = () => {
        if (seconds <= 0) { clearInterval(timer); send.disabled = false; send.textContent = 'ì¸ì¦ë²í¸ ë¤ì ë°ê¸°'; return; }
        send.textContent = `ë¤ì ë°ê¸° (${seconds--}ì´)`;
      };
      tick(); timer = setInterval(tick, 1000);
    };
    send.addEventListener('click', async () => {
      if (!email.checkValidity() || !email.value.trim()) { status.textContent = 'ì´ë©ì¼ ì£¼ìë¥¼ ë¨¼ì  íì¸í´ ì£¼ì¸ì.'; email.focus(); return; }
      send.disabled = true; status.textContent = 'ë³´ë´ë ì¤ìëë¤â¦';
      try {
        const sent = await call('/signup/code', { body: { email: email.value } });
        status.textContent = `ì¸ì¦ë²í¸ë¥¼ ë©ì¼ë¡ ë³´ëìµëë¤. ${Math.round((sent.expiresIn || 600) / 60)}ë¶ ìì ìë ¥í´ ì£¼ì¸ì.`;
        wait(sent.resendIn || 60); code.focus();
      } catch (error) {
        status.textContent = error.message;
        if (error.data?.retryAfter) wait(error.data.retryAfter); else send.disabled = false;
      }
    });
    return { node, send, value: () => code.value.trim() };
  }

  function applicationCard(me, open) {
    const a = me.application;
    if (a && !applicationCard.editing) {
      const list = el('dl', 'mb-dl');
      const dateValue = APPLICATION_DATE_FIELD.value(me);
      [['ì´ë¦', a.name], ['ì°ë½ì²', a.phone.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3')], ['ìì', a.affiliation ? `${a.affiliationType} Â· ${a.affiliation}` : a.affiliationType], [APPLICATION_DATE_FIELD.label, dateValue ? fullDate(dateValue) : '-']]
        .forEach(([k, v]) => { const row = el('div'); row.append(el('dt', '', k), el('dd', '', v)); list.append(row); });
      list.classList.add('is-four');
      const box = card('ì°¸ê° ì ì²­ì', list);
      const title = box.querySelector('.mb-card-title');
      title.append(el('span', 'mb-chip is-done', 'ì ì¶ ìë£'));
      if (open) title.append(button('ì ì²­ì ìì ', 'bd-btn is-ghost mb-title-action', () => { applicationCard.editing = true; rerender(); }));
      return box;
    }
    if (!open) return card('ì°¸ê° ì ì²­ì', notice('ì°¸ê° ì ì²­ì 12/6 23:59ì ë§ê°ëììµëë¤.', 'warn'));
    const form = el('form', 'mb-form');
    const name = input('text', { autocomplete: 'name', min: 2, max: 20, value: a?.name || me.user.name, empty: 'ì´ë¦ì ìë ¥í´ ì£¼ì¸ì.', short: 'ì´ë¦ì 2ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
    const phone = input('tel', { autocomplete: 'tel', placeholder: '010-0000-0000', value: a?.phone || me.user.phone || '', empty: 'í´ëí° ë²í¸ë¥¼ ìë ¥í´ ì£¼ì¸ì.' }); phone.inputMode = 'tel';
    const type = el('select', 'bd-select'); type.required = true; type.dataset.empty = 'ìì ì íì ì íí´ ì£¼ì¸ì.';
    const blank = el('option', '', 'ì í'); blank.value = ''; type.append(blank);
    AFFILIATIONS.forEach(v => { const o = el('option', '', v); o.value = v; type.append(o); }); type.value = a?.affiliationType || '';
    const org = input('text', { required: false, max: 40, value: a?.affiliation || '', placeholder: 'íêµÂ·íì¬ëª (ì í)' });
    const row = el('div', 'bd-row'); row.append(field('ì´ë¦', name), field('í´ëí°', phone));
    const row2 = el('div', 'bd-row'); row2.append(field('ìì ì í', type), field('ììëª', org));
    // ì²´í¬ë 3ê°: â  ì°¸ê° ìê²©Â·ëí ê·ì (ìë ê·ì  ë¤ ë¬¸ì¥ì ëª©ë¡ì¼ë¡ë§), â¡ ê°ì¸ì ë³´, â¢ ììì ì´ì©íë½. ìë²ìë ìì ê³¼ ê°ì´ eligibleÂ·agreeRules ë¥¼ í¨ê» ë³´ë¸ë¤.
    const RULES = [
      'í ì¬ëì í ê³ì , í íì¼ë¡ë§ ì°¸ê°í©ëë¤. ì¬ë¬ ê³ì ì´ë ì¬ë¬ íì¼ë¡ ì ì¶íë©´ í´ë¹ í ëª¨ë ì¤ê²©ë©ëë¤.',
      'ì ì¶ë¬¼ì ì¸í°ë·ì´ ì°¨ë¨ë ì±ì  íê²½ìì ì¤íë©ëë¤. ì¸ë¶ APIÂ·ìê²© ëª¨ë¸ì í¸ì¶í  ì ìê³ , íìí ëª¨ë¸ì ZIPì ë£ì´ì¼ í©ëë¤.',
      'íê° ì¬ì§ì ì¬ëì´ ë¼ë²¨ì ë¶ì´ê±°ë íê° ì¬ì§ì ì°¾ì íìµì ì°ë íìë ê¸ì§ëë©°, íì¸ëë©´ ì¤ê²©ë©ëë¤.',
      'ì ì¶ì íë£¨ 2íê¹ì§ì´ê³ , ì ì¶ ë§ê°ì 12/13(ì¼) 10:00ìëë¤.',
    ];
    const rulesList = el('ul', 'mb-rule-list'); RULES.forEach(text => rulesList.append(el('li', '', text)));
    const checks = [
      check('[íì] ì°¸ê° ìê²©ì íì¸íê³  ëí ê·ì ì ëìí©ëë¤', true, 'ì°¸ê° ìê²©ê³¼ ëí ê·ì ì ëìí´ ì£¼ì¸ì.', 'ëíë¯¼êµ­ êµ­ë¯¼ì ë§ 14ì¸ ì´ìì´ë©´ ê°ì¸ ëë íì¼ë¡ ì°¸ê°í  ì ììµëë¤. êµ­ë´ì ì²´ë¥ ì¤ì¸ ì¸êµ­ì¸ì ëíë¯¼êµ­ êµ­ë¯¼ì´ 1ëª ì´ì í¬í¨ë íì¼ë¡ ì°¸ê°í  ì ììµëë¤. ê°ì¸ ì°¸ê°ë ë¶ê°í©ëë¤. íì ìµë 5ì¸ê¹ì§ìëë¤. íì ì ë³´ë¡ ì ì²­íë©´ ì¤ê²©ë©ëë¤. ëí ê·ì ì íµì¬ì ìëì ê°ê³ , ì ì²´ ê·ì ì ãëí ê·ì  ë³´ê¸°ãìì ë³¼ ì ììµëë¤.'),
      check('[íì] ê°ì¸ì ë³´ ìì§Â·ì´ì©ì ëìí©ëë¤', true, 'ê°ì¸ì ë³´ ìì§Â·ì´ì©ì ëìí´ ì£¼ì¸ì.', 'ìì§ í­ëª©: ì´ë¦ Â· í´ëí° ë²í¸ Â· ìì / ëª©ì : ì°¸ê° ê´ë¦¬, ì¬ì¬, ììê³¼ ìë´ ë°ì¡ / ë³´ì  ê¸°ê°: ëí ì¢ë£ í 1ë ë³´ê´ ë¤ íê¸°. ìììì ììÂ·ì ì° ì¦ë¹ì ê´ê³ ë²ë ¹ì´ ì í ê¸°ê°ê¹ì§ ë³´ê´í©ëë¤.'),
      check('[íì] ììì ì´ì©íë½ ì¡°ê±´ì ëìí©ëë¤', true, 'ììì ì´ì©íë½ ì¡°ê±´ì ëìí´ ì£¼ì¸ì.', 'ìì ì íëªÂ·ì´ë¦ê³¼ ìì ê²°ê³¼ë¥¼ íë³´ì ì¬ì©í  ì ìê³ , ììíì íìµÂ·ì¶ë¡  ì½ë, ê°ì¤ì¹, ì¤í íê²½ ì¤ëª, ê²°ê³¼ë³´ê³ ì ë±ì ê¸°í ìì ì ì¶í©ëë¤.'),
    ];
    const agree = el('div', 'mb-agree'); agree.append(checks[0].label, rulesList, checks[1].label, checks[2].label);
    const guide = anchor('ëí ê·ì  ë³´ê¸°', rulesHash(), 'mb-link-inline');   // ê·ì¹ ê³µê°(11/25 10:00) ì ìë ëìì¬í­ì¼ë¡
    const err = errorLine(); const submit = button(a ? 'ìì  ì ì¥' : 'ì ì²­ì ì ì¶', 'bd-btn is-primary', null, 'submit');
    const actions = el('div', 'mb-actions'); actions.append(submit);
    if (a) actions.append(button('ì·¨ì', 'bd-btn is-ghost', () => { applicationCard.editing = false; rerender(); }));
    if (!a) form.append(el('p', 'mb-lead', 'íì ë§ë¤ê±°ë ì´ë ì½ëë¡ í©ë¥íë ¤ë©´ ë¨¼ì  ì´ ì ì²­ìë¥¼ ë´ ì£¼ì¸ì. íìë ê°ì ì ì²­ìë¥¼ ëëë¤. í¼ì ì°¸ê°í´ë ê°ì ìììëë¤.'));
    form.append(row, row2, guide, agree, err, actions);
    submitting(form, submit, err, async () => {
      await call('/application', { body: { csrf: csrf(), name: name.value, phone: phone.value, affiliationType: type.value, affiliation: org.value, eligible: checks[0].box.checked, agreeRules: checks[0].box.checked, agreePrivacy: checks[1].box.checked, agreeLicense: checks[2].box.checked } });
      applicationCard.editing = false; rerender(); onChange(state.me);
    });
    return card('ì°¸ê° ì ì²­ì', form);
  }

  function teamCard(me, open) {
    const t = me.team;
    if (!me.application) return card('í', notice('ì°¸ê° ì ì²­ìë¥¼ ì ì¶íë©´ íì ë§ë¤ê±°ë í©ë¥í  ì ììµëë¤.', 'muted'));
    if (!t) {
      if (!open) return card('í', notice('í êµ¬ì±ì 12/6 23:59ì ë§ê°ëììµëë¤.', 'warn'));
      const box = card('í');
      box.append(el('p', 'mb-lead', `ëª¨ë  ì°¸ê°ìë 1~${me.limits.teamMax}ëª íì¼ë¡ ì°¸ê°í©ëë¤. í¼ì ì°¸ê°í´ë í ì´ë¦ì ì í´ íì ë§ë¤ê³ , íìì ê°ì ê°ìÂ·ì ì²­í ë¤ ì´ë ì½ëë¡ í©ë¥í©ëë¤.`));
      const grid = el('div', 'mb-team-grid');
      const create = el('form', 'mb-option'); const tname = input('text', { min: 2, max: 20, placeholder: 'í ì´ë¦ (2~20ì)', empty: 'í ì´ë¦ì ìë ¥í´ ì£¼ì¸ì.', short: 'í ì´ë¦ì 2ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
      const cErr = errorLine(); const cBtn = button('í ë§ë¤ê¸°', 'bd-btn is-primary', null, 'submit');
      create.append(el('h3', '', 'í ë§ë¤ê¸°'), tname, cBtn, cErr);
      submitting(create, cBtn, cErr, async () => { await call('/team', { body: { csrf: csrf(), name: tname.value } }); rerender(); });
      const join = el('form', 'mb-option'); const code = input('text', { min: 8, max: 8, placeholder: 'ì´ë ì½ë 8ìë¦¬', empty: 'ì´ë ì½ë 8ìë¦¬ë¥¼ ìë ¥í´ ì£¼ì¸ì.', short: 'ì´ë ì½ë 8ìë¦¬ë¥¼ ìë ¥í´ ì£¼ì¸ì.' }); code.autocapitalize = 'characters';
      const jErr = errorLine(); const jBtn = button('í©ë¥íê¸°', 'bd-btn is-primary', null, 'submit');
      join.append(el('h3', '', 'ì´ë ì½ëë¡ í©ë¥'), code, jBtn, jErr);
      submitting(join, jBtn, jErr, async () => {
        if (code.value.trim().length !== 8) { code.focus(); throw new Error('ì´ë ì½ë 8ìë¦¬ë¥¼ ìë ¥í´ ì£¼ì¸ì.'); }
        await call('/team/join', { body: { csrf: csrf(), code: code.value } }); rerender();
      });
      grid.append(create, join); box.append(grid);
      return box;
    }
    const box = card('í');
    const title = box.querySelector('.mb-card-title'); title.textContent = t.name;
    title.append(el('span', 'mb-chip is-team', `í Â· ${t.members.length}/${me.limits.teamMax}ëª`));
    if (t.nameUnset) box.append(notice(`í ì´ë¦ì ì í´ ì£¼ì¸ì. ì§ê¸ í ì´ë¦ì ì°¸ê°ì ì´ë¦ì´ë¼, ì íê¸° ì ê¹ì§ ë¦¬ëë³´ëìë ã${t.displayName}ãë¡ ë³´ìëë¤.${t.leader ? '' : ' í ì´ë¦ì íì¥ì´ ì í©ëë¤.'}`, 'warn'));
    if (t.leader && open) {
      const rename = el('form', 'mb-rename'); const rname = input('text', { min: 2, max: 20, value: t.nameUnset ? '' : t.name, placeholder: 'í ì´ë¦ (2~20ì)', empty: 'í ì´ë¦ì ìë ¥í´ ì£¼ì¸ì.', short: 'í ì´ë¦ì 2ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
      const rErr = errorLine(); const rBtn = button(t.nameUnset ? 'í ì´ë¦ ì íê¸°' : 'í ì´ë¦ ë°ê¾¸ê¸°', t.nameUnset ? 'bd-btn is-primary' : 'bd-btn is-ghost', null, 'submit');
      rename.append(field('í ì´ë¦', rname, 'í êµ¬ì± ë§ê°(12/6 23:59) ì ê¹ì§ íì¥ì´ ë°ê¿ ì ììµëë¤'), rBtn, rErr);
      submitting(rename, rBtn, rErr, async () => { await call('/team/name', { body: { csrf: csrf(), name: rname.value } }); rerender(); });
      box.append(rename);
    }
    const list = el('ul', 'mb-members');
    t.members.forEach(m => { const li = el('li'); li.append(el('span', 'mb-member-name', m.name)); if (m.leader) li.append(el('span', 'mb-chip is-leader', 'íì¥')); if (m.me) li.append(el('span', 'mb-me', 'ë')); list.append(li); });
    box.append(list);
    if (t.code) {
      const codeRow = el('div', 'mb-code');
      const value = el('strong', 'mb-code-value', t.code);
      const copy = button('ë³µì¬', 'bd-btn is-ghost', async () => { try { await navigator.clipboard.writeText(t.code); copy.textContent = 'ë³µì¬ë¨'; } catch { copy.textContent = 'ì§ì  ë³µì¬í´ ì£¼ì¸ì'; } setTimeout(() => { copy.textContent = 'ë³µì¬'; }, 1800); });
      codeRow.append(el('span', 'mb-code-label', 'ì´ë ì½ë'), value, copy);
      if (t.leader && open) codeRow.append(button('ì ì½ë ë°ê¸', 'bd-btn is-ghost', async () => { try { await call('/team/code', { body: { csrf: csrf() } }); rerender(); } catch (x) { alert(x.message); } }));
      box.append(codeRow);
      if (t.members.length < me.limits.teamMax && open) box.append(el('p', 'mb-hint', 'íììê² ì´ë ì½ëë¥¼ ì ë¬í´ ì£¼ì¸ì. íìì ê°ìÂ·ì°¸ê° ì ì²­ í ë´ ì°¸ê°ìì ì½ëë¥¼ ìë ¥í©ëë¤.'));
    } else if (!t.leader && open && t.members.length < me.limits.teamMax) box.append(el('p', 'mb-hint', 'íì ì´ëë íì¥ì´ ì´ë ì½ëë¡ í©ëë¤.'));
    const err = errorLine();
    if (!open) box.append(notice('í êµ¬ì±ì´ ë§ê°ëì´ íìì ë°ê¿ ì ììµëë¤.', 'muted'));
    else if (t.submissions) box.append(notice('ì ì¶ ê¸°ë¡ì´ ìë íì ëê° ì ììµëë¤. ë³ê²½ì´ íìíë©´ cs@illusionists.co.kr ë¡ ë¬¸ìí´ ì£¼ì¸ì.', 'muted'));
    else {
      const leave = button('í ëê°ê¸°', 'bd-btn is-danger', async () => {
        if (!confirm(t.members.length === 1 ? 'ë§ì§ë§ íìì´ ëê°ë©´ íì´ ì­ì ë©ëë¤. ëê°ê¹ì?' : 'íìì ëê°ê¹ì?')) return;
        try { await call('/team/leave', { body: { csrf: csrf() } }); rerender(); } catch (x) { err.textContent = x.message; }
      });
      box.append(leave, err);
    }
    return box;
  }

  // Large ZIP: create â parts â complete. Parts go straight to storage with presigned URLs when the server offers them
  // (falls back to the Worker if that path fails), 4 at a time, each retried with backoff. A failure keeps the upload:
  // choosing the same file again resumes it (create returns the parts already stored). Only ãìë¡ë ì·¨ìã aborts.
  // job: { cancelled, xhrs:Set, onPhase(name) } â ãìë¡ë ì·¨ìã aborts every open request and the multipart upload.
  const cancelled = () => Object.assign(new Error('ìë¡ëë¥¼ ì·¨ìíìµëë¤.'), { cancelled: true });
  const PART_TRIES = 8;
  const fingerprintOf = file => `${file.name}|${file.size}|${file.lastModified}`;
  // 1s, 2s, 4s â¦ up to 60s, with jitter; waits for the network to come back first.
  const backoff = attempt => new Promise(resolve => {
    const go = () => setTimeout(resolve, Math.min(60000, 1000 * 2 ** (attempt - 1)) * (0.75 + Math.random() / 2));
    if (typeof navigator !== 'undefined' && navigator.onLine === false) window.addEventListener('online', go, { once: true }); else go();
  });
  function sendPart(target, blob, onProgress, job) {
    return new Promise((resolve, reject) => {
      if (job.cancelled) { reject(cancelled()); return; }
      const xhr = new XMLHttpRequest(); job.xhrs.add(xhr);
      xhr.open('PUT', target.url);
      if (!target.direct) { xhr.setRequestHeader('Content-Type', 'application/octet-stream'); xhr.setRequestHeader('X-CSRF', csrf()); }
      xhr.upload.onprogress = e => onProgress(e.loaded);
      xhr.onload = () => {
        job.xhrs.delete(xhr);
        let body = {}; try { body = JSON.parse(xhr.responseText); } catch {}
        if (xhr.status === 200 && (target.direct || body.etag)) resolve(target.direct ? { etag: xhr.getResponseHeader('ETag') } : body);
        else reject(Object.assign(new Error(body.error || 'ì¡°ê°ì ì¬ë¦¬ì§ ëª»íìµëë¤.'), { status: xhr.status }));
      };
      xhr.onerror = () => { job.xhrs.delete(xhr); reject(Object.assign(new Error('ìë¡ëê° ì¤ê°ì ëê²¼ìµëë¤.'), { status: 0 })); };
      xhr.onabort = () => { job.xhrs.delete(xhr); reject(cancelled()); };
      xhr.send(blob);
    });
  }
  async function uploadInParts(file, memo, bar, status, job) {
    const ask = extra => call('/submissions/upload/create', { body: { csrf: csrf(), size: file.size, name: file.name, memo, fingerprint: fingerprintOf(file), direct: true, ...extra } });
    let plan;
    try { plan = await ask(); } catch (error) {
      // My other file is still holding today's slot: offer to drop it and send this one.
      const mine = error.status === 429 && error.data?.uploading?.find(u => u.mine);
      if (!mine || !confirm(`ì¬ë¦¬ë¤ ë©ì¶ íì¼(${mine.fileName}, ${sizeText(mine.size)})ì´ ììµëë¤. ê·¸ ìë¡ëë¥¼ ì·¨ìíê³  ì´ íì¼ì ì¬ë¦´ê¹ì?`)) throw error;
      plan = await ask({ replace: true });
    }
    if (job.cancelled) { call('/submissions/upload/abort', { body: { csrf: csrf(), id: plan.id } }).catch(() => {}); throw cancelled(); }
    const sizeOf = n => Math.min(file.size, n * plan.partSize) - (n - 1) * plan.partSize;
    const loaded = new Array(plan.parts).fill(0);
    const done = new Set(plan.done || []);
    const etags = new Map();   // only needed when the server cannot list the stored parts itself
    done.forEach(n => { loaded[n - 1] = sizeOf(n); });
    const show = () => {
      const sent = loaded.reduce((a, b) => a + b, 0);
      bar.value = Math.min(99, Math.floor(sent / file.size * 100));
      status.textContent = `${sizeText(sent)} / ${sizeText(file.size)} ì¬ë¦¬ë ì¤`;
    };
    show();
    if (plan.resumed && done.size) job.onResume?.(done.size, plan.parts);
    let direct = plan.direct;
    let directFails = 0;
    const urls = new Map();
    const urlFor = async n => {
      if (!urls.has(n)) {
        const want = []; for (let i = n; i <= plan.parts && want.length < 50; i++) if (!done.has(i) && !urls.has(i)) want.push(i);
        const got = await call('/submissions/upload/urls', { body: { csrf: csrf(), id: plan.id, parts: want } }).catch(error => { throw Object.assign(error, { signing: true }); });
        Object.entries(got.urls).forEach(([k, v]) => urls.set(Number(k), v));
      }
      return urls.get(n);
    };
    const queue = []; for (let n = 1; n <= plan.parts; n++) if (!done.has(n)) queue.push(n);
    const worker = async () => {
      while (queue.length) {
        const n = queue.shift();
        const blob = file.slice((n - 1) * plan.partSize, (n - 1) * plan.partSize + sizeOf(n));
        for (let attempt = 1; ; attempt++) {
          const viaDirect = direct;
          try {
            const target = viaDirect ? { direct: true, url: await urlFor(n) } : { url: `${api}/submissions/upload/part?id=${plan.id}&part=${n}` };
            const sent = await sendPart(target, blob, x => { loaded[n - 1] = x; show(); }, job);
            if (sent.etag) etags.set(n, sent.etag);
            loaded[n - 1] = blob.size; done.add(n); show(); if (viaDirect) directFails = 0;
            break;
          } catch (error) {
            loaded[n - 1] = 0; show();
            if (error.cancelled || job.cancelled) throw error;
            if (viaDirect) {
              urls.delete(n);   // expired or refused URL: sign again
              // Storage unreachable from this network (firewall, extension): keep going through the Worker.
              if (error.signing || (error.status === 0 && ++directFails >= 3)) direct = false;
            } else if ([400, 403, 404, 409].includes(error.status)) throw error;
            if (attempt >= PART_TRIES) throw error;
            await backoff(attempt);
          }
        }
      }
    };
    try { await Promise.all([worker(), worker(), worker(), worker()]); }
    catch (error) {
      job.xhrs.forEach(x => x.abort());   // stop the other workers too
      if (error.cancelled || job.cancelled) { job.cancelled = true; call('/submissions/upload/abort', { body: { csrf: csrf(), id: plan.id } }).catch(() => {}); throw cancelled(); }
      job.cancelled = true;
      throw Object.assign(new Error(`${error.message} ì¬ë¦° ë¶ë¶ì ê·¸ëë¡ ë¨ì ììµëë¤. ê°ì íì¼ì ë¤ì ê³ ë¥´ë©´ ì´ì´ì ì¬ë¦½ëë¤.`), { kept: true });
    }
    job.onPhase('complete');   // í©ì¹ë ì¤ìë ì·¨ìí  ì ìë¤(ìë²ê° ì´ë¯¸ ì ì ì¤)
    status.textContent = 'ì¬ë¦° ì¡°ê°ì í©ì¹ê³  ZIP êµ¬ì¡°ë¥¼ íì¸íë ì¤ìëë¤â¦';
    const list = etags.size === plan.parts ? [...etags].map(([partNumber, etag]) => ({ partNumber, etag })) : [];
    return call('/submissions/upload/complete', { body: { csrf: csrf(), id: plan.id, parts: list } });
  }

  // ãê²°ê³¼ íì¼ íì ê²ì¬ã: ë¡ì»¬ìì ë§ë  submission.jsonl ì ì¬ë¦¬ë©´ íìë§ ë³¸ë¤(ì ëµÂ·ì ìÂ·íìì ë¬´ê´).
  function formatCheck(me) {
    const wrap = el('div', 'mb-format-check');
    const picker = el('input'); picker.type = 'file'; picker.accept = '.jsonl,.json,.txt,application/jsonl,text/plain'; picker.hidden = true;
    const link = button('ê²°ê³¼ íì¼ íì ê²ì¬', 'mb-link-btn mb-format-link', () => picker.click());
    const hint = el('span', 'mb-hint', ` Â· ë´ ì»´í¨í°ìì ë§ë  submission.jsonl(${sizeText(me.limits.checkMax)}ê¹ì§)ì íìë§ íì¸í©ëë¤. ì ìì ì ì¶ íììë ê´ê³ììµëë¤.`);
    const result = el('div', 'mb-check-result'); result.setAttribute('role', 'status');
    picker.addEventListener('change', async () => {
      const chosen = picker.files[0]; picker.value = ''; if (!chosen) return;
      result.replaceChildren(el('p', 'mb-hint', `${chosen.name} ê²ì¬ ì¤â¦`));
      if (chosen.size > me.limits.checkMax) { result.replaceChildren(notice(`íì¼ì´ ëë¬´ í½ëë¤. ${sizeText(me.limits.checkMax)}ê¹ì§ ê²ì¬í  ì ììµëë¤.`, 'warn')); return; }
      let data;
      try {
        const res = await fetch(`${api}/check`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/octet-stream', 'X-CSRF': csrf() }, body: chosen });
        data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'ê²ì¬íì§ ëª»íìµëë¤. ì ì í ë¤ì ìëí´ ì£¼ì¸ì.');
      } catch (x) { result.replaceChildren(notice(x.message, 'warn')); return; }
      if (data.fatal) { result.replaceChildren(notice(data.fatal, 'warn')); return; }
      const head = data.ok ? `${chosen.name}: ${data.lines}ì¤ ëª¨ë íìì ë§ìµëë¤.` : `${chosen.name}: ${data.lines}ì¤ ì¤ ${data.valid}ì¤ íµê³¼, ${data.problemCount}ì¤ ë¬¸ì `;
      const parts = [notice(head, data.ok ? 'ok' : 'warn')];
      if (data.sampleIds) parts.push(el('p', 'mb-hint', `íê° ì¬ì§ id(32ìë¦¬) íìì´ ìë ${data.sampleIds}ì¤ì íìµ ë°ì´í° idë¡ ë³´ê³  íìë§ íì¸íìµëë¤. ì¤ì  ì±ì ììë íê° ì¬ì§ ëª©ë¡(manifest)ì ìë idì ì¤ì ë¬´í¨ìëë¤.`));
      if (data.problems?.length) {
        const list = el('ul', 'mb-check-list');
        data.problems.forEach(problem => {
          const item = el('li'); item.append(el('strong', '', `${problem.line}ë²ì§¸ ì¤`));
          problem.reasons.slice(0, 4).forEach(reason => item.append(el('span', '', reason)));
          if (problem.reasons.length > 4) item.append(el('span', '', `ì¸ ${problem.reasons.length - 4}ê±´`));
          list.append(item);
        });
        parts.push(list);
        if (data.problemCount > data.problems.length) parts.push(el('p', 'mb-hint', `ìì ${data.problems.length}ì¤ë§ ë³´ì¬ ëë¦½ëë¤ (ë¬¸ì  ìë ì¤ ëª¨ë ${data.problemCount}ì¤).`));
      }
      result.replaceChildren(...parts);
    });
    const row = el('p', 'mb-format-row'); row.append(link, hint);
    wrap.append(picker, row, result);
    return wrap;
  }
  async function submissionCard(me) {
    let data;
    try { data = await call('/submissions'); } catch (error) { return card('ì ì¶', notice(error.message, 'warn')); }
    const view = recordView(data);
    const box = el('section', 'bd-card mb-card mb-submit-card');
    const title = el('h2', 'mb-card-title mb-submit-title'); title.append(svgIcon('<path d="M12 16V4"/><path d="m6 10 6-6 6 6"/><path d="M4 20h16"/>', 'mb-submit-icon', 22), el('span', '', 'ê²°ê³¼ë¬¼ ì ì¶'));
    const head = el('div', 'mb-submit-headline'); head.append(title);
    box.append(head);
    if (!data.subs.length) box.append(el('p', 'mb-submit-lead', 'submission.zipì ì´ê³³ì ì¬ë¦¬ë©´ ì±ì  ìë²ìì ì¤íí´ ì ìë¥¼ ëëë¤.'));
    // One summary line instead of the quota block: ë¨ì íì Â· ëê¸° Â· ì¤í ì¤ Â· ê³µê° ëê¸° Â· ìµì¢.
    const summary = el('p', 'mb-rec-summary');
    view.summary.forEach((part, i) => {
      if (i) summary.append(el('span', 'mb-rec-dot', 'Â·'));
      const item = el('span', `mb-rec-part${part.label === 'ìµì¢:' ? ' is-final' : ''}`);
      if (part.value) item.append(`${part.label} `, el('strong', '', part.value)); else item.textContent = part.label;
      summary.append(item);
    });
    box.append(summary);
    if (!data.open) box.append(notice(Date.now() < Date.parse(data.submitOpen) ? `ì ì¶ì ${kst(data.submitOpen)}ë¶í° í  ì ììµëë¤.` : 'ì ì¶ì´ ë§ê°ëììµëë¤.', 'muted'));
    else {
      // Daily limit used up: say why the button is off, not just grey it out.
      if (data.remaining < 1) { const full = notice(`ì¤ë ì ì¶ ${data.dailyLimit}íë¥¼ ëª¨ë ì¬ì©íìµëë¤. 00:00(KST)ì ì´ê¸°íë©ëë¤.`, 'warn'); full.classList.add('mb-limit-notice'); full.setAttribute('role', 'status'); box.append(full); }
      const form = el('form', 'mb-upload'); form.id = 'mb-upload-form';
      const file = el('input', 'mb-file'); file.type = 'file'; file.accept = '.zip,application/zip'; file.required = true;
      const memo = input('text', { required: false, max: 100, placeholder: 'ë©ëª¨ (ì í, ì: ë² ì´ì¤ë¼ì¸ + ì¦ê°)' });
      const bar = el('progress', 'mb-progress'); bar.max = 100; bar.value = 0; bar.hidden = true; bar.setAttribute('aria-label', 'ìë¡ë ì§íë¥ ');
      const err = errorLine(); const submit = button('ì ì¶íê¸°', 'bd-btn is-primary mb-submit-btn', null, 'submit');
      const cancel = button('ìë¡ë ì·¨ì', 'bd-btn is-ghost mb-cancel-btn'); cancel.hidden = true;
      const status = el('p', 'mb-hint mb-upload-status'); status.setAttribute('role', 'status');
      const resumeHint = el('p', 'mb-hint mb-upload-resume', RESUME_HINT); resumeHint.hidden = true;
      submit.disabled = data.remaining < 1;
      const period = el('p', 'mb-hint', `ì ì¶ ê¸°ê° ${kst(data.submitOpen)} ~ ${kst(data.submitClose)}${data.remaining < 1 ? '' : ' Â· íë£¨ íìë 00:00(KST)ì ì´ê¸°í'}`);   // ë¤ ì´ ë ì ì ê²½ê³ ê° ê°ì ë§ì íë¤
      const zipField = fileField('submission.zip', file, `main.pyì assets.jsonì´ ZIP ë§¨ ìì ìì´ì¼ í©ëë¤ Â· ${sizeText(me.limits.zipMax)}ê¹ì§`, 'ZIP');
      const zone = zipField.zone;
      if (data.remaining < 1) { file.disabled = true; zone.classList.add('is-disabled'); }   // ë¤ ì´ ë ì íì¼ì ê³¨ë¼ë ë¼ ì ìì¼ë ì¹¸ë ì ê·¼ë¤
      const buttons = el('div', 'mb-upload-actions'); buttons.append(submit, cancel);
      form.append(zipField, formatCheck(me), field('ë©ëª¨', memo), period, bar, status, resumeHint, err, buttons);
      form.noValidate = true;   // ë¸ë¼ì°ì  ê¸°ë³¸ ë§íì  ëì  ì¤ë¥ ì¤ë¡ ìë¦°ë¤
      let job = null;
      const leaveGuard = event => { event.preventDefault(); event.returnValue = ''; };
      // ìë¡ë ì¤: ì§íë¥ ê³¼ ãìë¡ë ì·¨ìãë§, ëì´ë¤ ëê¸° ìë´ë ì¨ê¸°ê³  ì¹¸Â·ë©ëª¨ë ì ê·¼ë¤.
      const busy = on => {
        zone.busy(on); memo.disabled = on; submit.hidden = on; cancel.hidden = !on; cancel.disabled = false; bar.hidden = !on; resumeHint.hidden = true; resumeHint.textContent = RESUME_HINT;
        if (on) { bar.value = 0; window.addEventListener('beforeunload', leaveGuard); } else window.removeEventListener('beforeunload', leaveGuard);
      };
      cancel.addEventListener('click', () => {
        if (!job || job.cancelled) return;
        job.cancelled = true; job.xhrs.forEach(x => x.abort()); job.single?.abort();
      });
      const done = async body => {
        busy(false);
        const sub = body.submission || {};
        await rerender();
        const card = document.querySelector(`.mb-rec[data-id="${sub.id}"]`);
        const after = card || document.querySelector('.mb-submit-title');
        const expect = expectView(sub.scoreReleaseAt || sub.etaAt ? sub : { scoreReleaseAt: releaseAt(Date.now()) });
        const rows = [['ì ì ìê°', sub.at ? kst(sub.at) : '-'],
          ['ê²°ê³¼ ë°ì', sub.preview ? 'ì¤íì´ ëëë©´ ë°ë¡ (ë¯¸ë¦¬ë³´ê¸° ì ì¶)' : expect.when],
          ['ì¤ë ë¨ì íì', `${body.remaining ?? '-'}/${data.dailyLimit}`]];
        const lead = sub.preview ? 'ë¯¸ë¦¬ë³´ê¸° ì ì¶ì ì¤íì´ ëëë©´ ê¸°ë¡ ì¹´ëì ê²°ê³¼ê° ë°ë¡ ë³´ìëë¤.'
          : expect.batch ? `ì ì ëë ì¤í ì¤í¨ ì½ëë ${expect.when.replace(' ì¼ê´ ë°ì', '')}ì íêº¼ë²ì ê¸°ë¡ ì¹´ëì ë°ìë©ëë¤.`
          : 'ì ì ëë ì¤í ì¤í¨ ì½ëë ì±ì ì´ ëëë ëë¡ ê¸°ë¡ ì¹´ëì ë¦¬ëë³´ëì ë°ìë©ëë¤. ì ì¶ì´ ëª°ë¦¬ê±°ë ì±ì ì´ ê¸¸ì´ì§ë©´ ìì ìê°ë³´ë¤ ë¦ì´ì§ ì ììµëë¤.';
        const ok = button('íì¸', 'bd-btn is-primary');
        const dialog = openModal({ title: 'ì ì¶ì´ ì ìëììµëë¤', className: 'is-done', nodes: [el('p', 'mb-modal-lead', lead), factList(rows)], actions: [ok], onClose: () => finish() });
        function finish() { dialog.close({ restore: false }); if (after) { after.tabIndex = -1; after.focus({ preventScroll: false }); } }
        ok.addEventListener('click', finish);
      };
      const failed = (message, info = {}) => {
        busy(false); status.textContent = '';
        if (info.cancelled) { status.textContent = 'ìë¡ëë¥¼ ì·¨ìíìµëë¤. ì ì¶ íìë ì¤ì§ ìììµëë¤.'; submit.focus(); return; }
        if (info.code === 'E01') { zone.reject(message); zone.scrollIntoView({ block: 'nearest' }); return; }   // ê±°ì : ì íì ë¹ì°ê³  ì¹¸ ìì ë¬¸êµ¬
        err.textContent = message;
      };
      const start = chosen => {
        busy(true);
        job = { cancelled: false, xhrs: new Set(), single: null, onPhase: () => { cancel.disabled = true; resumeHint.hidden = true; },
          onResume: () => { resumeHint.textContent = 'ìì ì¬ë¦° ë¶ë¶ ë¤ìë¶í° ì´ì´ì ì¬ë ¤ì'; } };
        status.textContent = `0MB / ${sizeText(chosen.size)} ì¬ë¦¬ë ì¤ Â· ì°½ì ë«ì§ ë§ì¸ì`;
        if (chosen.size > SINGLE_UPLOAD_MAX) { resumeHint.hidden = false; uploadInParts(chosen, memo.value, bar, status, job).then(done, error => failed(error.message, { cancelled: error.cancelled, ...(error.data || {}) })); return; }
        const xhr = new XMLHttpRequest(); job.single = xhr;
        xhr.open('POST', `${api}/submissions?memo=${encodeURIComponent(memo.value)}&name=${encodeURIComponent(chosen.name)}`);
        xhr.setRequestHeader('Content-Type', 'application/zip');
        xhr.setRequestHeader('X-CSRF', csrf());
        xhr.upload.onprogress = e => {
          if (!e.lengthComputable) return;
          bar.value = Math.min(99, Math.round(e.loaded / e.total * 100));
          status.textContent = e.loaded >= e.total ? 'ZIP êµ¬ì¡°ë¥¼ íì¸íë ì¤ìëë¤â¦' : `${sizeText(e.loaded)} / ${sizeText(e.total)} ì¬ë¦¬ë ì¤ Â· ì°½ì ë«ì§ ë§ì¸ì`;
          if (e.loaded >= e.total) cancel.disabled = true;
        };
        xhr.onload = () => {
          let body = {}; try { body = JSON.parse(xhr.responseText); } catch {}
          if (xhr.status === 201) { done(body); return; }
          failed(body.error || 'ì ì¶íì§ ëª»íìµëë¤. ë¤ì ìëí´ ì£¼ì¸ì.', body);
        };
        xhr.onerror = () => failed('ìë¡ëê° ì¤ê°ì ëê²¼ìµëë¤. ë¤ì ìëí´ ì£¼ì¸ì.');
        xhr.onabort = () => failed('', { cancelled: true });
        xhr.send(chosen);
      };
      form.addEventListener('submit', event => {
        event.preventDefault(); err.textContent = ''; status.textContent = '';
        const chosen = file.files[0]; if (!chosen) { err.textContent = 'submission.zip íì¼ì ì íí´ ì£¼ì¸ì.'; return; }
        if (!/\.zip$/i.test(chosen.name)) { err.textContent = 'ZIP íì¼ì ì íí´ ì£¼ì¸ì.'; return; }
        if (chosen.size > me.limits.zipMax) { err.textContent = `íì¼ì´ ëë¬´ í½ëë¤. íì¬ ${sizeText(me.limits.zipMax)}ê¹ì§ ì ì¶í  ì ììµëë¤.`; return; }
        // íì¸ ëª¨ë¬: íì¼Â·ë¨ì íìÂ·ê²°ê³¼ ê³µê° ìê°ì ë³´ì¬ ì£¼ê³  ãì ì¶ãì ëë¬ì¼ ì¬ë¦°ë¤.
        const facts = confirmFacts({ name: chosen.name, size: chosen.size, remaining: data.remaining, dailyLimit: data.dailyLimit, preview: Boolean(data.preview) });
        const no = button('ì·¨ì', 'bd-btn is-ghost'); const yes = button('ì ì¶', 'bd-btn is-primary');
        const nodes = [factList(facts.rows)];
        if (memo.value.trim()) { const row = el('div'); row.append(el('dt', '', 'ë©ëª¨'), el('dd', '', memo.value.trim())); nodes[0].append(row); }
        nodes.push(el('p', 'mb-modal-lead', facts.result), el('p', 'mb-hint', 'ZIP êµ¬ì¡°ê° ë§ì§ ìì¼ë©´ ì¬ë¦° ì§í ë°ë¡ ê±°ì ë©ëë¤.'));
        const dialog = openModal({ title: 'ì´ íì¼ì ì ì¶í ê¹ì?', nodes, actions: [no, yes], focus: yes, onClose: () => dialog.close() });
        no.addEventListener('click', () => dialog.close());
        yes.addEventListener('click', () => { dialog.close({ restore: false }); cancel.hidden = false; start(chosen); cancel.focus(); });
      });
      // With a history, the form waits behind ãì ì ì¶ã so the records are on the first screen.
      if (data.subs.length) {
        form.hidden = true;
        const toggle = button('ì ì ì¶', 'bd-btn is-primary mb-new-btn', () => {
          form.hidden = !form.hidden; toggle.setAttribute('aria-expanded', String(!form.hidden)); toggle.textContent = form.hidden ? 'ì ì ì¶' : 'ì ê¸°'; toggle.classList.toggle('is-primary', form.hidden); toggle.classList.toggle('is-ghost', !form.hidden);
          if (!form.hidden) form.querySelector('.mb-drop')?.scrollIntoView({ block: 'nearest' });
        });
        toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-controls', form.id);
        head.append(toggle);
      }
      box.append(form);
    }
    if (!data.subs.length) { box.append(el('p', 'mb-empty', 'ìì§ ì ì¶í ê¸°ë¡ì´ ììµëë¤.')); return box; }
    if (view.showMode) box.append(finalModeBox(data, view));
    if (view.mode === 'pick') box.classList.add('is-picking');   // ãìµì¢ì¼ë¡ ì§ì ã ë²í¼ì ì§ì  ì íì¼ ëë§ ë³´ì¸ë¤
    const list = el('ol', 'mb-recs'); list.setAttribute('aria-label', 'ì ì¶ ê¸°ë¡');
    const designate = async s => {
      const best = view.best;
      const line = `${kst(s.at)} ì ì¶(Public ${s.publicScore.toFixed(2)})ì ìµì¢ ì ì¶ë¡ ì§ì í©ëë¤.`;
      const bestLine = best && best.id !== s.id ? ` íì¬ ìµê³  ì ìë ${best.publicScore.toFixed(2)}ìëë¤.` : ' ì´ ì ì¶ì´ íì¬ ìµê³  ì ììëë¤.';
      if (!confirm(`${line}${bestLine}\në§ê°(${kst(data.submitClose)}) ì ê¹ì§ ë¤ì ë°ê¿ ì ììµëë¤.`)) return;
      try { await call(`/submissions/${s.id}/final`, { body: { csrf: csrf() } }); rerender(); } catch (x) { alert(x.message); }
    };
    const items = data.subs.map(s => {
      const li = recordItem(s, data, view, designate);
      if (view.hidden.has(s.id)) li.hidden = true;
      list.append(li); return li;
    });
    box.append(list);
    if (view.hidden.size) {
      const more = button(`ì´ì  ì ì¶ ${view.hidden.size}ê±´ ë ë³´ê¸°`, 'mb-rec-more', () => { items.forEach(li => { li.hidden = false; }); more.remove(); });
      box.append(more);
    }
    const foot = el('p', 'mb-hint mb-rec-foot');
    const previewNote = data.preview || data.subs.some(s => s.preview) ? '(ë¯¸ë¦¬ë³´ê¸° ì ì¶ì ë°ë¡)' : '';   // ë¯¸ë¦¬ë³´ê¸° íì© íìÂ·ê¸°ë¡ìë§
    foot.append(`ê²°ê³¼(ì ì ëë ì¤í ì¤í¨ ì½ë)ë ì±ì ì´ ëëë ëë¡ ë°ìë©ëë¤(11/26 13:00 ì  ì ì¶ì 11/26 13:00ì íêº¼ë²ì)${previewNote} Â· `, anchor('ê²°ê³¼ ì½ë ì¤ëª', 'submission', 'mb-link-inline'));
    box.append(foot);
    watchPending(box, list, data, designate);
    return box;
  }
  // ê²°ê³¼ ì  ì ì¶ì´ ìì¼ë©´ POLL_MS ë§ë¤ ê¸°ë¡ë§ ë¤ì ë°ì ë°ë ê¸°ë¡ ì¹´ëë§ ê°ì ë¼ì´ë¤. í­ì´ ì ë³´ì´ë©´ ì¬ê³ , ë¤ì ë³´ì´ë©´ ë°ë¡ íì¸íë¤.
  // ìë¡ë ì¹¸Â·ë©ëª¨ ìë ¥ì ë¤ì ê·¸ë¦¬ì§ ìëë¤. ì¹´ëê° íë©´ìì ë¹ ì§ë©´(ë¤ì ê·¸ë¦¬ê¸°Â·ì´ë) ë©ì¶ë¤.
  function watchPending(box, list, data, designate) {
    if (!data.subs.some(waitingResult)) return;
    let current = data, last = Date.now(), busy = false;
    const keys = new Map(data.subs.map(s => [s.id, recordKey(s, last)]));
    const stop = () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
    async function tick() {
      if (!box.isConnected) return stop();
      if (document.visibilityState === 'hidden' || busy || Date.now() - last < POLL_MS) return;
      if (!current.subs.some(waitingResult)) return stop();
      busy = true; last = Date.now();
      try {
        const fresh = await call('/submissions');
        if (!box.isConnected) return stop();
        const view = recordView(fresh), now = Date.now();
        for (const s of fresh.subs) {
          const key = recordKey(s, now);
          if (!keys.has(s.id) || keys.get(s.id) === key) continue;
          const old = list.querySelector(`.mb-rec[data-id="${s.id}"]`);
          if (!old) continue;
          const li = recordItem(s, fresh, view, designate);
          li.hidden = old.hidden;
          old.replaceWith(li); keys.set(s.id, key);
        }
        current = fresh;
      } catch { /* ë¤ì ì°¨ë¡ì ë¤ì ë°ëë¤ */ } finally { busy = false; }
    }
    const timer = setInterval(tick, 5000);
    document.addEventListener('visibilitychange', tick);
  }
  // ìµì¢ ì ì¶ ë°©ì ë ê°ì§ ì¤ ê³ ë¥´ê¸°. ìë ì íì¼ë¡ ë°ê¾¸ë©´ ë°ë¡ ì ì¥, ì§ì  ì íì ìë ê¸°ë¡ìì ãìµì¢ì¼ë¡ ì§ì ãì ëë¬ì¼ ì ì¥ëë¤.
  function finalModeBox(data, view) {
    const box = el('fieldset', 'mb-final-mode');
    box.append(el('legend', 'mb-final-mode-title', 'ìµì¢ ì ì¶ ë°©ì'));
    const editable = data.leader && data.open;
    const name = 'mb-final-mode';
    const option = (value, label, sub) => {
      const row = el('label', 'mb-final-option');
      const radio = el('input'); radio.type = 'radio'; radio.name = name; radio.value = value; radio.checked = view.mode === value; radio.disabled = !editable;
      const text = el('span', 'mb-final-text'); text.append(el('strong', '', label), el('span', 'mb-final-sub', sub));
      row.append(radio, text); box.append(row);
      return radio;
    };
    const auto = option('auto', 'Public ì ìê° ê°ì¥ ëì ì ì¶ ìë ì í', 'ë§ê° ì§ì  ì ì¶ë ì ìê° ëì¤ë©´ íë³´ì ë¤ì´ê°ëë¤. ëì ì´ë©´ ë¨¼ì  ë¸ ì ì¶ìëë¤.');
    const pick = option('pick', 'ì§ì  ì í', 'ì ìê° ê³µê°ë ì ì¶ ì¤ ìë ê¸°ë¡ì ãìµì¢ì¼ë¡ ì§ì ãì¼ë¡ ê³ ë¦ëë¤. ë§ê° ë¤ì ì ìê° ëì¨ ì ì¶ì ì§ì  ì§ì í  ì ììµëë¤.');
    const err = errorLine();
    if (editable) {
      // ì ì¥ ì  ì§ì  ì í: ì§ê¸ ê³ ë¥¼ ì ìëì§ì ì§ì í´ì¼ ì ì¥ëë¤ë ê²ì í ì¤ë¡ ìë¦°ë¤.
      const note = el('p', 'mb-hint mb-final-note'); note.hidden = true;
      auto.addEventListener('change', async () => {
        if (view.mode === 'auto') { note.hidden = true; box.closest('.mb-submit-card')?.classList.remove('is-picking'); return; }   // ì ì¥ ì  ì§ì  ì íì ê±°ëë©´ ì§ì  ë²í¼ë ì¨ê¸´ë¤
        try { await call('/submissions/final/auto', { body: { csrf: csrf() } }); rerender(); }
        catch (x) { err.textContent = x.message; pick.checked = true; }
      });
      pick.addEventListener('change', () => {
        box.closest('.mb-submit-card')?.classList.add('is-picking');
        if (view.mode !== 'auto') return;
        note.textContent = view.canPick
          ? 'ìë ê¸°ë¡ìì ãìµì¢ì¼ë¡ ì§ì ãì ëë¬ì¼ ì ì¥ë©ëë¤. ê·¸ ì ì ìë¡ ê³ ì¹ë©´ ìë ì íì¼ë¡ ëìê°ëë¤.'
          : 'ìì§ ì ìê° ê³µê°ë ì ì¶ì´ ìì´ ì§ê¸ì ê³ ë¥¼ ì ììµëë¤. ì ìê° ê³µê°ëë©´ ë¤ì ê³ ë¥´ì¸ì.';
        note.hidden = false;
      });
      box.append(note);
    } else if (data.open) box.append(el('p', 'mb-hint mb-rec-leader', 'ìµì¢ ì ì¶ ë°©ìì íì¥ë§ ë°ê¿ ì ììµëë¤.'));
    box.append(err);
    return box;
  }
  // One submission = one card: time Â· status Â· Public total / file Â· size Â· by Â· memo / failure reason.
  function recordItem(s, data, view, designate) {
    const isFinal = s.id === data.finalId;
    const li = el('li', `mb-rec${isFinal ? ' is-final' : ''}${s.status === 'failed' ? ' is-failed' : ''}${s.status === 'submitted' ? ' is-waiting' : ''}`); li.dataset.id = s.id;
    const main = el('div', 'mb-rec-main');
    const time = el('time', 'mb-rec-time', kst(s.at)); time.dateTime = s.at;
    const expect = s.status === 'submitted' ? expectView(s) : null;   // ê²°ê³¼ ì : ì§í ìíì ë°ì ìë´
    const chipText = s.status === 'failed' ? `${s.code} ${CODES[s.code] || 'ì¤í¨'}` : expect?.stage || STATUS[s.status];
    main.append(time, el('span', `mb-rec-chip is-${expect?.stage ? s.stage : s.status}`, chipText));
    if (s.preview) main.append(el('span', 'mb-rec-chip is-preview', 'ë¯¸ë¦¬ë³´ê¸° ì ì¶ Â· 10:00 ê³µê° ì  ìí'));
    if (isFinal) {
      main.append(el('span', 'mb-rec-final', 'â ìµì¢ ì ì¶'));   // ê³µê° ìê°ì ì ì ìë¦¬ì í ë²ë§
      main.append(el('span', 'mb-rec-sub', data.autoFinal ? 'ìë ì í(ìµê³  ì ì)' : 'ì§ì  ì í'));
    }
    const score = el('div', 'mb-rec-score');
    if (typeof s.publicScore === 'number') {
      const value = el('span', 'mb-rec-value'); value.append(el('span', 'mb-rec-board', 'Public'), el('strong', '', s.publicScore.toFixed(2)));
      score.append(value);
      if (s.judgePending) score.append(el('span', 'mb-rec-sub', 'LLM íê° ë°ì ì '));
    } else if (s.judgePending) score.append(el('span', 'mb-rec-wait', 'LLM íê° ë°ì ì  Â· ë°ìëë©´ ì ìê° ë³´ìëë¤'));
    else if (expect) score.append(el('span', `mb-rec-wait${expect.late ? ' is-late' : ''}`, expect.text));
    if (!isFinal && s.status === 'scored' && typeof s.publicScore === 'number' && !s.preview && data.leader && data.open) score.append(button('ìµì¢ì¼ë¡ ì§ì ', 'mb-rec-pick', () => designate(s)));
    const meta = el('div', 'mb-rec-meta');
    const name = el('span', 'mb-rec-file', s.fileName); name.title = s.fileName;
    meta.append(name);
    if (typeof s.size === 'number') meta.append(el('span', 'mb-rec-size', sizeText(s.size)));
    meta.append(el('span', 'mb-rec-by', s.byName));
    if (s.memo) {
      const memo = button(s.memo, 'mb-rec-memo', () => { const open = memo.classList.toggle('is-open'); memo.setAttribute('aria-expanded', String(open)); });
      memo.title = s.memo; memo.setAttribute('aria-expanded', 'false'); memo.setAttribute('aria-label', `ë©ëª¨: ${s.memo}`);
      meta.append(memo);
    }
    li.append(main, score, meta);
    if (s.status === 'failed') {
      const note = el('p', 'mb-rec-note');
      if (s.message || !CODES[s.code]) note.append(el('span', 'mb-rec-reason', s.message || 'ì¤ííì§ ëª»íìµëë¤.'));   // ì½ë ì´ë¦ì ì ì¹©ì ì´ë¯¸ ìë¤
      note.append(anchor('í´ê²° ë°©ë²', 'submission', 'mb-rec-help'));
      li.append(note);
    }
    return li;
  }

  function passwordCard() {
    const box = el('details', 'bd-card mb-card mb-password');
    box.append(el('summary', 'mb-card-title', 'ë¹ë°ë²í¸ ë³ê²½'));
    const form = el('form', 'mb-form');
    const current = input('password', { autocomplete: 'current-password', max: 64, empty: 'íì¬ ë¹ë°ë²í¸ë¥¼ ìë ¥í´ ì£¼ì¸ì.' });
    const pw = input('password', { autocomplete: 'new-password', min: 8, max: 64, empty: 'ì ë¹ë°ë²í¸ë¥¼ ìë ¥í´ ì£¼ì¸ì.', short: 'ë¹ë°ë²í¸ë 8ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
    const pw2 = input('password', { autocomplete: 'new-password', min: 8, max: 64, empty: 'ì ë¹ë°ë²í¸ íì¸ì ìë ¥í´ ì£¼ì¸ì.', short: 'ë¹ë°ë²í¸ë 8ì ì´ì ìë ¥í´ ì£¼ì¸ì.' });
    const err = errorLine(); const submit = button('ë¹ë°ë²í¸ ë³ê²½', 'bd-btn is-primary', null, 'submit');
    form.append(field('íì¬ ë¹ë°ë²í¸', current), field('ì ë¹ë°ë²í¸', pw, '8ì ì´ì'), field('ì ë¹ë°ë²í¸ íì¸', pw2), err, submit);
    submitting(form, submit, err, async () => {
      if (pw.value !== pw2.value) throw new Error('ì ë¹ë°ë²í¸ê° ìë¡ ë¤ë¦ëë¤.');
      const result = await call('/password', { body: { csrf: csrf(), current: current.value, password: pw.value } });
      state.me.csrf = result.csrf;
      form.replaceWith(notice('ë¹ë°ë²í¸ë¥¼ ë³ê²½íìµëë¤.', 'ok'));
    });
    box.append(form);
    return box;
  }
  // hashchange and popstate both fire for one navigation; render each host+hash once.
  let shown = { host: null, hash: null };
  async function route(host, hash, force = false) {
    if (!force && shown.host === host && shown.hash === hash && host.isConnected) return;
    shown = { host, hash };
    const [name, token = ''] = hash.split('/');
    await ready();
    if ((name === 'verify' || name === 'reset') && !state.me.emailVerify) return go('my');
    if (name === 'verify') return token ? renderVerify(host, token) : page(host, 'ë©ì¼ ì¸ì¦', el('div', 'bd-card mb-done')).lastChild.append(el('h2', '', 'ë©ì¼ ì¸ì¦ì´ ìë£ëììµëë¤'), anchor('ë´ ì°¸ê°', 'my', 'bd-btn is-primary'));
    if (name === 'reset') return token ? renderReset(host, token) : page(host, 'ë¹ë°ë²í¸ ì¬ì¤ì ', el('div', 'bd-card mb-done')).lastChild.append(el('h2', '', 'ë¹ë°ë²í¸ ì¬ì¤ì '), el('p', '', 'ì¬ì¤ì  ë©ì¼ì ë§í¬ë¡ ë¤ì´ì ì£¼ì¸ì.'));
    if (name === 'account') return renderAccount(host);
    applicationCard.editing = false;
    return renderMy(host, name === 'my' && token === 'data' ? 'data' : 'main');
  }
  return { state, ready, refresh, topbar, route, cta, openAuth, lockCard };
}
export { MEMBER_ROUTES, AUTH_VIEWS };

