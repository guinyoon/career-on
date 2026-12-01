function node(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

const DAY = 86400000;
function calendarDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError('ì¼ì  ë ì§ íìì´ ì¬ë°ë¥´ì§ ììµëë¤.');
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) throw new RangeError('ì¼ì  ë ì§ê° ì¬ë°ë¥´ì§ ììµëë¤.');
  return timestamp / DAY;
}

export function scheduleLayout(schedule) {
  const first = calendarDay(schedule.start);
  const last = calendarDay(schedule.end);
  if (last < first) throw new RangeError('ì¼ì  íì ê¸°ê°ì´ ì¬ë°ë¥´ì§ ììµëë¤.');
  const days = last - first + 1;
  if (!Array.isArray(schedule.phases) || !schedule.phases.length) throw new RangeError('íìí  ì¼ì  ë¨ê³ê° ììµëë¤.');
  const phases = schedule.phases.map(phase => {
    const start = calendarDay(phase.start);
    const end = calendarDay(phase.end);
    if (start < first || end > last || end < start) throw new RangeError('ë¨ê³ê° ì¼ì  íì ê¸°ê°ì ë²ì´ë©ëë¤.');
    return {...phase, offset: (start - first) / days * 100, width: (end - start + 1) / days * 100, days: end - start + 1};
  });
  const ticks = [];
  for (let day = first; day <= last; day += 7) {
    const date = new Date(day * DAY);
    ticks.push({label: `${date.getUTCMonth() + 1}/${date.getUTCDate()}`, offset: (day - first) / days * 100});
  }
  return {days, phases, ticks};
}

function appendSchedule(container, schedule) {
  const layout = scheduleLayout(schedule);
  const chart = node('div', 'schedule-chart');
  chart.style.setProperty('--schedule-week', `${700 / layout.days}%`);
  const axis = node('div', 'schedule-axis');
  const ticks = node('div', 'schedule-ticks');
  for (const tick of layout.ticks) {
    const label = node('span', '', tick.label);
    label.style.left = `${tick.offset}%`;
    ticks.append(label);
  }
  axis.append(node('span', 'schedule-axis-label', 'ë¨ê³'), ticks, node('span', 'schedule-axis-period', 'ê¸°ê°'));
  chart.append(axis);
  const rows = node('div', 'schedule-rows');
  rows.setAttribute('aria-label', 'ë¨ê³ë³ ê¸°ê°. ì ííë©´ ìì¸ í  ì¼ì íì¸í©ëë¤.');
  const dialog = node('dialog', 'schedule-detail');
  const headingId = `schedule-detail-${schedule.phases[0].id}-${document.querySelectorAll('.schedule-detail').length}`;
  dialog.id = `${headingId}-panel`;
  dialog.setAttribute('aria-labelledby', headingId);
  let opener = null;
  let closeTimer;
  let previousOverflow = '';
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function close() {
    if (!dialog.open) return;
    dialog.classList.remove('is-visible');
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      dialog.close();
      document.documentElement.style.overflow = previousOverflow;
      opener?.setAttribute('aria-expanded', 'false');
      if (opener?.isConnected) opener.focus({preventScroll: true});
    }, reducedMotion() ? 0 : 240);
  }
  function open(phase, button) {
    clearTimeout(closeTimer);
    opener?.setAttribute('aria-expanded', 'false');
    opener = button;
    button.setAttribute('aria-expanded', 'true');
    const header = node('header', 'schedule-detail-heading');
    const titleGroup = node('div');
    titleGroup.append(node('p', 'schedule-detail-period', phase.period));
    const title = node('h2', '', phase.title);
    title.id = headingId;
    titleGroup.append(title);
    const closeButton = node('button', 'schedule-close', 'ë«ê¸° Ã');
    closeButton.type = 'button';
    closeButton.addEventListener('click', close);
    header.append(titleGroup, closeButton);
    const body = node('div', 'schedule-detail-body');
    body.append(node('h3', '', 'ì´ ë¨ê³ìì í  ì¼'));
    const list = node('ul', 'schedule-task-list');
    for (const task of phase.tasks) list.append(node('li', '', task));
    body.append(list);
    if (phase.note) body.append(node('p', 'schedule-warning', phase.note));
    dialog.replaceChildren(header, body);
    if (!dialog.open) {
      previousOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      dialog.showModal();
    }
    dialog.getBoundingClientRect();
    requestAnimationFrame(() => { if (dialog.open) dialog.classList.add('is-visible'); });
    closeButton.focus({preventScroll: true});
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
  });
  for (const phase of layout.phases) {
    const button = node('button', 'schedule-row');
    button.type = 'button';
    button.dataset.phase = phase.id;
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', dialog.id);
    button.setAttribute('aria-label', `${phase.title}, ${phase.period}, ìì¸ í  ì¼ ë³´ê¸°`);
    const track = node('span', 'schedule-track');
    track.setAttribute('aria-hidden', 'true');
    const bar = node('span', 'schedule-bar');
    bar.style.left = `${phase.offset}%`;
    bar.style.width = `${phase.width}%`;
    if (phase.id === 'main') bar.append(node('span', 'schedule-bar-label', 'ë³¸ì  3ì£¼'));
    track.append(bar);
    button.append(node('span', 'schedule-phase', phase.title), track, node('span', 'schedule-period', phase.period));
    button.addEventListener('click', () => open(phase, button));
    rows.append(button);
  }
  chart.append(rows, node('p', 'schedule-hint', 'ë¨ê³ ëë ê¸°ê° ë§ëë¥¼ ì ííë©´ ìì¸ í  ì¼ì´ ì´ë¦½ëë¤.'));
  if (schedule.warning) chart.append(node('p', 'schedule-warning', schedule.warning));
  chart.append(dialog);
  container.append(chart);
}

// Inline text: **bold** and [label](https://â¦) only; everything else stays plain text (no HTML injection).
function inline(text) {
  const frag = document.createDocumentFragment();
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https:\/\/[^)\s]+|#[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)?)\)/g;   // #sectionÂ·#my/data links stay in this tab
  let last = 0, m;
  while ((m = re.exec(text))) {
    frag.append(text.slice(last, m.index));
    if (m[1] !== undefined) frag.append(node('strong', '', m[1]));
    else { const a = node('a', '', m[2]); a.href = m[3]; if (!m[3].startsWith('#')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } frag.append(a); }
    last = re.lastIndex;
  }
  frag.append(text.slice(last));
  return frag;
}
// Document blocks: {p}, {ol:[item]}, {ul:[item]}, {code}, {img} where item = string | {text, ul?:[item], ol?:[item]}.
function docList(tag, items) {
  const list = node(tag, `briefing-doc-${tag}`);
  for (const item of items) {
    const li = node('li');
    const text = typeof item === 'string' ? item : item.text;
    li.append(inline(text));
    if (item.ul) li.append(docList('ul', item.ul));
    if (item.ol) li.append(docList('ol', item.ol));
    list.append(li);
  }
  return list;
}
function appendDoc(container, blocks) {
  const doc = node('div', 'briefing-doc');
  for (const block of blocks) {
    if (block.p) { const p = node('p'); p.append(inline(block.p)); doc.append(p); }
    if (block.ol) doc.append(docList('ol', block.ol));
    if (block.ul) doc.append(docList('ul', block.ul));
    // {code}: ì¬ë¬ ì¤ ìì(JSON ë±). ì¤ë°ê¿ê³¼ ë¤ì¬ì°ê¸°ë¥¼ ê·¸ëë¡ ëê³ , ì¢ì íë©´ììë ê¸´ ì¤ë§ ì ëë¤.
    if (typeof block.code === 'string') { const pre = node('pre', 'briefing-code'); pre.append(node('code', '', block.code)); doc.append(pre); }
    // {img, alt, caption?, width?, height?}: ìë´ì© ì¬ì§. public í´ëì kwater-*.jpg|png|webp íì¼ ì´ë¦ë§ ë°ê³ , briefing.js ê¸°ì¤ì¼ë¡ ê²½ë¡ë¥¼ íì´ /kwater ìëììë ë§ê² íë¤.
    if (typeof block.img === 'string' && /^kwater-[a-z0-9-]+\.(?:jpe?g|png|webp)$/.test(block.img)) {
      const figure = node('figure', 'briefing-figure');
      const img = node('img');
      img.src = new URL(block.img, import.meta.url).pathname;
      img.alt = typeof block.alt === 'string' ? block.alt : '';
      img.loading = 'lazy'; img.decoding = 'async';
      if (Number.isInteger(block.width) && Number.isInteger(block.height)) { img.width = block.width; img.height = block.height; }
      figure.append(img);
      if (block.caption) { const caption = node('figcaption'); caption.append(inline(block.caption)); figure.append(caption); }
      doc.append(figure);
    }
  }
  container.append(doc);
}
// File list: download stays locked until participant sign-up exists.
function appendFiles(container, files) {
  const box = node('div', 'briefing-files');
  if (files.notice) { const n = node('p', 'briefing-files-notice'); n.append(node('span', 'briefing-files-info', 'i'), files.notice); box.append(n); }
  for (const file of files.items || []) {
    const row = node('div', 'briefing-file');
    const meta = node('div', 'briefing-file-meta');
    meta.append(node('strong', '', file.name), node('span', '', [file.desc, file.size].filter(Boolean).join(' Â· ')));
    let button;
    if (file.download) {
      // ì°¸ê° ì ì²­í íìë§ ë°ì ì ìì(ìë² íì¸). ë¡ê·¸ì¸Â·ì ì²­ ìë´ë app.jsì a[data-member-file] í´ë¦­ ì²ë¦¬.
      button = node('a', 'briefing-file-btn is-ready', 'ë¤ì´ë¡ë'); button.href = '/kwater/api/member/files/' + encodeURIComponent(file.download); button.dataset.memberFile = file.download;
    } else { button = node('button', 'briefing-file-btn', 'ë¤ì´ë¡ë'); button.type = 'button'; button.disabled = true; button.title = files.notice || ''; }
    row.append(node('span', 'briefing-file-icon'), meta, button);
    box.append(row);
  }
  container.append(box);
}

// Shared presentation only. Internal data is supplied by the authenticated portal API.
export function appendBriefing(container, content, headingLevel = 3) {
  if (content.doc) appendDoc(container, content.doc);
  if (content.files) appendFiles(container, content.files);
  // Review-status caveats (e.g. 'â¦ìµì¢ í©ì ì ìëë¤.') are not shown on the published page.
  if (content.note && !/(í©ì ì |í©ì í íì |ì¼ì ì Â·|ê¸°ë¤ë¦¬ë ë°©ìì´ ìëëë¤)/.test(content.note)) container.append(node('p', 'briefing-note', content.note));
  if (content.schedule) appendSchedule(container, content.schedule);
  else if (content.table?.columns.length === 2) {
    // Two-column "í­ëª© / ë´ì©" tables read better as a compact bullet list.
    const list = node('ul', 'briefing-kv');
    list.setAttribute('aria-label', content.title);
    for (const [key, value] of content.table.rows) {
      const item = node('li');
      // ãâ¡ / ë¬¸ì¥ã ì²´í¬ë¦¬ì¤í¸ ì¤ì ì Â·ì½ë¡  ìì´ â¡ ì ë¬¸ì¥ë§ ë³´ì¸ë¤.
      if (key === 'â¡') item.classList.add('is-check');
      item.append(node('strong', 'briefing-kv-key', key), node('span', 'briefing-kv-value', value));
      list.append(item);
    }
    container.append(list);
  } else if (content.table) {
    const region = node('div', 'briefing-table-region');
    region.tabIndex = 0;
    region.setAttribute('role', 'region');
    region.setAttribute('aria-label', `${content.title} ë¹êµí`);
    const table = node('table', 'briefing-table');
    table.append(node('caption', 'briefing-caption', content.table.caption || content.title));
    const head = node('thead');
    const headings = node('tr');
    for (const label of content.table.columns) {
      const cell = node('th', '', label);
      cell.scope = 'col';
      headings.append(cell);
    }
    head.append(headings);
    const body = node('tbody');
    for (const values of content.table.rows) {
      const row = node('tr');
      values.forEach((value, index) => {
        const cell = node(index === 0 ? 'th' : 'td', '', value);
        if (index === 0) cell.scope = 'row';
        row.append(cell);
      });
      body.append(row);
    }
    table.append(head, body);
    region.append(table);
    container.append(region);
  }
  if (content.after) appendDoc(container, content.after);   // í ìëì ë¶ë ìì
  if (content.steps?.length) {
    const list = node('ol', 'briefing-steps');
    for (const step of content.steps) {
      const item = node('li');
      item.append(node(`h${Math.min(headingLevel + 1, 6)}`, '', step.title), node('p', '', step.body));
      list.append(item);
    }
    container.append(list);
  }
  if (content.links?.length) {
    const links = node('div', 'briefing-links');
    for (const entry of content.links) {
      if (!/^https:\/\//.test(entry.href)) continue;
      const link = node('a', '', entry.label);
      link.href = entry.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      links.append(link);
    }
    container.append(links);
  }
}

