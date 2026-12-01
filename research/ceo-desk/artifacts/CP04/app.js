import { appendBriefing } from './briefing.js';
import { createMember, MEMBER_ROUTES, AUTH_VIEWS } from './member.js';

const root = document.querySelector('#report-root');
// 과업 필수 요구사항은 서버가 보고서(requirements)에 붙여 보낸다. 공개 시각 전 공개 응답에는 없다.
let mandatoryRequirements = {};
function hasReportContent(item) { return Boolean(item.body?.trim()); }
function reviewLabel(item) {
  if (item.reviewStatus) return item.reviewStatus;
  if (item.basis === 'requirement') return '원문 요구';
  if (item.decision === 'confirmed') return '확정 내용';
  if (item.decision === 'proposal') return '운영 제안 · 협의 필요';
  return '확인 필요';
}
function reportItem(item) {
  const required = mandatoryRequirements[item.id];
  return item.decision === 'confirmed' || !required ? item : {...item, ...required, basis: 'requirement'};
}
const progressLabels = {todo: '준비 전', doing: '진행 중', done: '완료'};
const summaryIds = {
  overview: ['OV-02', 'OV-03'],
  challenge: ['CH-01', 'CH-02', 'CH-03', 'CH-06', 'CH-07'],
  schedule: ['SC-01', 'SC-02', 'SC-03', 'SC-04', 'SC-05', 'SC-06'],
  evaluation: ['EV-00', 'EV-01', 'EV-02', 'EV-03', 'EV-07'],
  participation: ['PA-01', 'PA-02', 'PA-03', 'PA-04', 'PA-05', 'PA-06', 'PA-07', 'PA-08'],
  operations: ['OP-01', 'OP-02', 'OP-03', 'OP-04', 'OP-R1', 'OP-R2', 'OP-R4'],
  resources: ['RE-01', 'RE-02', 'RE-03', 'RE-04', 'RE-05', 'RE-06', 'RE-07'],
  followup: ['FO-01', 'FO-02', 'FO-03', 'FO-04', 'FO-05', 'FO-06', 'FO-07']
};
let report;
let adminSession;
let renderedDetail = null;
let viewportFrame = 0;
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function link(text, href, className = '') {
  const node = el('a', className);
  if (['hero-admin', 'section-more', 'back-link', 'resource-link'].includes(className)) {
    const labels = el('span', 'button-label-viewport');
    const copy = el('span', 'button-label', text); copy.setAttribute('aria-hidden', 'true');
    labels.append(el('span', 'button-label', text), copy); node.append(labels);
  } else node.textContent = text;
  node.href = href; return node;
}
function resourceLink(resource) {
  let url;
  try { url = new URL(resource.url, location.origin); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  const a = link(resource.name, url.href, 'resource-link');
  if (url.origin !== location.origin) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  return a;
}
function itemExtras(item, sectionId) {
  const content = el('div', 'item-extras');
  if (sectionId === 'operations' || sectionId === 'followup') {
    const meta = el('div', 'item-meta');
    meta.append(el('span', `progress ${item.status}`, progressLabels[item.status]), el('span', '', item.owner || '담당 지정 전'));
    if (item.due) meta.append(el('span', '', item.due));
    content.append(meta);
  }
  if (item.resources?.length) {
    const list = el('div', 'resource-links');
    for (const resource of item.resources) { const a = resourceLink(resource); if (a) list.append(a); }
    content.append(list);
  }
  return content;
}
function itemView(item, sectionId, className = '') {
  const article = el('article', `report-item ${className}`);
  article.dataset.itemId = item.id;
  const heading = el('div', 'item-heading');
  heading.append(el('h3', '', item.title), el('span', 'review-status', reviewLabel(item)));
  article.append(heading, el('p', 'item-body', item.body), itemExtras(item, sectionId));
  return article;
}
function scenarioView(item) {
  const lines = item.body.split('\n');
  const pairs = lines.slice(0, 5).map(line => line.match(/^([^:：]+)[:：]\s*(.*)$/));
  if (!pairs.every(Boolean)) return itemView(item, 'challenge', 'scenario');
  const article = el('article', 'report-item scenario'); article.dataset.itemId = item.id;
  const heading = el('div', 'item-heading'); heading.append(el('h3', '', item.title)); article.append(heading);
  const layout = el('div', 'scenario-layout');
  if (pairs[0][2] === '통로에 전선이 놓여 있고 바닥에 물기가 있는 가상 장면') {
    // Before / after: the input photo and the expected model output (boxes drawn as markup over the same photo).
    const compare = el('div', 'scenario-compare');
    const panel = (kind, label, title) => {
      const figure = el('figure', `scenario-media is-${kind}`);
      const head = el('figcaption', 'scenario-panel-head'); head.append(el('span', 'scenario-panel-tag', label), el('strong', '', title));
      const frame = el('div', 'scenario-frame');
      const image = el('img', 'scenario-photo'); image.src = '/kwater/safety-scenario.png'; image.alt = kind === 'before' ? '입력 사진: 통로 바닥을 가로지르는 전선과 옆의 물기가 있는 가상 장면' : ''; image.width = 1536; image.height = 1024; image.loading = 'lazy';
      frame.append(image); figure.append(head, frame); return {figure, frame};
    };
    const before = panel('before', 'INPUT', '현장사진 입력');
    const after = panel('after', 'AI OUTPUT', '위험요인 탐지 결과');
    const detections = [
      {n: 1, label: '통로 가로지르는 전선', type: '걸려 넘어짐', score: '0.93', box: [21, 51, 72, 19], place: 'top-right'},
      {n: 2, label: '바닥 물기', type: '미끄러짐', score: '0.89', box: [22, 63, 33, 19], place: 'bottom-left'},
    ];
    detections.forEach(d => {
      const box = el('div', `detect-box is-${d.place}`);
      box.style.setProperty('--x', `${d.box[0]}%`); box.style.setProperty('--y', `${d.box[1]}%`); box.style.setProperty('--w', `${d.box[2]}%`); box.style.setProperty('--h', `${d.box[3]}%`);
      const tag = el('span', 'detect-tag'); tag.append(el('b', '', String(d.n)), el('span', '', `${d.label} · ${d.type}`), el('em', '', d.score));
      box.append(tag); after.frame.append(box);
    });
    after.figure.setAttribute('aria-label', '예상 출력: 통로를 가로지르는 전선(걸려 넘어짐)과 바닥 물기(미끄러짐) 두 곳을 위험요인으로 표시');
    const arrow = el('div', 'scenario-arrow'); arrow.setAttribute('aria-hidden', 'true');
    compare.append(before.figure, arrow, after.figure);
    layout.append(compare, el('p', 'scenario-caption', 'AI 생성 가상 장면에 예상 출력을 표시한 예시입니다. 실제 기관 현장사진이나 모델 실행 결과가 아닙니다.'));
  }
  const response = el('div', 'scenario-response');
  const list = el('dl', 'scenario-facts');
  pairs.forEach(pair => { const row = el('div'); row.append(el('dt', '', pair[1]), el('dd', '', pair[2])); list.append(row); });
  response.append(list); layout.append(response); article.append(layout, el('p', 'scenario-note', lines.slice(5).join('\n')), itemExtras(item, 'challenge'));
  return article;
}
function rowView(item, sectionId, className = '') {
  const row = itemView(item, sectionId, `report-row ${className}`);
  if (sectionId === 'resources') row.classList.add('document-row');
  const lines = item.body.split('\n');
  if (lines.length > 1 && /^(원문 요구|자료 기록|미확정)/.test(lines[0])) {
    row.querySelector('.item-body').textContent = lines.slice(1).join('\n');
    row.append(el('p', 'row-note', lines[0]));
  }
  return row;
}
function scheduleView(item, index) {
  const match = item.title.match(/^(\d{1,2}\.\d{1,2}(?:\s*[—–-]\s*\d{1,2}\.\d{1,2})?)\s*·\s*(.+)$/);
  if (!match) return itemView(item, 'schedule', 'timeline-fallback');
  const article = el('article', 'schedule-step'); article.dataset.itemId = item.id;
  const dates = match[1].split(/\s*[—–-]\s*/);
  const period = el('p', 'timeline-period', dates.join('–'));
  const rail = el('div', 'timeline-rail'); rail.setAttribute('aria-hidden', 'true'); rail.append(el('span', 'timeline-dot'));
  const content = el('div', 'timeline-content');
  const meta = el('div', 'timeline-meta'); meta.append(period, el('span', 'step-number', `단계 ${index + 1}`)); content.append(meta);
  const heading = el('div', 'item-heading'); heading.append(el('h3', '', match[2]));
  content.append(heading, el('p', 'item-body', item.body), itemExtras(item, 'schedule'));
  article.append(rail, content); return article;
}
function selectedItems(section) {
  const ids = summaryIds[section.id];
  if (!ids) return section.items;
  const items = ids.map(id => section.items.find(item => item.id === id)).filter(Boolean);
  for (const item of section.items) {
    if (hasReportContent(item) && !items.includes(item)) items.push(item);
  }
  return items.length ? items : section.items;
}
function contentGroup(title, items, sectionId, className = '') {
  const group = el('div', `content-group ${className}`);
  group.append(el('h3', 'group-title', title));
  const list = el('div', 'group-items');
  items.forEach(item => list.append(rowView(item, sectionId)));
  group.append(list); return group;
}
function operationView(item) {
  const article = el('article', 'operation-row'); article.dataset.itemId = item.id;
  const heading = el('div', 'operation-heading'); heading.append(el('h3', '', item.title));
  const meta = el('dl', 'operation-meta');
  [['업무 진행', progressLabels[item.status] || item.status], ['담당', item.owner || '담당 지정 전'], ['기한', item.due || '미정']].forEach(([label, value]) => { const pair = el('div'); pair.append(el('dt', '', label), el('dd', '', value)); meta.append(pair); });
  article.append(heading, meta, el('p', 'item-body', item.body));
  const extras = itemExtras(item, 'resources'); article.append(extras);
  return article;
}

function processView(item) {
  const parts = item.body.split('\n');
  const steps = parts[0].split(/\s*→\s*/);
  if (steps.length < 2) return itemView(item, 'evaluation');
  const group = el('div', 'evaluation-process'); group.dataset.itemId = item.id;
  const heading = el('div', 'item-heading'); heading.append(el('h3', '', item.title)); group.append(heading);
  const list = el('ol', 'process-list');
  steps.forEach(step => list.append(el('li', '', step)));
  group.append(list, el('p', 'process-note', parts.slice(1).join('\n')), itemExtras(item, 'evaluation'));
  return group;
}
function challengeBody(items) {
  const body = el('div', 'section-content challenge-layout');
  const flow = el('div', 'challenge-flow');
  for (const [id, label] of [['CH-01', '입력 자료'], ['CH-02', '제출 결과']]) {
    const item = items.find(item => item.id === id); if (!item) continue;
    const block = el('article', 'flow-panel'); block.dataset.itemId = id;
    block.append(el('p', 'flow-label', label));
    const heading = el('div', 'item-heading'); heading.append(el('h3', '', id === 'CH-01' ? '현장사진을 읽고' : '위험과 조치를 설명합니다')); block.append(heading);
    if (id === 'CH-02') {
      const fields = item.body.match(/^(.+)[을를] 구조화해 제출합니다[.]?$/)?.[1].split(/,\s*/);
      if (fields?.length) { const list = el('ol', 'output-fields'); fields.forEach(field => list.append(el('li', '', field))); block.append(list); }
      else block.append(el('p', 'item-body', item.body));
    } else block.append(el('p', 'item-body', item.body));
    block.append(itemExtras(item, 'challenge')); flow.append(block);
  }
  body.append(flow);
  const states = items.find(item => item.id === 'CH-03');
  if (states) {
    const block = el('article', 'judgment-row'); block.dataset.itemId = states.id;
    const heading = el('div', 'item-heading'); heading.append(el('h3', '', states.title)); block.append(heading);
    const match = states.body.match(/^(.+?)을 구분합니다[.]\s*(.*)$/s);
    if (match && /\//.test(match[1])) {
      const list = el('ul', 'judgment-options'); match[1].split(/\s*\/\s*/).forEach(value => list.append(el('li', '', value))); block.append(list, el('p', 'item-body', match[2]));
    } else block.append(el('p', 'item-body', states.body));
    body.append(block);
  }
  const example = items.find(item => item.id === 'CH-06'); if (example) body.prepend(scenarioView(example));
  const note = items.find(item => item.id === 'CH-07'); if (note) body.append(itemView(note, 'challenge', 'source-note'));
  return body;
}
function evaluationBody(items) {
  const body = el('div', 'section-content evaluation-layout');
  const principle = items.find(item => item.id === 'EV-00');
  const weights = principle?.body.match(/자동 성능\s*(\d+)점\s*\+\s*AI 정성 심사\s*(\d+)점\s*\+\s*전문가 심사\s*(\d+)점/);
  if (principle) {
    const intro = el('article', 'scoring-intro'); intro.dataset.itemId = principle.id;
    const heading = el('div', 'item-heading'); heading.append(el('h3', '', principle.title)); intro.append(heading);
    intro.append(el('p', 'item-body', principle.body)); body.append(intro);
  }
  const table = el('table', 'evaluation-table'); table.append(el('caption', '', '평가 항목별 비중과 판단 기준'));
  const head = el('thead'); const hr = el('tr'); ['평가 항목', '비중', '무엇을 평가하나요'].forEach(label => {const th = el('th', '', label); th.scope = 'col'; hr.append(th);}); head.append(hr); table.append(head);
  const rows = el('tbody');
  ['EV-01', 'EV-02', 'EV-03'].forEach((id, index) => {
    const item = items.find(item => item.id === id); if (!item) return;
    const row = el('tr'); row.dataset.itemId = id;
    const name = el('th'); name.scope = 'row'; name.append(el('span', 'evaluation-name', item.title));
    const weight = el('td', 'evaluation-weight', weights ? `${weights[index + 1]}%` : '원문 확인'); weight.dataset.label = '비중';
    const detail = el('td', 'evaluation-detail'); detail.dataset.label = '평가 기준'; detail.append(el('p', 'item-body', item.body), itemExtras(item, 'evaluation'));
    row.append(name, weight, detail); rows.append(row);
  }); table.append(rows); body.append(table);
  const flow = items.find(item => item.id === 'EV-07'); if (flow) body.append(processView(flow));
  return body;
}

function emptyValue() {
  const value = el('div', 'empty-value');
  value.append(el('span', 'empty-dash', '—'), el('span', 'empty-label', '확인 후 입력'));
  return value;
}
function certaintyBody(items) {
  const body = el('div', 'section-content certainty-list');
  const labels = {'OV-01': '대회명', 'EV-00': '평가 비중', 'CH-06': '입출력 예시', 'OP-R4': '검증 결과'};
  items.forEach(item => {
    const row = el('article', 'report-item report-row certainty-row'); row.dataset.itemId = item.id;
    const title = labels[item.id] || item.title.replace(/^\d{1,2}\.\d{1,2}(?:\s*[—–-]\s*\d{1,2}\.\d{1,2})?\s*·\s*/, '');
    const heading = el('div', 'item-heading'); heading.append(el('h3', '', title), el('span', 'review-status', reviewLabel(item))); row.append(heading);
    if (hasReportContent(item) && item.body.trim()) { row.classList.add('has-content'); row.append(el('p', 'item-body', item.body)); }
    else row.append(el('p', 'item-body', '내용을 작성해야 합니다. 담당과 결정 기한을 확인해 주세요.'));
    body.append(row);
  });
  return body;
}

function sectionBody(section, items, full) {
  if (section.briefing) {
    const body = el('div', 'section-content');
    const parts = section.id === 'schedule' && !full
      ? section.briefing.filter(part => part.schedule)
      : section.briefing;
    for (const part of parts.length ? parts : section.briefing) {
      const group = el('section', 'content-group');
      group.append(el('h3', 'group-title', part.title));
      appendBriefing(group, full && section.id === 'schedule' ? {...part, schedule: undefined} : part);
      body.append(group);
    }
    return body;
  }
  if (items.some(item => !hasReportContent(item) || !item.body.trim())) return certaintyBody(items);
  if (!full && section.id === 'challenge') return challengeBody(items);
  if (!full && section.id === 'evaluation') return evaluationBody(items);
  const body = el('div', 'section-content');
  if (!full && section.id === 'overview') {
    body.classList.add('overview-summary');
    items.forEach(item => body.append(rowView(item, section.id)));
    return body;
  }
  if (!full && section.id === 'participation') {
    const submission = items.filter(item => ['PA-01', 'PA-02', 'PA-03', 'PA-04'].includes(item.id));
    const data = items.filter(item => ['PA-05', 'PA-06', 'PA-07', 'PA-08'].includes(item.id));
    if (submission.length || data.length) {
      if (submission.length) body.append(contentGroup('참가·제출 조건', submission, section.id));
      if (data.length) body.append(contentGroup('데이터 조건', data, section.id));
      return body;
    }
  }
  if (!full && section.id === 'operations') {
    const tasks = items.filter(item => ['OP-01', 'OP-02', 'OP-03', 'OP-04'].includes(item.id));
    const support = items.filter(item => ['OP-R1', 'OP-R2', 'OP-R4'].includes(item.id));
    if (tasks.length || support.length) {
      const list = el('div', 'operations-list'); tasks.forEach(item => list.append(operationView(item))); body.append(list);
      if (support.length) body.append(contentGroup('운영 전 확인사항', support, section.id, 'support-group'));
      return body;
    }
  }
  if (!full && section.id === 'followup') {
    const handoff = items.filter(item => ['FO-01', 'FO-02', 'FO-03'].includes(item.id));
    const remaining = items.filter(item => !handoff.includes(item));
    if (handoff.length) {
      const steps = el('div', 'handoff-steps');
      handoff.forEach((item, index) => { const view = rowView(item, section.id); view.prepend(el('p', 'handoff-step', `단계 ${index + 1}`)); steps.append(view); }); body.append(steps);
      if (remaining.length) body.append(contentGroup('결과보고·활용·인계', remaining, section.id));
      return body;
    }
  }
  items.forEach((item, index) => {
    let view;
    if (!full && section.id === 'schedule') view = scheduleView(item, index);
    else if (!full && item.id === 'CH-06') view = scenarioView(item);
    else if (!full && item.id === 'EV-00') view = itemView(item, section.id, 'evaluation-principle');
    else view = full ? itemView(item, section.id) : rowView(item, section.id);
    body.append(view);
  });
  return body;
}
function sectionView(section, full = false) {
  const node = el('section', `report-section section-${section.id}${full ? ' full-section' : ''}`); node.id = section.id;
  const heading = el('div', 'section-heading');
  const title = el('div', 'section-title'); title.append(el('h2', '', section.title));
  heading.append(el('span', 'section-index', String((displayOrder.length ? displayOrder : report.sections).indexOf(section) + 1).padStart(2, '0')), title, el('p', 'section-description', section.status === 'confirmed' ? section.description : ''));
  const items = full ? section.items : selectedItems(section);
  const body = sectionBody(section, items, full);
  node.append(heading);
  if (!full && section.id === 'core-data') node.append(caseCarousel());
  node.append(body);
  if (false) { // '전체 N개 항목' buttons removed from the published page
    const more = el('div', 'section-footer');
    const label = section.id === 'schedule' ? '전체 일정과 주요 확인일 보기' : `${section.title} 전체 ${section.items.length}개 항목`;
    more.append(link(label, `#detail/${section.id}`, 'section-more'));
    node.append(more);
  }
  return node;
}
function heroView() {
  const hero = el('section', 'hero');
  const wrap = el('div', 'container');
  const toolbar = el('div', 'hero-toolbar');
  const brand = link('', '#main', 'hero-brand');
  const logo = el('img', 'hero-logo'); logo.src = '/kwater/kwater-ci.svg'; logo.alt = 'K-water 한국수자원공사'; logo.width = 445; logo.height = 78;
  const logoWhite = el('img', 'hero-logo hero-logo-white'); logoWhite.src = '/kwater/kwater-ci-white.svg'; logoWhite.alt = ''; logoWhite.width = 445; logoWhite.height = 78;
  brand.append(logo, logoWhite, el('span', 'hero-brand-divider'), el('span', 'hero-brand-text', 'AI Challenge'));
  const actions = el('div', 'hero-actions');
  actions.append(link('일정', '#schedule', 'hero-apply'), link('운영 관리', '/kwater/admin', 'hero-admin'));
  toolbar.append(brand, actions);
  hero.classList.add('hero-impact');
  const nameItem = report.sections.find(section => section.id === 'overview')?.items.find(item => item.id === 'OV-01');
  const confirmedName = nameItem?.decision === 'confirmed' ? nameItem.title : null;
  const eventName = confirmedName || nameItem?.title || '현장사진 기반 AI 안전 경진대회';
  // Background: deep blue field with the K-water wave as moving texture.
  const wave = el('figure', 'hero-wave'); wave.setAttribute('aria-hidden', 'true');
  const image = el('img', 'hero-wave-image'); image.src = '/kwater/kwater-wave.png'; image.alt = ''; image.width = 2736; image.height = 1200; image.fetchPriority = 'high';
  const media = el('div', 'hero-wave-media'); media.append(image); wave.append(media);
  const ready = () => media.classList.add('is-ready');
  image.addEventListener('load', ready, {once: true});
  if (image.complete && image.naturalWidth) ready();
  // Veo 3.1 ambient loop of the same wave; the still image stays as the fallback.
  if (!reducedMotion?.matches) {
    const video = el('video', 'hero-wave-video');
    Object.assign(video, {muted: true, loop: true, autoplay: true, playsInline: true, preload: 'auto', poster: '/kwater/kwater-hero-wave-poster.jpg'});
    video.setAttribute('muted', ''); video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
    // Relative URL: the mount prefixer only rewrites letter-only asset names, and '.mp4' contains a digit.
    const source = el('source'); source.setAttribute('src', 'kwater-hero-wave.mp4'); source.type = 'video/mp4'; video.append(source);
    video.addEventListener('playing', () => media.classList.add('has-video'), {once: true});
    media.append(video);
  }
  const inner = el('div', 'hero-inner');
  const badge = el('p', 'hero-badge');
  const badgeLogo = el('img', 'hero-badge-logo'); badgeLogo.src = '/kwater/kwater-ci.svg'; badgeLogo.alt = 'K-water 한국수자원공사'; badgeLogo.width = 445; badgeLogo.height = 78;
  badge.append(badgeLogo, el('span', 'hero-badge-divider'), el('span', 'hero-badge-text', 'AI Challenge'));
  const title = el('h1', 'hero-title');
  if (confirmedName) title.textContent = confirmedName;
  else title.append(el('span', 'hero-title-line', 'AI 경진대회'), el('span', 'hero-title-line', '운영계획'));
  inner.append(badge, el('p', 'hero-lead', eventName), el('p', 'hero-year', '2026'), title);
  // Bottom bar: proposed schedule facts (first proposal dates, labelled as such).
  const schedule = report.sections.find(section => section.id === 'schedule');
  const range = id => schedule?.items.find(item => item.id === id)?.title.match(/^(\d{1,2})\/(\d{1,2})(?:\s*[—–-]\s*(\d{1,2})\/(\d{1,2}))?/);
  const main = range('SC-03'); const finale = range('SC-06');
  const bar = el('div', 'hero-bar');
  const count = el('div', 'hero-count');
  if (main) {
    const start = new Date(2026, Number(main[1]) - 1, Number(main[2]));
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((start - today) / 86400000);
    count.append(el('span', 'hero-count-label', days > 0 ? '본선 시작까지' : days === 0 ? '본선 시작' : '본선 진행'), el('strong', 'hero-count-value', days > 0 ? `D-${days}` : days === 0 ? 'D-DAY' : `${main[1]}/${main[2]}~`));
  } else count.append(el('span', 'hero-count-label', '대회 기간'), el('strong', 'hero-count-value', '3주'));
  const facts = el('dl', 'hero-facts');
  const fact = (label, value) => { const pair = el('div', 'hf'); pair.append(el('dt', '', label), el('dd', '', value)); facts.append(pair); };
  if (main) fact('본선 개발·제출', main[3] ? `${main[1]}.${main[2]} – ${main[3]}.${main[4]}` : `${main[1]}.${main[2]}`);
  fact('대회 기간', '3주');
  if (finale) fact('최종 발표·시상', `${finale[1]}.${finale[2]}`);
  const info = el('div', 'hero-bar-info'); info.append(facts);
  bar.append(count, info, link('일정 보기', '#schedule', 'hero-cta'));
  wrap.append(toolbar, inner, bar);
  hero.append(wave, wrap); return hero;
}
// K-water field photos placed between sections, bleeding to alternate viewport edges.
const fieldPhotos = {
  'core-data': {src: '/kwater/kwater-photo-water.jpg', w: 1195, h: 1600, side: 'left', label: '물 관리 현장', alt: '정수 시설에서 수돗물 수질을 확인하는 K-water 직원'},
  challenge: {src: '/kwater/kwater-photo-inspection.jpg', w: 1600, h: 1073, side: 'right', label: '시설 안전 점검', alt: '안전모를 쓰고 시설 도면을 보며 현장을 점검하는 모습'},
  evaluation: {src: '/kwater/kwater-photo-dam.jpg', w: 1600, h: 1073, side: 'left', label: '댐 현장 점검', alt: '댐 방류 시설을 점검하는 현장 점검단'},
};
function photoBand(photo) {
  const band = el('div', `photo-band is-${photo.side}${photo.h > photo.w ? ' is-portrait' : ''}`);
  const frame = el('div', 'photo-frame');
  // Decorative only: no caption, hidden from assistive technology.
  band.setAttribute('aria-hidden', 'true');
  const img = el('img', 'photo-image'); img.src = photo.src; img.alt = ''; img.width = photo.w; img.height = photo.h; img.loading = 'lazy'; img.decoding = 'async';
  frame.append(img);
  band.append(frame); return band;
}
// Technology logos sit next to the content that mentions them (model table, GPU conditions).
const techMarks = [
  {test: /HyperCLOVA|SEED Vision/, src: '/kwater/kwater-partner-hyperclova.png', alt: 'HyperCLOVA X', cls: 'is-hyperclova', w: 441, h: 56},
  {test: /NVIDIA/, src: '/kwater/kwater-partner-nvidia.png', alt: 'NVIDIA', cls: 'is-nvidia', w: 143, h: 96, label: 'NVIDIA'},
];
function techBadge(mark) {
  const badge = el('span', `tech-badge ${mark.cls}`);
  const img = el('img'); img.src = mark.src; img.alt = mark.alt; img.width = mark.w; img.height = mark.h; img.loading = 'lazy';
  badge.append(img); if (mark.label) badge.append(el('span', '', mark.label));
  return badge;
}
function attachTechMarks(scope) {
  return; // 기술 로고 배지는 표시하지 않음 (사용자 요청 2026-11-13)
  scope.querySelectorAll('table th').forEach(th => {
    if (th.dataset.tech || th.textContent.trim() !== '네이버') return;
    th.dataset.tech = '1'; th.textContent = '';
    const img = el('img', 'th-logo'); img.src = techMarks[0].src; img.alt = '네이버 HyperCLOVA X'; img.width = 441; img.height = 56;
    th.append(img);
  });
  const targets = [...scope.querySelectorAll('.report-item, .operation-row, .content-group')].filter(node => !(node.classList.contains('content-group') && node.querySelector('.report-item, .operation-row')));
  targets.forEach(node => {
    if (node.dataset.tech) return; node.dataset.tech = '1';
    const heading = node.querySelector(':scope > .item-heading, :scope > .operation-heading, :scope > .group-title, :scope .item-heading');
    if (!heading) return;
    const text = node.textContent;
    const marks = techMarks.filter(mark => mark.test.test(text) && !(mark.cls === 'is-hyperclova' && node.querySelector('.th-logo')));
    if (!marks.length) return;
    const row = el('span', 'tech-badges'); marks.forEach(mark => row.append(techBadge(mark)));
    heading.append(row);
  });
}
new MutationObserver(() => { attachTechMarks(document); }).observe(document.documentElement, {childList: true, subtree: true});
// Concept: what the competition asks for, in three steps (accident cases → AI Agent → field prevention).
function conceptView() {
  const box = el('div', 'concept'); box.setAttribute('role', 'region'); box.setAttribute('aria-labelledby', 'concept-title');
  const head = el('div', 'concept-head');
  const kicker = el('p', 'concept-kicker', '대회가 찾는 AI');
  const title = el('h2', 'concept-title', '실제 사고사례를 학습해, 현장사진에서 위험을 먼저 찾아 예방하는 AI Agent'); title.id = 'concept-title';
  const robot = el('img', 'concept-robot'); robot.src = '/kwater/kwater-agent-robot.png'; robot.alt = ''; robot.width = 520; robot.height = 760; robot.loading = 'lazy'; robot.setAttribute('aria-hidden', 'true');
  head.append(kicker, title, robot);
  const flow = el('ol', 'concept-flow');
  const step = (n, icon, label, heading, lines, visual) => {
    const li = el('li', 'concept-step');
    const top = el('div', 'concept-step-top');
    const ic = el('span', 'concept-icon'); ic.style.backgroundImage = `url('${icon}')`;
    top.append(el('span', 'concept-num', n), ic);
    const list = el('ul', 'concept-lines'); lines.forEach(line => list.append(el('li', '', line)));
    li.append(top, el('p', 'concept-label', label), el('h3', '', heading), list);
    if (visual) li.append(visual);
    return li;
  };
  const sceneImg = (key, cls = '') => { const img = el('img', cls); img.src = sceneImages[key]; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; return img; };
  // 01 — one real KOSHA case
  const caseFig = el('figure', 'concept-case');
  caseFig.append(sceneImg('e', 'concept-case-img'));
  const caseCap = el('figcaption');
  caseCap.append(el('span', 'concept-case-type', '깔림'), el('strong', '', '넘어지는 구조물에 작업 중 깔림'), el('span', 'concept-case-src', 'KOSHA 사고사례 · 2025.8 강구조물 제조공장'));
  caseFig.append(caseCap);
  // 02 — many cases learned together
  const mosaic = el('div', 'concept-mosaic'); accidentCases.filter(c => c.type === '깔림').forEach(c => mosaic.append(sceneImg(c.key)));
  const learnVisual = el('div', 'concept-visual'); learnVisual.append(mosaic);
  // 03 — expected output
  const out = el('div', 'concept-chips is-output'); ['위험 유형', '근거', '예방조치', '우선순위'].forEach(t => out.append(el('span', '', t)));
  const caseVisual = el('div', 'concept-visual'); caseVisual.append(caseFig);
  flow.append(
    step('01', '/kwater/kwater-icon-core-data.png', '실제 사고사례', '이런 사고가 있었습니다', ['크레인 달기구에 건 철계단 구조물이 이탈해 넘어지며 작업자가 깔림', '원인: 넘어짐 방지조치 미실시 · 작업계획서 미작성'], caseVisual),
    step('02', '/kwater/kwater-icon-model-scoring.png', 'AI Agent 학습', '사고 데이터를 대량 학습합니다', ['깔림 등 유형별 사고 장면과 원인·예방대책을 함께 학습', 'KOSHA 사고사례 연구용 검수본 1,006건'], learnVisual),
    step('03', '/kwater/kwater-icon-challenge.png', '현장 적용', '현장사진에서 먼저 찾아 예방합니다', ['현장사진에서 같은 유형의 깔림 위험을 표시', '예방조치 제안: 넘어짐 방지 지지대 · 작업반경 통제'], (() => { const v = el('div', 'concept-visual'); v.append(out); return v; })()),
  );
  box.append(head, flow);
  return box;
}
// KOSHA accident-case sheets (OPS) shown as a carousel in the core-data section.
const accidentCases = [
  {key: 'a', type: '추락', title: '제품을 옮기던 중 플랫폼 아래로 추락'},
  {key: 'b', type: '끼임', title: '용접설비 차단문 개폐 중 차단문에 끼임'},
  {key: 'c', type: '맞음', title: '실린더 교체 작업 중 떨어지는 물체에 맞음'},
  {key: 'd', type: '화상', title: '화학설비 응축수에 의한 화상'},
  {key: 'e', type: '깔림', title: '넘어지는 구조물에 작업 중 깔림'},
  {key: 'f', type: '깔림', title: '대차 운반 중, 전도되는 대차에 깔림'},
  {key: 'g', type: '깔림', title: '무너지는 하적단에 깔림'},
  {key: 'h', type: '추락', title: '배관 밟고 이동 중 개구부에서 추락'},
  {key: 'i', type: '끼임', title: '사업장 내 이동 중 지게차에 끼임'},
  {key: 'j', type: '끼임', title: '산업용 로봇 점검 중 로봇에 끼임'},
  {key: 'k', type: '깔림', title: '유압 성형 프레스 운반 중 깔림'},
  {key: 'l', type: '추락', title: '작업발판 위에서 점검 중 추락'},
  {key: 'm', type: '깔림', title: '장비(볼밀) 운반 중 깔림'},
  {key: 'n', type: '끼임', title: '저장탱크 덮개 개방 작업 중 끼임'},
  {key: 'o', type: '깔림', title: '적재작업 중 하적단 붕괴 톤백에 깔림'},
  {key: 'p', type: '깔림', title: '채석장 작업 중 낙석에 깔림'},
  {key: 'q', type: '떨어짐', title: '천장 조명 설치 작업 중 떨어짐'},
  {key: 'r', type: '끼임', title: '천장크레인 작업 중 중량물에 끼임'},
  {key: 's', type: '깔림', title: '하역작업중 지게차에 깔림'},
  {key: 't', type: '말림', title: '회전기계 이물질 제거 중 말림'},
];
const sceneImages = {a: '/kwater/kwater-scene-a.jpg', b: '/kwater/kwater-scene-b.jpg', c: '/kwater/kwater-scene-c.jpg', d: '/kwater/kwater-scene-d.jpg', e: '/kwater/kwater-scene-e.jpg', f: '/kwater/kwater-scene-f.jpg', g: '/kwater/kwater-scene-g.jpg', h: '/kwater/kwater-scene-h.jpg', i: '/kwater/kwater-scene-i.jpg', j: '/kwater/kwater-scene-j.jpg', k: '/kwater/kwater-scene-k.jpg', l: '/kwater/kwater-scene-l.jpg', m: '/kwater/kwater-scene-m.jpg', n: '/kwater/kwater-scene-n.jpg', o: '/kwater/kwater-scene-o.jpg', p: '/kwater/kwater-scene-p.jpg', q: '/kwater/kwater-scene-q.jpg', r: '/kwater/kwater-scene-r.jpg', s: '/kwater/kwater-scene-s.jpg', t: '/kwater/kwater-scene-t.jpg'};
const caseImages = {a: '/kwater/kwater-case-a.jpg', b: '/kwater/kwater-case-b.jpg', c: '/kwater/kwater-case-c.jpg', d: '/kwater/kwater-case-d.jpg', e: '/kwater/kwater-case-e.jpg', f: '/kwater/kwater-case-f.jpg', g: '/kwater/kwater-case-g.jpg', h: '/kwater/kwater-case-h.jpg', i: '/kwater/kwater-case-i.jpg', j: '/kwater/kwater-case-j.jpg', k: '/kwater/kwater-case-k.jpg', l: '/kwater/kwater-case-l.jpg', m: '/kwater/kwater-case-m.jpg', n: '/kwater/kwater-case-n.jpg', o: '/kwater/kwater-case-o.jpg', p: '/kwater/kwater-case-p.jpg', q: '/kwater/kwater-case-q.jpg', r: '/kwater/kwater-case-r.jpg', s: '/kwater/kwater-case-s.jpg', t: '/kwater/kwater-case-t.jpg'};
function caseCarousel() {
  const wrap = el('div', 'case-carousel'); wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'KOSHA 사고사례');
  const head = el('div', 'case-head'); const count = el('p', 'case-count'); count.append(el('strong', '', '학습 데이터 예시'), el('span', '', ' · 실제 학습은 KOSHA 연구용 검수본 1,006건을 비롯해 다양한 유형의 사고 이미지·텍스트를 활용합니다')); head.append(count);
  const viewport = el('div', 'case-viewport');
  const track = el('ul', 'case-track');
  const card = (c, clone) => {
    const li = el('li', 'case-card'); if (clone) li.setAttribute('aria-hidden', 'true');
    const a = el('a', 'case-link'); a.href = caseImages[c.key]; a.target = '_blank'; a.rel = 'noopener'; a.title = 'OPS 원문 크게 보기'; if (clone) a.tabIndex = -1;
    const img = el('img', 'case-image'); img.src = sceneImages[c.key]; img.alt = clone ? '' : `KOSHA 사고사례 장면: ${c.title}`; img.width = 1000; img.height = 750; img.loading = 'lazy'; img.decoding = 'async';
    const meta = el('div', 'case-meta'); meta.append(el('span', 'case-type', c.type), el('strong', 'case-title', c.title));
    a.append(img, meta); li.append(a); return li;
  };
  // Two identical runs make the marquee loop seamlessly; the second run is hidden from assistive tech.
  accidentCases.forEach(c => track.append(card(c, false)));
  accidentCases.forEach(c => track.append(card(c, true)));
  viewport.append(track);
  wrap.append(head, viewport, el('p', 'case-source', '출처: 안전보건공단(KOSHA) 중대재해 OPS · 동종재해 예방 목적 자료'));
  return wrap;
}
// Water touches: ripple where the visitor clicks, and gently moving wave bands.
function waveBand(cls) {
  const band = el('div', `wave-band ${cls}`); band.setAttribute('aria-hidden', 'true');
  const ns = 'http://www.w3.org/2000/svg';
  [['wave-back', 'M0 22 Q 150 2 300 22 T 600 22 T 900 22 T 1200 22 V 60 H 0 Z'], ['wave-front', 'M0 30 Q 150 12 300 30 T 600 30 T 900 30 T 1200 30 V 60 H 0 Z']].forEach(([c, d]) => {
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 1200 60'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', c);
    const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); svg.append(path); band.append(svg);
  });
  return band;
}
if (!reducedMotion?.matches) {
  document.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen' && event.pointerType !== 'touch') return;
    const ripple = document.createElement('span'); ripple.className = 'water-ripple'; ripple.setAttribute('aria-hidden', 'true');
    ripple.style.left = `${event.clientX}px`; ripple.style.top = `${event.clientY}px`;
    document.body.append(ripple); ripple.addEventListener('animationend', () => ripple.remove(), {once: true});
  }, {passive: true});
}
// Animated water-drop cursor: tip sits exactly on the pointer; the drop wobbles at rest,
// stretches and leans with speed, and a soft ring trails behind. Fine pointers only.
(() => {
  if (reducedMotion?.matches || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
  const drop = document.createElement('div'); drop.className = 'drop-cursor'; drop.setAttribute('aria-hidden', 'true');
  drop.innerHTML = '<svg viewBox="0 0 22 28" width="22" height="28"><defs><linearGradient id="dropg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#00B9ED"/><stop offset="1" stop-color="#005596"/></linearGradient></defs><path class="drop-body" d="M11 1.5C11 1.5 2 12 2 18a9 9 0 0 0 18 0C20 12 11 1.5 11 1.5Z" fill="url(#dropg)" stroke="#fff" stroke-width="1.5"/><path d="M6.8 18.5c0 2.4 1.6 4.3 3.8 4.8" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".85"/></svg>';
  const ring = document.createElement('div'); ring.className = 'drop-ring'; ring.setAttribute('aria-hidden', 'true');
  let x = -100, y = -100, rx = -100, ry = -100, vx = 0, vy = 0, lx = -100, ly = -100, shown = false;
  const start = () => { if (shown) return; shown = true; document.body.append(ring, drop); document.documentElement.classList.add('has-drop-cursor'); requestAnimationFrame(tick); };
  document.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; x = e.clientX; y = e.clientY; if (!shown) { rx = lx = x; ry = ly = y; } start();
    drop.classList.toggle('is-active', !!e.target.closest?.('a, button, summary, [role=button], .case-link'));
    // Over tables, forms, dialogs and text fields the big drop would hide the text: use the normal pointer there.
    // <dialog> opened with showModal() sits in the top layer above the drop, so it needs the normal pointer too.
    document.documentElement.classList.toggle('drop-plain', !!e.target.closest?.('table, input, textarea, select, dialog, [role=dialog], .rv-panel, .mb-upload, .bd-write, .bd-card-item, .briefing-doc'));
  }, {passive: true});
  document.addEventListener('pointerleave', () => { drop.style.opacity = ring.style.opacity = '0'; });
  document.addEventListener('pointerenter', () => { drop.style.opacity = ring.style.opacity = ''; });
  function tick() {
    vx += ((x - lx) - vx) * 0.25; vy += ((y - ly) - vy) * 0.25; lx = x; ly = y;
    const speed = Math.min(Math.hypot(vx, vy), 40);
    const lean = Math.max(-35, Math.min(35, vx * 1.6));
    const stretch = 1 + speed / 60, squash = 1 - speed / 160;
    drop.style.transform = `translate(${x - 11}px, ${y - 2}px) rotate(${lean}deg) scale(${squash}, ${stretch})`;
    rx += (x - rx) * 0.16; ry += (y - ry) * 0.16;
    ring.style.transform = `translate(${rx - 18}px, ${ry - 6}px) scale(${1 + speed / 50})`;
    requestAnimationFrame(tick);
  }
})();
// Water on scroll: falling drops that splash, a water-level gauge, ripples as section icons arrive.
(() => {
  if (reducedMotion?.matches) return;
  const gauge = document.createElement('div'); gauge.className = 'water-gauge'; gauge.setAttribute('aria-hidden', 'true');
  gauge.innerHTML = '<span class="water-gauge-fill"></span>';
  let lastY = window.scrollY, lastDrop = 0, live = 0;
  const drop = speed => {
    if (live > 10) return; live++;
    const d = document.createElement('span'); d.className = 'scroll-drop'; d.setAttribute('aria-hidden', 'true');
    const x = 4 + Math.random() * 92, fall = 30 + Math.random() * 55, size = 6 + Math.random() * 6;
    d.style.cssText = `left:${x}vw;--fall:${fall}vh;--size:${size}px;animation-duration:${700 + fall * 9 - Math.min(speed, 60) * 4}ms`;
    d.addEventListener('animationend', () => {
      const s = document.createElement('span'); s.className = 'scroll-splash'; s.setAttribute('aria-hidden', 'true');
      s.style.left = `${x}vw`; s.style.top = `calc(${fall}vh + 72px)`; document.body.append(s);
      s.addEventListener('animationend', () => s.remove(), {once: true}); d.remove(); live--;
    }, {once: true});
    document.body.append(d);
  };
  window.addEventListener('scroll', () => {
    if (!gauge.isConnected) document.body.append(gauge);
    const max = document.documentElement.scrollHeight - innerHeight;
    gauge.style.setProperty('--level', String(max > 0 ? scrollY / max : 0));
    const dy = Math.abs(scrollY - lastY); lastY = scrollY;
    const now = performance.now();
  }, {passive: true});
  const io = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-wet'); io.unobserve(e.target); } }), {threshold: .6});
  new MutationObserver(() => document.querySelectorAll('.section-title:not([data-wet]), .concept-step:not([data-wet])').forEach(n => { n.dataset.wet = '1'; io.observe(n); })).observe(document.documentElement, {childList: true, subtree: true});
})();
// Component-level water: a light-on-water glint follows the pointer, a shallow wave rises on hover,
// and images ripple slightly as if seen through water. Fine pointers only; respects reduced motion.
(() => {
  if (reducedMotion?.matches) return;
  const ns = 'http://www.w3.org/2000/svg';
  const defs = document.createElementNS(ns, 'svg'); defs.setAttribute('width', '0'); defs.setAttribute('height', '0'); defs.setAttribute('aria-hidden', 'true'); defs.style.position = 'absolute';
  defs.innerHTML = '<filter id="kw-water" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.010 0.028" numOctaves="2" seed="4"><animate attributeName="baseFrequency" dur="7s" values="0.010 0.028;0.013 0.036;0.010 0.028" repeatCount="indefinite"/></feTurbulence><feDisplacementMap in="SourceGraphic" scale="9" xChannelSelector="R" yChannelSelector="G"/></filter>';
  const targets = '.case-link, .concept-step, .flow-panel, .scenario-frame, .partner-group, .hero-facts';
  const decorate = () => document.querySelectorAll(targets).forEach(n => {
    if (n.dataset.water) return; n.dataset.water = '1'; n.classList.add('water-surface');
    const light = document.createElement('span'); light.className = 'water-light'; light.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span'); fill.className = 'water-fill'; fill.setAttribute('aria-hidden', 'true');
    n.append(light, fill);
  });
  new MutationObserver(() => { if (!defs.isConnected && document.body) document.body.append(defs); decorate(); }).observe(document.documentElement, {childList: true, subtree: true});
  document.addEventListener('pointermove', e => {
    const n = e.target.closest?.('.water-surface'); if (!n) return;
    const r = n.getBoundingClientRect();
    n.style.setProperty('--mx', `${e.clientX - r.left}px`); n.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, {passive: true});
})();
// Water sloshes inside schedule bars and tilts with scroll speed.
(() => {
  if (reducedMotion?.matches) return;
  let last = scrollY, v = 0, pos = 0, raf = 0;
  const step = () => {
    v += (-pos * 0.08); v *= 0.86; pos += v;
    document.documentElement.style.setProperty('--slosh', pos.toFixed(2));
    raf = Math.abs(pos) > 0.02 || Math.abs(v) > 0.02 ? requestAnimationFrame(step) : 0;
  };
  addEventListener('scroll', () => {
    const dy = scrollY - last; last = scrollY;
    v += Math.max(-3, Math.min(3, dy * 0.06));
    if (!raf) raf = requestAnimationFrame(step);
  }, {passive: true});
})();
// Poster as a floating layer over the page (no backdrop, page stays usable): opens on entry unless hidden for today, reopened by the 포스터 button.
const POSTER_SRC = '/kwater/kwater-poster.jpg?v=4';
const POSTER_HIDE_KEY = 'kw-poster-hide-v3';
let posterDialog = null;
function posterHiddenToday() { try { return localStorage.getItem(POSTER_HIDE_KEY) === new Date().toDateString(); } catch { return false; } }
function openPosterPopup() {
  if (!posterDialog) {
    posterDialog = el('dialog', 'poster-modal'); posterDialog.setAttribute('aria-label', '대회 포스터');
    const a = el('a', 'poster-modal-link'); a.href = POSTER_SRC; a.target = '_blank'; a.rel = 'noopener'; a.title = '원본 크기로 보기';
    const img = el('img'); img.src = POSTER_SRC; img.alt = '2026 제5회 대국민 K-water AI 경진대회 포스터'; img.width = 1653; img.height = 2339;
    a.append(img);
    const bar = el('div', 'poster-modal-bar');
    const today = el('button', 'poster-modal-today', '오늘 하루 보지 않기'); today.type = 'button';
    const close = el('button', 'poster-modal-close', '닫기'); close.type = 'button';
    today.addEventListener('click', () => { try { localStorage.setItem(POSTER_HIDE_KEY, new Date().toDateString()); } catch {} posterDialog.close(); });
    close.addEventListener('click', () => posterDialog.close());
    // 배경(바깥)을 누르면 닫힌다. Esc 는 showModal 이 처리한다.
    posterDialog.addEventListener('click', event => { if (event.target === posterDialog) posterDialog.close(); });
    bar.append(today, close); posterDialog.append(a, bar);
    document.body.append(posterDialog);
  }
  if (!posterDialog.open) posterDialog.showModal();
}
function partnerView() {
  const band = el('section', 'partner-band'); band.setAttribute('aria-label', '주최·운영·기술 구성');
  const inner = el('div', 'container partner-inner');
  const group = (label, ...nodes) => { const g = el('div', 'partner-group'); g.append(el('span', 'partner-label', label)); const row = el('div', 'partner-logos'); row.append(...nodes); g.append(row); inner.append(g); };
  const logo = (src, alt, cls, w, h) => { const img = el('img', `partner-logo ${cls}`); img.src = src; img.alt = alt; img.width = w; img.height = h; img.loading = 'lazy'; return img; };
  group('주최', logo('/kwater/kwater-ci.svg', 'K-water 한국수자원공사', 'is-kwater', 445, 78));
  group('운영', logo('/kwater/kwater-partner-imagination.png', '상상력집단', 'is-imagination', 273, 96));
  band.append(inner); return band;
}
function navView() {
  const nav = el('nav', 'section-nav'); nav.setAttribute('aria-label', '운영계획 구역');
  const inner = el('div', 'container section-nav-inner');
  report.sections.forEach((section, index) => {
    const item = link('', `#${section.id}`);
    const number = el('span', 'nav-number', String(index + 1).padStart(2, '0')); number.setAttribute('aria-hidden', 'true');
    item.append(number, el('span', '', section.title)); inner.append(item);
  });
  nav.append(inner); return nav;
}
function decodedHash() {
  try { return decodeURIComponent(location.hash.slice(1)); }
  catch { return location.hash.startsWith('#detail/') ? 'detail/invalid-address' : ''; }
}
function focusSection() {
  const id = decodedHash();
  if (!id || id.startsWith('detail/')) return;
  const section = document.getElementById(id); if (!section) return;
  if (section.classList.contains('kw-acc')) toggleAccordion(id, true);
  const target = id === 'main' ? section : section.querySelector('h2') || section;
  target.scrollIntoView({block: 'start'});
  target.tabIndex = -1; target.focus({preventScroll: true});
}
let detailDialog = null;
let drawerCleanup = null;
let drawerOpener = null;
let drawerScroll = 0;
let drawerCloseRequested = false;
let previousOverflow = '';
function ensureDrawer() {
  if (detailDialog) return detailDialog;
  detailDialog = el('dialog', 'detail-drawer');
  detailDialog.setAttribute('aria-labelledby', 'detail-drawer-title');
  detailDialog.addEventListener('cancel', event => { event.preventDefault(); requestDrawerClose(); });
  detailDialog.addEventListener('click', event => {
    if (event.target !== detailDialog) return;
    const rect = detailDialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) requestDrawerClose();
  });
  document.body.append(detailDialog);
  return detailDialog;
}
function openDrawer(id) {
  const panel = ensureDrawer();
  if (drawerCleanup) { drawerCleanup(); drawerCleanup = null; }
  if (renderedDetail === id && panel.open) return;
  if (!panel.open) {
    drawerScroll = window.scrollY;
    previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
  }
  renderedDetail = id;
  drawerCloseRequested = false;
  const section = report.sections.find(item => item.id === id);
  const heading = el('header', 'drawer-heading');
  const headingText = el('div');
  headingText.append(el('p', 'drawer-kicker', section ? `전체 ${section.items.length}개 항목` : '상세 보기'));
  const title = el('h2', '', section?.title || '해당 구역을 찾을 수 없습니다.'); title.id = 'detail-drawer-title';
  headingText.append(title);
  const close = el('button', 'drawer-close', '닫기 ×'); close.type = 'button'; close.addEventListener('click', requestDrawerClose);
  heading.append(headingText, close);
  const body = el('div', 'drawer-body'); body.tabIndex = 0; body.setAttribute('aria-label', '상세 내용');
  if (section) {
    if (section.status === 'confirmed' && section.description) body.append(el('p', 'drawer-description', section.description));
    body.append(sectionBody(section, section.items, true));
  } else body.append(el('p', '', '주소를 확인하거나 패널을 닫고 다른 구역을 선택해 주세요.'));
  panel.replaceChildren(heading, body);
  if (!panel.open) panel.showModal();
  panel.getBoundingClientRect();
  requestAnimationFrame(() => { if (panel.open && renderedDetail === id) panel.classList.add('is-visible'); });
  close.focus({preventScroll:true});
}
function closeDrawer() {
  if (!detailDialog?.open) { renderedDetail = null; return; }
  if (drawerCleanup) return;
  renderedDetail = null;
  const panel = detailDialog;
  panel.classList.remove('is-visible');
  let timer;
  const clean = () => { clearTimeout(timer); panel.removeEventListener('transitionend', ended); };
  const finish = () => {
    clean(); drawerCleanup = null;
    if (renderedDetail !== null) return;
    panel.close();
    drawerCloseRequested = false;
    document.documentElement.style.overflow = previousOverflow;
    window.scrollTo({top:drawerScroll,behavior:'instant'});
    if (drawerOpener?.isConnected) drawerOpener.focus({preventScroll:true});
    drawerOpener = null;
  };
  const ended = event => { if (event.target === panel && event.propertyName === 'transform') finish(); };
  drawerCleanup = clean;
  panel.addEventListener('transitionend', ended);
  timer = setTimeout(finish, reducedMotion?.matches ? 0 : 360);
}
function requestDrawerClose() {
  if (drawerCloseRequested) return;
  drawerCloseRequested = true;
  if (history.state?.kwaterDrawer) history.back();
  else {
    const id = renderedDetail;
    history.replaceState(null, '', location.pathname + location.search + (report.sections.some(section => section.id === id) ? `#${id}` : ''));
    closeDrawer();
  }
}
// Scroll the board/leaderboard card into view only when its top is above the viewport (keeps the banner when at page top).
function revealPageHost() {
  const host = document.getElementById('kw-page-host'); if (!host) return;
  const top = host.getBoundingClientRect().top;
  const head = (document.querySelector('.kw-gnb')?.offsetHeight || 64) + 16;
  if (top < head || top > innerHeight - 120) window.scrollTo({top: Math.max(0, top + scrollY - head)});
}
// Pages shown inside the competition layout instead of the guide sections.
let pageMode = null; // 'leaderboard' | member route | null
const PAGE_ROUTES = ['leaderboard', ...MEMBER_ROUTES];   // 게시판은 11/24 폐지(문의는 메일)
async function signInAdmin(username, password) {
  const response = await fetch('/kwater/api/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({username, password})});
  const session = await response.json().catch(() => null);
  if (!response.ok || !session?.authenticated) throw new Error(session?.error || '로그인하지 못했습니다.');
  location.reload();
}
const isAdmin = () => Boolean(adminSession?.authenticated);
async function signOutAdmin() {
  const response = await fetch('/kwater/api/logout', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({csrf: adminSession.csrf})});
  if (!response.ok) throw new Error('관리자 로그아웃에 실패했습니다.');
}
const member = createMember({api: '/kwater/api/member', refreshPage, rulesHash, isAdmin, onAdminLogin: signInAdmin, onAdminLogout: signOutAdmin, onChange: me => {
  // 참가 신청한 회원에게는 데이터 파일의 「참가 신청 후 다운로드 가능합니다」 안내를 숨긴다.
  document.documentElement.classList.toggle('kw-applicant', Boolean(me?.application));
  lbState.mine = undefined; document.querySelectorAll('.mb-bar, .mb-cta').forEach(node => node.redraw());
  // 봉인 사본을 보고 있는데 로그인한 회원이 미리보기 허용 대상이면 원본을 다시 받는다.
  if (report?.reveal) fetch('/kwater/api/report', {cache: 'no-store'}).then(r => (r.ok ? r.json() : null)).then(d => { if (d && !d.reveal) location.reload(); }).catch(() => {});
}});
// After login/logout: re-render the page that is open (내 참가) with the new account state.
function refreshPage() {
  const hash = decodedHash();
  if (MEMBER_ROUTES.includes(pageMode)) { const host = document.getElementById('kw-page-host'); if (host) member.route(host, hash, true); }
}
// Avoid a quoted slash literal here: the Worker mount-prefix rewriter turns it into the mount path.
const pageOf = hash => PAGE_ROUTES.find(page => hash.split(/[/?]/)[0] === page) || null;
// 옛 게시판 주소(#board, #board/write …)는 대회 안내로 돌린다(게시판 11/24 폐지).
function dropBoardHash() {
  if (decodedHash().split(/[/?]/)[0] === 'board') history.replaceState(history.state, '', location.pathname + location.search + '#main');
}
function syncDrawer() {
  dropBoardHash();
  const hash = decodedHash();
  // #login · #signup · #forgot open the account modal over the current screen.
  if (AUTH_VIEWS.includes(hash.split(/[/?]/)[0])) member.openAuth(hash.split(/[/?]/)[0], {fromHash: true});
  if (pageOf(hash) !== pageMode) {
    const y = window.scrollY; render(); window.scrollTo({top: y}); if (pageMode) requestAnimationFrame(revealPageHost);
    else if (hash.startsWith('detail/')) openDrawer(hash.slice(7));
    else if (hash && hash !== 'main') focusSection();   // 내 참가의 「해결 방법」(#submission) 등 구역 주소로 왔을 때
    return;
  }
  if (MEMBER_ROUTES.includes(pageMode)) { const host = document.getElementById('kw-page-host'); if (host) member.route(host, hash); revealPageHost(); return; }
  if (pageMode) return;
  if (hash.startsWith('detail/')) openDrawer(hash.slice(7));
  else if (detailDialog?.open) closeDrawer();
  else focusSection();
}
root.addEventListener('click', event => {
  const target = event.target.closest?.('a.section-more');
  if (!target || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  drawerOpener = target;
  history.pushState({kwaterDrawer:true}, '', target.hash);
  syncDrawer();
});
// ---------- Competition-page layout: stepper sidebar · banner + stats · live clock ----------
// Sidebar groups double as the page order: participant-facing guide first, then the operating plan.
const NAV_GROUPS = [
  {id: 'guide', title: '대회 안내', ids: ['overview', 'evaluation', 'rules', 'schedule', 'prizes', 'core-data', 'consent', 'faq']},
  {id: 'plan', title: '운영 계획', ids: ['decisions', 'challenge', 'model-scoring', 'participation', 'operations', 'resources', 'followup']},
];
const NAV_LABELS = {notice: '공지사항', overview: '대회 개요', evaluation: '평가 기준', rules: '규칙·가이드라인', schedule: '상세 일정', prizes: '상금 및 혜택', 'core-data': '데이터 설명', consent: '동의사항'};
// KST milestones (schedule section, 2026-11-13 plan). `time: false` = date only; `report` = K-water report view only.
// 2026-11-18 변경: 공고·접수 11/20, 대회(제출) 11/25 ~ 12/13 10:00(11/24 변경), 결과 발표 12/17, 시상 12/18.
const MILESTONES = [
  {key: 'apply', label: '참가 접수 시작', at: '2026-11-20T10:00:00+09:00'},
  {key: 'start', label: '대회 시작', at: '2026-11-25T10:00:00+09:00'},
  {key: 'teamClose', label: '참가 신청·팀 구성 마감', at: '2026-12-06T23:59:00+09:00'},
  {key: 'close', label: '제출 마감', at: '2026-12-13T10:00:00+09:00'},
  {key: 'judged', label: '심사 완료', at: '2026-12-16T18:00:00+09:00', report: true},
  {key: 'result', label: '수상팀 발표', at: '2026-12-17T10:00:00+09:00'},
  {key: 'award', label: '시상식', at: '2026-12-18T00:00:00+09:00', time: false, after: true}, // 2026-11-20 발주처 메모: '12/18 이후 시상식'
];
const milestone = key => MILESTONES.find(m => m.key === key);
// 주요 일정 강조(시계 카드·오른쪽 목록 공통, 오늘 시각 기준): 지금 진행 중인 기간 하나는 「진행 중」,
// 아직 오지 않은 첫 일정은 「다음 마감」(마감이 아니면 「다음 일정」). 진행 기간은 접수(→ 팀 구성 마감), 대회(→ 제출 마감).
const MILESTONE_UNTIL = {apply: 'teamClose', start: 'close'};
function milestoneMarks(list, t) {
  const at = m => new Date(m.at).getTime();
  const nextIndex = list.findIndex(m => at(m) > t);
  const until = key => { const end = MILESTONE_UNTIL[key] && milestone(MILESTONE_UNTIL[key]); return end ? at(end) : 0; };
  const nowIndex = list.reduce((found, m, i) => (at(m) <= t && until(m.key) > t ? i : found), -1);
  return list.map((m, i) => i === nowIndex ? {cls: 'is-now', tag: '진행 중'}
    : i === nextIndex ? {cls: 'is-next', tag: m.label.includes('마감') ? '다음 마감' : '다음 일정'}
    : {cls: nextIndex === -1 || i < nextIndex ? 'is-past' : '', tag: ''});
}
// One row: label (+ small tag) and time. paint() re-applies marks so the list follows the clock.
function milestoneRows(list) {
  const rows = list.map(m => {
    const li = el('li'); const name = el('span', 'kw-ms-name', m.label); const tag = el('span', 'kw-ms-tag');
    const time = el('time', '', milestoneText(m)); time.dateTime = m.at;
    name.append(tag); li.append(name, time); return {li, tag};
  });
  const paint = t => milestoneMarks(list, t).forEach((mark, i) => {
    rows[i].li.className = mark.cls; rows[i].tag.textContent = mark.tag; rows[i].tag.hidden = !mark.tag;
    if (mark.tag) rows[i].li.setAttribute('aria-current', mark.cls === 'is-now' ? 'step' : 'false'); else rows[i].li.removeAttribute('aria-current');
  });
  return {items: rows.map(r => r.li), paint};
}
// Two audiences on one page: participants (default) and the K-water report (full operating plan).
const VIEWS = {participant: '참가자 안내', report: 'K-water 보고용'};
let viewMode = new URLSearchParams(location.search).get('view') === 'report' ? 'report' : 'participant';
const isReport = () => viewMode === 'report';
const milestones = () => MILESTONES.filter(m => isReport() || !m.report);
function setView(mode) {
  if (mode === viewMode) return;
  viewMode = mode;
  const url = new URL(location.href); url.hash = '';
  if (mode === 'participant') url.searchParams.delete('view'); else url.searchParams.set('view', mode);
  url.searchParams.delete('src');
  history.replaceState(null, '', url);
  render(); window.scrollTo({top: 0});
}
let displayOrder = [];
let navGroups = [];
let openGroup = null;
let leaderboardTotal = null;
function groupedSections() {
  if (!isReport()) {
    const sections = report.participant?.sections || [];
    return sections.length ? [{id: 'guide', title: '대회 안내', sections}] : [];
  }
  const byId = new Map(report.sections.map(section => [section.id, section]));
  const used = new Set();
  const groups = NAV_GROUPS.map(group => ({...group, sections: group.ids.map(id => byId.get(id)).filter(section => section && used.add(section.id))}));
  const rest = report.sections.filter(section => !used.has(section.id));
  if (rest.length) groups.at(-1).sections.push(...rest);
  return groups.filter(group => group.sections.length);
}
const kst = (date, options) => new Intl.DateTimeFormat('ko-KR', {timeZone: 'Asia/Seoul', ...options}).formatToParts(date).reduce((acc, part) => ({...acc, [part.type]: part.value}), {});
function milestoneText(m) {
  const p = kst(new Date(m.at), {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
  return (m.time === false ? `${p.month}/${p.day}` : `${p.month}/${p.day} ${p.hour}:${p.minute}`) + (m.after ? ' 이후' : '');
}
function phaseNow(now = Date.now()) {
  const t = key => new Date(milestone(key).at).getTime();
  if (now < t('apply')) return {label: '공고 예정', cls: 'is-soon'};
  if (now < t('close')) return {label: '모집중', cls: 'is-open'};
  if (now < t('result')) return {label: '심사중', cls: 'is-review'};
  if (now < t('award') + 86400000) return {label: '결과 발표', cls: 'is-result'};
  return {label: '종료', cls: 'is-closed'};
}
const icon = (paths, cls = '') => { const span = el('span', `kw-icon ${cls}`); span.setAttribute('aria-hidden', 'true'); span.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`; return span; };
const ICONS = {
  spark: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chevron: '<path d="m6 15 6-6 6 6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  poster: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  settings: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/><path d="m9.7 2-.5 2.3-1.5.9-2.3-.7-2.3 4 1.8 1.6v1.8L3.1 13l2.3 4 2.3-.7 1.5.9.5 2.3h4.6l.5-2.3 1.5-.9 2.3.7 2.3-4-1.8-1.6V9.6l1.8-1.6-2.3-4-2.3.7-1.5-.9-.5-2.3z" transform="translate(0 1.25)"/>',
};
function webinarBannerView() {
  // OT 띠(2026-11-26)와 같은 구성: Zoom 로고 · 제목 | 일시 · 안내 페이지(/kwater/webinar)로 이동
  const banner = el('a', 'kw-ot-banner'); banner.href = 'webinar'; banner.setAttribute('aria-label', '중간점검 웨비나 12월 4일(금) 19:00 Zoom 참여 안내 보기'); // 상대 주소: /kwater/webinar
  const mark = el('span', 'kw-ot-mark'); mark.setAttribute('aria-hidden', 'true');
  const zoom = el('img'); zoom.src = '/kwater/kwater-ot-zoom.png'; zoom.alt = ''; zoom.width = 128; zoom.height = 128; mark.append(zoom);
  const sep = el('span', 'kw-ot-sep'); sep.setAttribute('aria-hidden', 'true');
  const go = el('span', 'kw-ot-go', 'Zoom 참여하기'); go.setAttribute('aria-hidden', 'true');
  banner.append(mark, el('strong', 'kw-ot-title', '중간점검 웨비나'), sep, el('span', 'kw-ot-when', '12월 4일(금) 19:00'), go);
  return banner;
}
function adminPageLink() {
  const entry = link('', '/kwater/admin/applicants', 'kw-admin-entry');
  entry.setAttribute('aria-label', '관리자 페이지로 이동');
  entry.title = '관리자 페이지로 이동';
  entry.append(icon(ICONS.settings));
  return entry;
}
function topbarView() {
  const toolbar = el('header', 'hero-toolbar kw-topbar kw-gnb is-scrolled');
  const brand = link('', '#main', 'hero-brand');
  const logo = el('img', 'hero-logo kw-topbar-logo'); logo.src = '/kwater/kwater-ci.svg'; logo.alt = 'K-water 한국수자원공사'; logo.width = 445; logo.height = 78;
  brand.append(logo, el('span', 'hero-brand-divider'), el('span', 'hero-brand-text', 'AI Challenge'));
  const actions = el('div', 'hero-actions kw-view-switch'); actions.setAttribute('role', 'group'); actions.setAttribute('aria-label', '화면 선택');
  Object.entries(VIEWS).forEach(([mode, label]) => {
    if (mode === 'report' && viewMode !== 'report') return; // 보고용 버튼 숨김(?view=report 주소로만 진입)
    const b = el('button', 'kw-view-btn', label); b.type = 'button'; b.setAttribute('aria-pressed', String(viewMode === mode));
    b.addEventListener('click', () => setView(mode)); actions.append(b);
  });
  if (actions.childElementCount < 2) actions.hidden = true; // 버튼 하나뿐이면 전환 그룹 자체를 숨김
  toolbar.append(brand, tabsView(), actions, member.topbar(isAdmin() ? adminPageLink() : null));
  // 스크롤하면 헤더 아래에 옅은 그림자(내용 위에 떠 있다는 표시).
  if (!topbarView.wired) { topbarView.wired = true; const onScroll = () => document.querySelector('.kw-gnb')?.classList.toggle('is-raised', window.scrollY > 4); addEventListener('scroll', onScroll, {passive: true}); requestAnimationFrame(onScroll); }
  return toolbar;
}
// 규칙 구역이 공개 전(서버가 sealed로 보냄)이면 「대회 규칙」·「대회 규정 보기」 링크는 동의사항으로 보낸다.
function rulesHash() {
  return report?.participant?.sections?.some(section => section.id === 'rules' && section.sealed) ? 'consent' : 'rules';
}
function syncRulesLinks() {
  document.querySelectorAll('.kw-footer-links a[href="#rules"], .kw-footer-links a[data-rules-link]').forEach(a => { a.dataset.rulesLink = ''; a.setAttribute('href', `#${rulesHash()}`); });
}
function wireAdminLogin() {
  const nav = document.querySelector('.kw-footer-links'); if (!nav) return;
  const entry = nav.querySelector('.kw-admin-login');
  if (isAdmin()) entry?.remove();
  else if (!entry) nav.append(link('운영자 로그인', '/kwater/admin/applicants', 'kw-admin-login'));
}
function sidebarView() {
  const nav = el('nav', 'kw-side-nav'); nav.setAttribute('aria-label', '대회 안내 구역');
  const toggle = el('button', 'kw-side-toggle'); toggle.type = 'button'; toggle.setAttribute('aria-expanded', 'false');
  toggle.append(el('span', 'kw-side-toggle-label', '목차'), el('span', 'kw-side-toggle-current', ''), icon(ICONS.chevron, 'kw-chevron'));
  toggle.addEventListener('click', () => { const open = !nav.classList.contains('is-open'); nav.classList.toggle('is-open', open); toggle.setAttribute('aria-expanded', String(open)); });
  const panel = el('div', 'kw-side-panel');
  navGroups.forEach(group => {
    const box = el('div', 'kw-group'); box.dataset.group = group.id;
    const head = el('button', 'kw-group-head'); head.type = 'button'; head.setAttribute('aria-expanded', 'false');
    const listId = `kw-group-${group.id}`; head.setAttribute('aria-controls', listId);
    head.append(el('span', '', group.title), icon(ICONS.chevron, 'kw-chevron'));
    head.addEventListener('click', () => setOpenGroup(openGroup === group.id ? '' : group.id));
    const list = el('ol', 'kw-steps'); list.id = listId;
    group.sections.forEach(section => {
      const li = el('li', 'kw-step');
      const a = link('', `#${section.id}`, 'kw-step-link');
      a.append(el('span', 'kw-dot'), el('span', 'kw-step-label', NAV_LABELS[section.id] || section.title));
      a.addEventListener('click', () => { toggleAccordion(section.id, true); nav.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); });
      li.append(a); list.append(li);
    });
    box.append(head, list); panel.append(box);
  });
  const extra = el('div', 'kw-side-links');
  const lb = link('', '#leaderboard', 'kw-side-link'); lb.append(el('span', '', '리더보드'), el('span', 'kw-badge kw-lb-count', leaderboardTotal ?? '·'));
  if (pageMode === 'leaderboard') lb.setAttribute('aria-current', 'page');
  extra.append(lb);
  if (!isReport()) { const mine = link('', '#my', 'kw-side-link'); mine.append(el('span', '', '내 참가')); if (MEMBER_ROUTES.includes(pageMode) && pageMode !== 'account') mine.setAttribute('aria-current', 'page'); extra.append(mine); }
  if (isReport()) { const admin = link('', '/kwater/admin', 'kw-side-link'); admin.append(el('span', '', '운영 관리')); extra.append(admin); }
  panel.append(extra);
  nav.append(toggle, panel); return nav;
}
function setOpenGroup(id) {
  openGroup = id;
  document.querySelectorAll('.kw-group').forEach(box => {
    const open = box.dataset.group === id;
    box.classList.toggle('is-open', open);
    box.querySelector('.kw-group-head').setAttribute('aria-expanded', String(open));
  });
}
// 참가자 화면 대회 공식 명칭·부제 (2026-11-19 발주처 메모 반영)
const CONTEST_TITLE = '제5회 대국민 K-water AI 경진대회';
const CONTEST_SUBTITLE = '안전사고 유형 학습 및 위험요인 사전예방 컨설팅 Agent 개발';
function bannerView() {
  const phase = phaseNow();
  const banner = el('section', 'kw-banner'); banner.setAttribute('aria-labelledby', 'kw-banner-title');
  const art = el('div', 'kw-banner-art'); art.setAttribute('aria-hidden', 'true');
  const wave = el('img'); wave.src = '/kwater/kwater-wave-banner.webp'; wave.alt = ''; wave.width = 1600; wave.height = 702; wave.fetchPriority = 'high'; wave.decoding = 'async'; art.append(wave);
  const top = el('div', 'kw-banner-top');
  const chip = el('span', `kw-phase ${phase.cls}`); chip.append(icon(ICONS.spark), el('span', '', phase.label));
  const chips = el('div', 'kw-banner-chips'); chips.append(chip);
  if (isReport()) chips.append(el('span', 'kw-phase is-report', 'K-water 보고용'));
  const tools = el('div', 'kw-banner-tools');
  const poster = link('', '/kwater/kwater-poster.jpg?v=4', 'kw-ghost-btn'); poster.target = '_blank'; poster.rel = 'noopener'; poster.append(icon(ICONS.poster), el('span', '', '포스터'));
  const share = el('button', 'kw-ghost-btn'); share.type = 'button'; share.append(icon(ICONS.share), el('span', '', '공유'));
  share.addEventListener('click', async () => {
    const url = location.href.split('#')[0];
    try { if (navigator.share) { await navigator.share({title: document.title, url}); return; } await navigator.clipboard.writeText(url); share.lastChild.textContent = '링크 복사됨'; }
    catch { share.lastChild.textContent = '복사 실패'; }
    setTimeout(() => { share.lastChild.textContent = '공유'; }, 2000);
  });
  tools.append(poster, share); top.append(chips, tools);
  const copy = el('div', 'kw-banner-copy');
  const title = el('h1', 'kw-banner-title', CONTEST_TITLE); title.id = 'kw-banner-title';
  copy.append(el('p', 'kw-banner-kicker', '2026'), title, el('p', 'kw-banner-sub', CONTEST_SUBTITLE));
  banner.append(art, top, copy); return banner;
}
function orgView() {
  const card = el('section', 'kw-card kw-org'); card.setAttribute('aria-label', '주최·운영');
  const cell = (label, src, alt, name, cls, w, h) => {
    const box = el('div', 'kw-org-cell');
    const img = el('img', `kw-org-logo ${cls}`); img.src = src; img.alt = alt; img.width = w; img.height = h; img.loading = 'lazy';
    const text = el('div', 'kw-org-text'); text.append(el('span', 'kw-org-label', label), el('strong', '', name));
    box.append(img, text); return box;
  };
  card.append(cell('주최', '/kwater/kwater-ci.svg', 'K-water 한국수자원공사', '한국수자원공사', 'is-kwater', 445, 78));
  return card;
}
function statsView() {
  const list = el('dl', 'kw-stats');
  const stat = (label, value, cls = '') => { const box = el('div', `kw-stat ${cls}`); box.append(el('dt', '', label), el('dd', '', value)); list.append(box); return box; };
  stat('상금', '5,000,000원');
  stat('대회 기간', `${milestoneText(milestone('start'))} ~ ${milestoneText(milestone('close'))}`);
  if (isReport()) stat('참가 목표', '1,000명 이상'); else stat('팀 구성', '개인 또는 최대 5인');
  stat('대회 문의', 'cs@illusionists.co.kr');
  stat('최종 시상', milestoneText(milestone('award')));
  return list;
}
function clockView() {
  const card = el('section', 'kw-card kw-clock'); card.setAttribute('aria-label', '현재 시간과 마감까지 남은 시간');
  const head = el('p', 'kw-clock-head'); head.append(icon(ICONS.clock), el('span', '', '현재 시간'));
  const now = el('p', 'kw-clock-now'); const date = el('p', 'kw-clock-date');
  const target = el('p', 'kw-clock-target');
  const boxes = el('div', 'kw-count'); boxes.setAttribute('role', 'timer'); boxes.setAttribute('aria-live', 'off');
  const units = ['일', '시', '분', '초', '1/10'].map(unit => { const box = el('div', 'kw-count-box'); const value = el('strong', '', '00'); box.append(value, el('span', '', unit)); boxes.append(box); return value; });
  const due = el('p', 'kw-clock-due');
  const list = el('ul', 'kw-milestones');
  const list_ = milestones();
  const marks = milestoneRows(list_); list.append(...marks.items);
  card.append(head, now, date, el('hr'), target, boxes, due, el('hr'), list);
  const pad = n => String(n).padStart(2, '0');
  const tick = () => {
    const t = Date.now();
    const p = kst(new Date(t), {year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'});
    now.textContent = `${p.hour}:${p.minute}:${p.second}`;
    date.textContent = `${p.year}.${p.month}.${p.day} (${p.weekday})`;
    const nextIndex = list_.findIndex(m => new Date(m.at).getTime() > t);
    marks.paint(t);
    if (nextIndex === -1) { target.textContent = '대회가 종료되었습니다'; units.forEach(u => { u.textContent = '00'; }); units[4].textContent = '0'; due.textContent = ''; return; }
    const next = list_[nextIndex];
    target.textContent = `${next.label}까지`;
    let left = Math.max(0, new Date(next.at).getTime() - t);
    const d = Math.floor(left / 86400000); left -= d * 86400000;
    const h = Math.floor(left / 3600000); left -= h * 3600000;
    const m = Math.floor(left / 60000); left -= m * 60000;
    const s = Math.floor(left / 1000); left -= s * 1000;
    units[0].textContent = pad(d); units[1].textContent = pad(h); units[2].textContent = pad(m); units[3].textContent = pad(s); units[4].textContent = String(Math.floor(left / 100));
    const dp = kst(new Date(next.at), {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
    due.textContent = next.time === false ? `${dp.month}월 ${dp.day}일${next.after ? ' 이후' : ''}` : `${dp.month}월 ${dp.day}일 ${dp.hour}:${dp.minute} 마감`;
  };
  tick(); clearInterval(clockView.timer); clockView.timer = setInterval(tick, 100);
  return card;
}
// ---------- Leaderboard (#leaderboard) ----------
// 결과 공개 규칙 전환 시각(member-api.mjs BATCH_RELEASE_AT 과 같음): 그 전 제출은 이 시각에 한꺼번에, 그 뒤는 채점이 끝나는 대로.
const LB_BATCH_RELEASE_AT = Date.parse('2026-11-26T13:00:00+09:00');
// Data comes from the scoring pipeline via /api/leaderboard. Private scores arrive only after the reveal.
const LB_PAGE = 50;   // rows per 「더 보기」 step; a search always shows every match
const lbState = {tab: 'public', q: '', shown: LB_PAGE, mine: undefined, findMine: false};
// Small team icons: same team → same icon and colour (picked from the name).
const TEAM_ICONS = [
  '<path d="M12 3s-6 6.5-6 11a6 6 0 0 0 12 0c0-4.5-6-11-6-11z"/>',
  '<path d="M4 15a8 8 0 0 1 16 0M2 15h20v3H2zM12 7V4"/>',
  '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  '<path d="M2 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 14c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>',
  '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  '<path d="M4 7h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>',
  '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 10h4v4h-4zM10 2v4M14 2v4M10 18v4M14 18v4M2 10h4M2 14h4M18 10h4M18 14h4"/>',
  '<path d="M4 22V4M4 4h12l-2 4 2 4H4"/>',
  '<path d="m12 3 9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  '<path d="M12 2 4 6v6c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6z"/>',
];
const TEAM_COLORS = [['#e0f2fe', '#0369a1'], ['#dcfce7', '#15803d'], ['#fef3c7', '#b45309'], ['#ede9fe', '#6d28d9'], ['#fce7f3', '#be185d'], ['#e0e7ff', '#4338ca'], ['#ccfbf1', '#0f766e'], ['#ffedd5', '#c2410c']];
function teamAvatar(name, logo) {
  if (logo) {
    const span = el('span', 'lb-avatar has-logo'); span.setAttribute('aria-hidden', 'true');
    const img = el('img'); img.src = '/kwater/kwater-team-' + logo.slice(5) + '.png'; img.alt = ''; img.width = 36; img.height = 36; img.loading = 'lazy'; // logo = 'team-NN'; literal prefix keeps the /kwater mount rewrite
    span.append(img); return span;
  }
  let h = 0; for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const [bg, fg] = TEAM_COLORS[h % TEAM_COLORS.length];
  const span = el('span', 'lb-avatar'); span.setAttribute('aria-hidden', 'true');
  span.style.setProperty('--av-bg', bg); span.style.setProperty('--av-fg', fg);
  span.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${TEAM_ICONS[(h >>> 4) % TEAM_ICONS.length]}</svg>`;
  return span;
}
const VERIFY_LABELS = {pending: '검증 중', pass: '검증 통과', fail: '제외'};
// Public order and rank come from the server (score, then earliest best submission). Private is ranked here only after the reveal.
function privateRanked(teams) {
  const list = teams.filter(t => typeof t.privateScore === 'number').sort((a, b) => b.privateScore - a.privateScore || a.rank - b.rank);
  let rank = 0;
  return list.map((t, i) => { if (!i || list[i - 1].privateScore !== t.privateScore) rank = i + 1; return {...t, rank}; });
}
const LB_TIMEOUT_MS = 3000;
const LB_REFRESH_MS = 60000;
const lbCache = {data: null};
async function fetchLeaderboard() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LB_TIMEOUT_MS);
  try {
    const response = await fetch('/kwater/api/leaderboard', {cache: 'no-store', signal: ctrl.signal});
    if (!response.ok) throw new Error(String(response.status));
    const data = await response.json();
    if (!Array.isArray(data?.teams)) throw new Error('bad body');
    return data;
  } finally { clearTimeout(timer); }
}
const lbScore = n => n.toFixed(2);
async function leaderboardView(host) {
  clearTimeout(leaderboardView.timer);
  const wrap = el('div', 'bd-wrap lb-wrap');
  const status = el('p', 'lb-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  // First load shows a loading line; refreshes keep the current table until the new answer arrives.
  if (!lbCache.data || !host.querySelector('.lb-wrap')) { host.replaceChildren(wrap); wrap.append(status); status.textContent = '리더보드를 불러오는 중입니다.'; }
  let data = null, stale = false;
  try { data = await fetchLeaderboard(); lbCache.data = data; }
  catch { data = lbCache.data; stale = !!data; }
  if (!host.isConnected) return;
  const typing = document.activeElement?.classList.contains('bd-search-input') && host.contains(document.activeElement) ? document.activeElement.selectionStart : null;
  host.replaceChildren(wrap);
  status.classList.add('sr-only'); // visible only while loading; afterwards it just announces changes
  const retry = label => { const b = el('button', 'lb-retry', label); b.type = 'button'; b.addEventListener('click', () => leaderboardView(host)); return b; };
  if (!data) {
    const box = el('div', 'bd-empty lb-state is-error');
    box.append(el('strong', '', '리더보드를 불러오지 못했습니다.'), el('span', '', '네트워크가 느리거나 서버가 잠시 응답하지 않습니다. 잠시 후 다시 시도해 주세요.'), retry('다시 시도'));
    status.textContent = '리더보드를 불러오지 못했습니다.';
    wrap.replaceChildren(status, box);
    return;
  }
  // Keep the board fresh while it stays open; a failed refresh keeps the last result on screen.
  leaderboardView.timer = setTimeout(() => { if (host.isConnected) leaderboardView(host); }, LB_REFRESH_MS);
  if (!data.privateRevealed && lbState.tab === 'private') lbState.tab = 'public';
  // My team's public name (logged-in members only), for 「내 팀 찾기」 and the row highlight.
  if (lbState.mine === undefined) { try { const r = await fetch('/kwater/api/member/me', {cache: 'no-store'}); lbState.mine = r.ok ? ((await r.json())?.team?.displayName || null) : null; } catch { lbState.mine = null; } }
  if (!host.isConnected) return;
  const time = iso => { const p = kst(new Date(iso), {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}); return `${p.month}/${p.day} ${p.hour}:${p.minute}`; };
  const longTime = iso => { const p = kst(new Date(iso), {month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}); return `${p.month}월 ${p.day}일(${p.weekday}) ${p.hour}:${p.minute}`; };
  const phase = ['before', 'open', 'closed'].includes(data.phase) ? data.phase : 'open';
  // 반영 규칙 안내 한 줄(2026-11-25 정지우). 대기·채점 중 팀 수는 보이지 않는다(PR #166).
  const ruleNote = () => {
    const p = el('p', 'lb-rule');
    p.append('점수는 채점이 끝나는 대로 반영됩니다. 예상 시각은 ', link('내 제출', '#my'), '에서 확인하세요.');
    if (Date.now() < LB_BATCH_RELEASE_AT) p.append(' (11/26 13:00 전 제출은 13:00에 일괄 반영)');
    return p;
  };
  const draw = () => {
    const isPrivate = lbState.tab === 'private';
    const key = isPrivate ? 'privateScore' : 'publicScore';
    const ranked = isPrivate ? privateRanked(data.teams) : data.teams.filter(t => typeof t.publicScore === 'number' && Number.isFinite(t.rank));
    const tied = new Set(ranked.filter((t, i, list) => list.some((o, j) => j !== i && o.rank === t.rank)).map(t => t.rank));
    const q = lbState.q;
    const mineAt = lbState.mine ? ranked.findIndex(t => t.team === lbState.mine) : -1;
    if (!q && lbState.findMine && mineAt >= lbState.shown) lbState.shown = Math.ceil((mineAt + 1) / LB_PAGE) * LB_PAGE;
    const shown = q ? ranked.filter(t => t.team.toLowerCase().includes(q)) : ranked.slice(0, lbState.shown);
    wrap.replaceChildren();
    const head = el('div', 'lb-head');
    const intro = el('div', 'lb-intro');
    intro.append(el('h2', 'lb-title', '리더보드'));
    const counts = el('p', 'lb-counts');
    counts.append(el('strong', '', String(ranked.length)), '팀', el('span', '', `${isPrivate ? 'Private' : 'Public'} 점수 순`));
    intro.append(counts);
    const meta = el('div', 'lb-meta');
    if (!data.privateRevealed) meta.append(el('span', 'lb-tag', 'Private 12/13 마감 후 공개'));
    if (phase === 'closed') meta.append(el('span', 'lb-tag', '제출 마감'));
    if (data.updatedAt) meta.append(el('span', 'lb-updated', `마지막 반영 ${time(data.updatedAt)}`));
    head.append(intro, meta);
    wrap.append(head);
    if (!isPrivate && phase !== 'before') wrap.append(ruleNote());
    wrap.append(status);
    if (stale) {
      const warn = el('div', 'lb-stale');
      warn.append(el('span', '', `최신 순위를 불러오지 못해 ${data.generatedAt ? time(data.generatedAt) : '이전'} 기준 결과를 보여 드립니다.`), retry('다시 불러오기'));
      wrap.append(warn);
    }
    const tools = el('div', 'lb-tools');
    const tabs = el('div', 'bd-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', '점수 종류');
    [['public', 'Public'], ['private', 'Private']].forEach(([id, label]) => {
      const t = el('button', 'bd-tab', label); t.type = 'button'; t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', String(lbState.tab === id));
      if (id === 'private' && !data.privateRevealed) { t.disabled = true; t.title = '12/13 마감 후 공개'; }
      t.id = 'lb-tab-' + id;
      t.setAttribute('aria-controls', 'lb-results');
      t.tabIndex = lbState.tab === id ? 0 : -1;
      t.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const options = Array.from(tabs.querySelectorAll('button:enabled'));
        const next = event.key === 'Home' ? options[0] : event.key === 'End' ? options.at(-1) : options[(options.indexOf(t) + 1) % options.length];
        next.click();
      });
      t.addEventListener('click', () => { lbState.tab = id; lbState.shown = LB_PAGE; lbState.findMine = false; draw(); wrap.querySelector('.bd-tab[aria-selected="true"]')?.focus(); }); tabs.append(t);
    });
    tools.append(tabs);
    if (ranked.length) {
      const form = el('form', 'bd-search'); form.setAttribute('role', 'search');
      const glass = el('span', 'bd-search-icon'); glass.setAttribute('aria-hidden', 'true');
      glass.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
      const input = el('input', 'bd-search-input'); input.type = 'search'; input.placeholder = '팀 이름 검색'; input.value = lbState.raw ?? ''; input.setAttribute('aria-label', '팀 이름 검색');
      const search = event => {
        if (event.isComposing || !input.isConnected || input.value === lbState.raw) return;
        lbState.raw = input.value;
        lbState.q = input.value.trim().toLowerCase();
        const pos = input.selectionStart;
        draw();
        const box = wrap.querySelector('.bd-search-input');
        box.focus();
        box.setSelectionRange(pos, pos);
      };
      input.addEventListener('input', search);
      input.addEventListener('compositionend', search);
      form.addEventListener('submit', e => e.preventDefault());
      form.append(glass, input); tools.append(form);
      if (mineAt >= 0) {
        const find = el('button', 'lb-find-mine', `내 팀 찾기 · #${ranked[mineAt].rank}`); find.type = 'button';
        find.addEventListener('click', () => {
          lbState.findMine = true; lbState.q = ''; lbState.raw = ''; draw();
          const row = wrap.querySelector('tr.is-mine'); if (row) { row.scrollIntoView({block: 'center'}); row.querySelector('th, td')?.focus?.(); }
        });
        tools.append(find);
      }
    }
    const panel = el('div', 'lb-results');
    panel.id = 'lb-results';
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', 'lb-tab-' + lbState.tab);
    wrap.append(tools, panel);
    if (!ranked.length) {
      const box = el('div', 'bd-empty lb-state');
      if (phase === 'before') box.append(el('strong', '', '아직 제출 기간 전입니다.'), el('span', '', `제출은 ${data.submitOpen ? longTime(data.submitOpen) : '대회 시작'}부터 할 수 있습니다. Public 점수는 채점이 끝나는 대로 이곳에 순위로 반영됩니다.`));
      else if (phase === 'closed') box.append(el('strong', '', '제출이 마감되었습니다.'), el('span', '', '채점된 제출이 없습니다.'));
      else box.append(el('strong', '', '아직 공개된 점수가 없습니다.'), el('span', '', '첫 제출의 채점이 끝나면 이곳에 순위가 표시됩니다.'));
      panel.append(box);
      status.textContent = box.firstChild.textContent;
      return;
    }
    status.textContent = q ? (shown.length ? `검색 결과 ${shown.length}팀` : '검색한 팀이 없습니다.') : '';
    if (!shown.length) { panel.append(el('div', 'bd-empty lb-state', '검색한 팀이 없습니다.')); return; }
    const region = el('div', 'lb-region'); region.tabIndex = 0; region.setAttribute('role', 'region'); region.setAttribute('aria-label', '리더보드 순위표');
    const table = el('table', 'lb-table');
    const caption = el('caption', 'sr-only', `${isPrivate ? 'Private' : 'Public'} 점수 순위표. 순위는 반올림하지 않은 점수로 매기고, 완전히 같으면 그 점수를 먼저 제출한 팀이 앞섭니다.`);
    const cols = [['순위', 'c-rank'], ['팀', 'c-team'], ['제출', 'c-subs'], ['마지막 제출', 'c-last']];
    if (isPrivate) cols.push(['코드 검증', 'c-verify']);
    cols.push(['점수', 'c-score']);
    const thead = el('thead'); const hr = el('tr'); cols.forEach(([label, c]) => { const th = el('th', c, label); th.scope = 'col'; hr.append(th); }); thead.append(hr);
    const tbody = el('tbody');
    for (const t of shown) {
      const tr = el('tr', [t.rank <= 3 ? `is-top is-top-${t.rank}` : '', t.team === lbState.mine ? 'is-mine' : ''].filter(Boolean).join(' '));
      const rank = el('th', 'c-rank'); rank.scope = 'row'; rank.append(el('span', 'lb-rank', `#${t.rank}`));
      if (tied.has(t.rank)) rank.append(el('span', 'lb-tie', '공동'));
      if (tr.classList.contains('is-mine')) rank.tabIndex = -1;
      const team = el('td', 'c-team');
      const who = el('div', 'lb-who');
      const identity = el('div', 'lb-identity');
      identity.append(el('strong', '', t.team), el('span', 'lb-members', `${t.members ?? 1}명`));
      if (t.team === lbState.mine) identity.append(el('span', 'lb-mine-label', '내 팀'));
      who.append(teamAvatar(t.team, t.logo), identity);
      team.append(who);
      const compact = el('div', 'lb-details');
      compact.append(el('span', '', `제출 ${t.submissions ?? 0}회`), el('span', '', `마지막 제출 ${t.lastSubmittedAt ? time(t.lastSubmittedAt) : '-'}`));
      if (isPrivate) compact.append(el('span', '', VERIFY_LABELS[t.verification] || '코드 검증 -'));
      team.append(compact);
      tr.append(rank, team, el('td', 'c-subs', String(t.submissions ?? 0)), el('td', 'c-last', t.lastSubmittedAt ? time(t.lastSubmittedAt) : '-'));
      if (isPrivate) { const v = el('td', 'c-verify'); if (t.verification) v.append(el('span', `lb-verify is-${t.verification}`, VERIFY_LABELS[t.verification])); else v.textContent = '-'; tr.append(v); }
      const score = el('td', 'c-score', lbScore(t[key])); score.title = String(t[key]);
      if (!isPrivate && t.judgePending) { score.append(el('span', 'lb-pending', 'LLM 평가 반영 전')); score.title += ' (LLM 평가 30점 반영 전, 정량 70점만)'; }
      tr.append(score);
      tbody.append(tr);
    }
    table.append(caption, thead, tbody); region.append(table); panel.append(region);
    if (!q && shown.length < ranked.length) {
      const more = el('button', 'lb-more', `더 보기 (${Math.min(LB_PAGE, ranked.length - shown.length)}팀 더 · ${shown.length}/${ranked.length})`); more.type = 'button';
      more.addEventListener('click', () => { const y = window.scrollY; const firstNew = lbState.shown; lbState.shown += LB_PAGE; draw(); const cell = wrap.querySelectorAll('tbody tr')[firstNew]?.querySelector('th'); if (cell) { cell.tabIndex = -1; cell.focus({preventScroll: true}); } window.scrollTo(0, y); });
      panel.append(more);
    }
    panel.append(el('p', 'lb-note', isPrivate
      ? '최종 순위는 상위팀 코드 검증 뒤 확정됩니다.'
      : '팀별 최고 점수 · 순위는 반올림 전 점수로 매기고, 같으면 먼저 제출한 팀이 앞섭니다.'));
  };
  draw();
  if (typing !== null) { const box = wrap.querySelector('.bd-search-input'); if (box) { box.focus(); box.setSelectionRange(typing, typing); } }
}
async function loadLeaderboardCount() {
  try {
    const response = await fetch('/kwater/api/leaderboard', {cache: 'no-store'});
    if (!response.ok) return;
    leaderboardTotal = (await response.json()).teams.filter(t => typeof t.publicScore === 'number').length;
    document.querySelectorAll('.kw-lb-count').forEach(node => { node.textContent = String(leaderboardTotal); if (node.classList.contains('kw-gnb-count')) node.setAttribute('aria-label', `${leaderboardTotal}팀`); });
  } catch {}
}
// Collapsible section cards (closed by default); the sidebar and #hash links open the target card.
const ACC_ICONS = {
  overview: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  evaluation: '<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
  rules: '<path d="M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8z"/>',
  schedule: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  prizes: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  'core-data': '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
  'output-spec': '<path d="m8 6-6 6 6 6M16 6l6 6-6 6"/>',
  submission: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  consent: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  faq: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  decisions: '<path d="M4 22V4M4 4h12l-2 4 2 4H4"/>',
  challenge: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  'model-scoring': '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  participation: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  operations: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  resources: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  followup: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  notice: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
};
const ACC_SUMMARY = {
  evaluation: 'Public 33.3% · Private 33.3% · 2차 정성평가 33.3% (각 100점, 총 300점)',
  schedule: '2026.11.20 ~ 2026.12.18',
  prizes: '총 상금: 5,000,000원',
};
// 공개 시각 전 구역(서버가 sealed로 보냄): 펼치지 않고 공개 일시만 보여 준다.
function revealDate(at, short = false) {
  const p = kst(new Date(at), {month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
  return short ? `${p.month}/${p.day} 공개` : `${p.month}월 ${p.day}일(${p.weekday}) ${p.hour}:${p.minute}`;
}
function sealedAccordionView(section) {
  const card = el('section', 'kw-acc is-sealed'); card.id = section.id; card.dataset.section = section.id;
  const heading = el('h2', 'kw-acc-heading');
  const head = el('div', 'kw-acc-head');
  const titleRow = el('span', 'kw-acc-title-row');
  titleRow.append(icon(ACC_ICONS[section.id] || ACC_ICONS.overview, 'kw-acc-icon'), el('span', 'kw-acc-title', NAV_LABELS[section.id] || section.title));
  const text = el('span', 'kw-acc-text'); text.append(titleRow, el('span', 'kw-acc-summary', `대회 시작일 ${revealDate(section.revealAt)}에 공개합니다`));
  const pill = el('span', 'kw-seal-pill'); pill.append(icon(ICONS.lock, 'kw-seal-lock'), el('span', '', revealDate(section.revealAt, true)));
  head.append(text, pill); heading.append(head); card.append(heading);
  return card;
}
function accordionView(section) {
  if (section.sealed) return sealedAccordionView(section);
  const card = el('section', 'kw-acc'); card.id = section.id; card.dataset.section = section.id;
  const heading = el('h2', 'kw-acc-heading');
  const button = el('button', 'kw-acc-head'); button.type = 'button'; button.setAttribute('aria-expanded', 'false');
  const bodyId = `acc-body-${section.id}`; button.setAttribute('aria-controls', bodyId);
  const titleRow = el('span', 'kw-acc-title-row');
  titleRow.append(icon(ACC_ICONS[section.id] || ACC_ICONS.overview, 'kw-acc-icon'), el('span', 'kw-acc-title', NAV_LABELS[section.id] || section.title));
  const text = el('span', 'kw-acc-text'); text.append(titleRow);
  const summary = report.summaries?.[section.id] ?? ACC_SUMMARY[section.id]; if (summary) text.append(el('span', 'kw-acc-summary', summary));
  button.append(text, icon(ICONS.chevron, 'kw-chevron kw-acc-chevron'));
  button.addEventListener('click', () => toggleAccordion(section.id));
  heading.append(button);
  const body = el('div', 'kw-acc-body'); body.id = bodyId; body.hidden = true;
  const inner = sectionView(section); inner.removeAttribute('id'); body.append(inner);
  card.append(heading, body);
  return card;
}
// 운영사 공지사항(2026-11-26 요청): 대회 안내 맨 앞 「00」 칸. 공지는 운영자가 로그인한 화면에서 이 칸에 직접 올린다.
let notices = null;
const noticeDate = at => { const p = kst(new Date(at), {year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}); return `${p.year}.${p.month}.${p.day} ${p.hour}:${p.minute}`; };
async function loadNotices() {
  try { const r = await fetch('/kwater/api/notices', {cache: 'no-store'}); notices = r.ok ? (await r.json()).notices || [] : notices || []; }
  catch { notices = notices || []; }
  const card = document.getElementById('notice');
  if (card) card.replaceWith(noticeView(card.classList.contains('is-open') || null));
}
function noticeItemView(notice, admin, onEdit) {
  const item = el('article', `kw-notice${notice.pinned ? ' is-pinned' : ''}`);
  const head = el('div', 'kw-notice-head');
  if (notice.pinned) head.append(el('span', 'kw-notice-pin', '고정'));
  head.append(el('h3', 'kw-notice-title', notice.title));
  const time = el('time', 'kw-notice-date', noticeDate(notice.createdAt)); time.dateTime = notice.createdAt; head.append(time);
  item.append(head);
  if (notice.body) item.append(el('p', 'kw-notice-body', notice.body));
  const go = notice.link && resourceLink({name: '바로가기', url: notice.link});
  if (go && go.origin === location.origin && /\.mp4$/i.test(go.pathname)) {
    const video = el('video', 'kw-notice-video');
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.setAttribute('aria-label', notice.title);
    video.poster = '/kwater/kwater-ot-poster.png';
    video.src = go.href;
    item.append(video);
  } else if (go) {
    go.classList.add('kw-notice-link');
    item.append(go);
  }
  if (admin) {
    const tools = el('div', 'kw-notice-tools');
    const edit = el('button', 'kw-notice-btn', '고치기'); edit.type = 'button'; edit.addEventListener('click', () => onEdit(notice));
    const del = el('button', 'kw-notice-btn is-ghost', '지우기'); del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm(`「${notice.title}」 공지를 지울까요?`)) return;
      del.disabled = true;
      const r = await fetch(`/kwater/api/notices/${notice.id}/delete`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({csrf: adminSession.csrf})}).catch(() => null);
      if (!r?.ok) { del.disabled = false; alert((await r?.json().catch(() => null))?.error || '지우지 못했습니다. 잠시 후 다시 시도해 주세요.'); return; }
      loadNotices();
    });
    tools.append(edit, del); item.append(tools);
  }
  return item;
}
function noticeFormView() {
  const form = el('form', 'kw-notice-form'); form.noValidate = true;
  form.append(el('p', 'kw-notice-form-title', '공지 올리기'));
  const field = (label, input) => { const box = el('label', 'kw-notice-field'); box.append(el('span', '', label), input); form.append(box); return input; };
  const title = field('제목', el('input')); title.maxLength = 100; title.required = true;
  const body = field('내용', el('textarea')); body.rows = 5; body.maxLength = 4000;
  const url = field('링크(선택, 녹화본 주소 등)', el('input')); url.type = 'url'; url.placeholder = 'https://'; url.maxLength = 500;
  const pinBox = el('label', 'kw-notice-check'); const pinned = el('input'); pinned.type = 'checkbox'; pinBox.append(pinned, el('span', '', '맨 위에 고정')); form.append(pinBox);
  const error = el('p', 'kw-notice-error'); error.setAttribute('role', 'alert'); error.hidden = true;
  const actions = el('div', 'kw-notice-actions');
  const submit = el('button', 'kw-notice-btn is-primary', '공지 올리기'); submit.type = 'submit';
  const cancel = el('button', 'kw-notice-btn is-ghost', '고치기 취소'); cancel.type = 'button'; cancel.hidden = true;
  actions.append(submit, cancel); form.append(error, actions);
  let editing = null;
  const reset = () => { editing = null; form.reset(); submit.textContent = '공지 올리기'; cancel.hidden = true; form.firstChild.textContent = '공지 올리기'; };
  cancel.addEventListener('click', reset);
  form.addEventListener('submit', async event => {
    event.preventDefault(); error.hidden = true;
    if (!title.value.trim()) { error.textContent = '제목을 입력해 주세요.'; error.hidden = false; title.focus(); return; }
    submit.disabled = true;
    const r = await fetch(editing ? `/kwater/api/notices/${editing}` : '/kwater/api/notices', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({csrf: adminSession.csrf, title: title.value, body: body.value, link: url.value, pinned: pinned.checked})}).catch(() => null);
    submit.disabled = false;
    if (!r?.ok) { error.textContent = (await r?.json().catch(() => null))?.error || '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'; error.hidden = false; return; }
    reset(); loadNotices();
  });
  form.edit = notice => {
    editing = notice.id; title.value = notice.title; body.value = notice.body || ''; url.value = notice.link || ''; pinned.checked = notice.pinned === true;
    submit.textContent = '고친 내용 저장'; cancel.hidden = false; form.firstChild.textContent = '공지 고치기'; title.focus();
  };
  return form;
}
function noticeView(open = null) {
  const list = notices || [];
  const card = el('section', 'kw-acc-notice'); card.id = 'notice'; card.dataset.section = 'notice';
  card.classList.add('kw-acc');
  const heading = el('h2', 'kw-acc-heading');
  const toggle = el('button', 'kw-acc-head'); toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'acc-body-notice');
  const titleRow = el('span', 'kw-acc-title-row');
  titleRow.append(icon(ACC_ICONS.notice, 'kw-acc-icon'), el('span', 'kw-acc-title', '공지사항'));
  toggle.append(titleRow, icon(ICONS.chevron, 'kw-chevron kw-acc-chevron'));
  toggle.addEventListener('click', () => toggleAccordion('notice'));
  heading.append(toggle);
  const body = el('div', 'kw-acc-body'); body.id = 'acc-body-notice';
  const form = isAdmin() ? noticeFormView() : null;
  const content = el('div', 'kw-notice-content');
  if (list.length) {
    const items = el('ul', 'kw-notice-list');
    const columns = el('div', 'kw-notice-columns');
    columns.setAttribute('aria-hidden', 'true');
    columns.append(el('span', '', '제목'), el('span', '', '등록일'));
    const board = el('div', 'kw-notice-board'); board.append(columns, items);
    const showPage = (page, offset) => {
      content.replaceChildren(page);
      if (offset && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        page.animate([{transform: `translateX(${offset}px)`, opacity: .3}, {transform: 'translateX(0)', opacity: 1}], {duration: 180, easing: 'ease-out'});
      }
    };
    for (const notice of list) {
      const entry = el('li');
      const row = el('button', 'kw-notice-row'); row.type = 'button';
      const title = el('span', 'kw-notice-row-title');
      if (notice.pinned) title.append(el('span', 'kw-notice-pin', '고정'));
      title.append(el('span', 'kw-notice-title', notice.title));
      const date = el('time', 'kw-notice-date', noticeDate(notice.createdAt).split(' ')[0]);
      date.dateTime = notice.createdAt;
      row.append(title, date);
      row.addEventListener('click', () => {
        const back = el('button', 'kw-notice-btn', '목록으로'); back.type = 'button';
        back.addEventListener('click', () => { showPage(board, -24); row.focus({preventScroll: true}); });
        const detail = noticeItemView(notice, Boolean(form), n => form?.edit(n));
        const detailHeading = detail.querySelector('h3');
        detailHeading.tabIndex = -1;
        const page = el('div'); page.append(back, detail);
        showPage(page, 24);
        detailHeading.focus();
      });
      entry.append(row); items.append(entry);
    }
    showPage(board);
  } else {
    const status = el('p', 'kw-notice-empty', notices === null ? '공지를 불러오는 중입니다.' : '아직 등록된 공지가 없습니다.');
    status.setAttribute('role', 'status'); content.append(status);
  }
  body.append(content);
  if (form) body.append(form);
  card.append(heading, body);
  const isOpen = open ?? (location.hash === '#notice' || list.length > 0 || Boolean(form));
  card.classList.toggle('is-open', isOpen);
  toggle.setAttribute('aria-expanded', String(isOpen));
  body.hidden = !isOpen;
  return card;
}
function toggleAccordion(id, open) {
  const card = document.getElementById(id); if (!card?.classList.contains('kw-acc') || card.classList.contains('is-sealed')) return;
  const next = open ?? !card.classList.contains('is-open');
  card.classList.toggle('is-open', next);
  card.querySelector('.kw-acc-head').setAttribute('aria-expanded', String(next));
  card.querySelector('.kw-acc-body').hidden = !next;
}
// ---------- Page frame: full-width water hero (copy · facts · 참가 패널) → sticky tabs → main + right rail ----------
function heroBandView() {
  const hero = el('section', 'kw-hero'); hero.setAttribute('aria-labelledby', 'kw-banner-title');
  const art = el('div', 'kw-hero-art'); art.setAttribute('aria-hidden', 'true');
  const wave = el('img'); wave.src = '/kwater/kwater-wave-banner.webp'; wave.alt = ''; wave.width = 1600; wave.height = 702; wave.fetchPriority = 'high'; wave.decoding = 'async'; art.append(wave);
  const inner = el('div', 'kw-hero-inner');
  const copy = el('div', 'kw-hero-copy');
  const meta = el('div', 'kw-hero-meta');
  if (isReport()) meta.append(el('span', 'kw-hero-phase is-report', 'K-water 보고용'));
  meta.append(el('span', 'kw-hero-edition', '2026'));
  const title = el('h1', 'kw-hero-title', CONTEST_TITLE); title.id = 'kw-banner-title';
  const facts = el('dl', 'kw-facts');
  // value 가 배열이면 조각마다 줄바꿈 없이 묶어, 좁은 화면에서도 날짜와 시각이 갈라지지 않게 한다.
  const fact = (label, value) => { const box = el('div', 'kw-fact'); const dd = el('dd'); [].concat(value).forEach((part, i) => { if (i) dd.append(' '); dd.append(Array.isArray(value) ? el('span', 'kw-nb', part) : part); }); box.append(el('dt', '', label), dd); facts.append(box); };
  fact('총 상금', '500만 원');
  fact('대회 기간', [`${milestoneText(milestone('start'))} ~`, milestoneText(milestone('close'))]);
  fact(isReport() ? '참가 목표' : '참가 형태', isReport() ? '1,000명 이상' : '개인 또는 최대 5인 팀');
  fact('주최', '한국수자원공사(K-water연구원)');
  const tools = el('div', 'kw-hero-tools');
  const poster = link('', POSTER_SRC, 'kw-hero-tool'); poster.target = '_blank'; poster.rel = 'noopener'; poster.append(icon(ICONS.poster), el('span', '', '포스터'));
  poster.addEventListener('click', event => { if (event.ctrlKey || event.metaKey || event.shiftKey) return; event.preventDefault(); openPosterPopup(); });
  const share = el('button', 'kw-hero-tool'); share.type = 'button'; share.append(icon(ICONS.share), el('span', '', '링크 공유'));
  share.addEventListener('click', async () => {
    const url = location.href.split('#')[0];
    try { if (navigator.share) { await navigator.share({title: document.title, url}); return; } await navigator.clipboard.writeText(url); share.lastChild.textContent = '링크 복사됨'; }
    catch { share.lastChild.textContent = '복사 실패'; }
    setTimeout(() => { share.lastChild.textContent = '링크 공유'; }, 2000);
  });
  tools.append(poster, share);
  copy.append(meta, title, el('p', 'kw-hero-sub', CONTEST_SUBTITLE), facts, tools);
  inner.append(copy, joinPanelView());
  hero.append(art, inner); return hero;
}
// 참가 패널: 다음 일정까지 남은 시간 + 참가 상태·버튼(member.cta의 띠를 그대로 씀).
function joinPanelView() {
  const panel = el('aside', 'kw-join'); panel.setAttribute('aria-label', '참가 안내');
  const head = el('p', 'kw-join-head');
  const timer = el('div', 'kw-join-timer'); timer.setAttribute('role', 'timer'); timer.setAttribute('aria-live', 'off');
  const units = ['일', '시간', '분', '초'].map(unit => { const box = el('div', 'kw-join-unit'); const value = el('strong', '', '00'); box.append(value, el('span', '', unit)); timer.append(box); return value; });
  const due = el('p', 'kw-join-due');
  // 현재까지 참가 접수된 팀(1인 팀 포함) 수 (2026-11-20 발주처 메모)
  const entries = el('p', 'kw-join-entries'); entries.hidden = true;
  const row = el('div', 'kw-join-row'); row.append(due, entries);
  panel.append(head, timer, row);
  // 보고 화면은 발주처 검토용 샘플 숫자, 참가자 화면은 실제 집계.
  const sample = isReport();
  const counted = sample ? Promise.resolve({people: 120}) : fetch('/kwater/api/member/stats', {cache: 'no-store'}).then(r => (r.ok ? r.json() : null));
  counted.then(stats => {
    if (!stats || !Number.isSafeInteger(stats.people)) return;
    entries.append(icon(ICONS.users), el('strong', '', `${stats.people.toLocaleString('ko-KR')}명`), el('span', '', ' 참가 중'));
    if (sample) entries.append(el('span', 'kw-join-sample', '샘플'));
    entries.hidden = false;
  }).catch(() => {});
  if (!isReport()) panel.append(member.cta());
  const list = milestones(); const pad = n => String(n).padStart(2, '0');
  const tick = () => {
    const t = Date.now();
    const next = list.find(m => new Date(m.at).getTime() > t);
    if (!next) { head.textContent = '대회가 종료되었습니다'; units.forEach(u => { u.textContent = '00'; }); due.textContent = ''; return; }
    head.textContent = `${next.label}까지`;
    let left = Math.max(0, new Date(next.at).getTime() - t);
    const parts = [86400000, 3600000, 60000, 1000].map(size => { const v = Math.floor(left / size); left -= v * size; return v; });
    parts.forEach((v, i) => { units[i].textContent = pad(v); });
    const dp = kst(new Date(next.at), {month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
    due.textContent = next.time === false ? `${dp.month}월 ${dp.day}일(${dp.weekday})${next.after ? ' 이후' : ''}` : `${dp.month}월 ${dp.day}일(${dp.weekday}) ${dp.hour}:${dp.minute}`;
  };
  tick(); clearInterval(joinPanelView.timer); joinPanelView.timer = setInterval(tick, 1000);
  return panel;
}
function tabsView() {
  const nav = el('nav', 'kw-gnb-tabs'); nav.setAttribute('aria-label', '대회 메뉴');
  const inner = el('div', 'kw-gnb-tabs-inner');
  const tab = (label, href, current, badgeCls) => {
    const a = link('', href, 'kw-gnb-tab'); a.append(el('span', '', label));
    if (badgeCls) { const count = el('span', `kw-gnb-count ${badgeCls}`, leaderboardTotal ?? '·'); count.setAttribute('aria-label', `${leaderboardTotal ?? 0}팀`); a.append(count); }
    if (current) a.setAttribute('aria-current', 'page');
    inner.append(a);
  };
  tab('대회 안내', '#main', !pageMode);
  tab('리더보드', '#leaderboard', pageMode === 'leaderboard', 'kw-lb-count');
  if (!isReport()) tab('내 참가', '#my', MEMBER_ROUTES.includes(pageMode) && pageMode !== 'account');
  if (isReport()) tab('운영 관리', '/kwater/admin', false);
  nav.append(inner); return nav;
}
// 오른쪽 열: 안내 목차(글자 목록, 스크롤 위치 표시) + 주요 일정.
function railView() {
  const rail = el('aside', 'kw-rail');
  if (!pageMode) {
    const nav = el('nav', 'kw-side-nav kw-toc'); nav.setAttribute('aria-label', '대회 안내 목차');
    navGroups.forEach((group, index) => {
      nav.append(el('p', 'kw-toc-title', group.title));
      const list = el('ol', 'kw-toc-list');
      if (index === 0) { const li = el('li'); const a = link('공지사항', '#notice', 'kw-step-link'); a.addEventListener('click', () => toggleAccordion('notice', true)); li.append(a); list.append(li); }
      group.sections.forEach(section => {
        const li = el('li'); const a = link(NAV_LABELS[section.id] || section.title, `#${section.id}`, 'kw-step-link');
        if (section.sealed) { a.append(icon(ICONS.lock, 'kw-toc-lock')); a.setAttribute('aria-label', `${a.textContent} (${revealDate(section.revealAt, true)})`); }
        a.addEventListener('click', () => toggleAccordion(section.id, true));
        li.append(a); list.append(li);
      });
      nav.append(list);
    });
    rail.append(nav);
  }
  const plan = el('section', 'kw-plan'); plan.setAttribute('aria-label', '주요 일정');
  plan.append(el('p', 'kw-toc-title', '주요 일정'));
  const list = el('ol', 'kw-plan-list');
  const marks = milestoneRows(milestones()); list.append(...marks.items); marks.paint(Date.now());
  const timer = setInterval(() => { if (!list.isConnected) { clearInterval(timer); return; } marks.paint(Date.now()); }, 30000);
  plan.append(list); rail.append(plan);
  return rail;
}
function render() {
  root.replaceChildren();
  navGroups = groupedSections();
  displayOrder = navGroups.flatMap(group => group.sections);
  document.body.classList.add('kw-page');
  pageMode = pageOf(decodedHash());
  const layout = el('div', 'kw-layout kw-shell');
  const main = el('div', 'kw-main');
  if (pageMode) {
    const host = el('div', 'kw-board-host'); host.id = 'kw-page-host';
    if (!MEMBER_ROUTES.includes(pageMode)) leaderboardView(host); // member routes: syncDrawer renders the member screen
    main.append(host);
  } else {
    const sections = el('div', 'report-sections kw-sections');
    sections.append(noticeView());
    displayOrder.forEach(section => sections.append(accordionView(section)));
    main.append(sections);
  }
  layout.append(main, railView());
  root.append(webinarBannerView(), topbarView(), heroBandView(), layout);
  wireAdminLogin();
  setOpenGroup(pageMode ? '' : navGroups[0]?.id || '');
  requestAnimationFrame(() => { syncDrawer(); updateNavStickiness(); });
  loadLeaderboardCount();
  if (!pageMode) loadNotices();
  syncRulesLinks();
  member.ready();
}
function updateNavStickiness() {
  const nav = document.querySelector('.kw-side-nav');
  if (!nav) return;
  const sections = [...document.querySelectorAll('.kw-sections > section.kw-acc')];
  const current = sections.filter(section => section.getBoundingClientRect().top <= 200).at(-1) || sections[0];
  nav.querySelectorAll('.kw-step-link').forEach(a => {
    if (current && a.hash === `#${current.id}`) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  });
  const group = navGroups.find(g => g.sections.some(section => section.id === current?.id));
  if (group && group.id !== nav.dataset.currentGroup) { nav.dataset.currentGroup = group.id; setOpenGroup(group.id); }
  const label = current ? (NAV_LABELS[current.id] || report.sections.find(s => s.id === current.id)?.title || '') : '';
  const currentLabel = nav.querySelector('.kw-side-toggle-current'); if (currentLabel) currentLabel.textContent = label;
}
function updateWaveMotion() {
  const wave = root.querySelector('.hero-wave');
  const media = wave?.querySelector('.hero-wave-media');
  if (!media) return;
  let scale = 1;
  if (!reducedMotion?.matches) {
    const rect = wave.getBoundingClientRect();
    const progress = Math.max(0, Math.min(1, (window.innerHeight - rect.top) / (window.innerHeight + rect.height)));
    scale += progress * 0.04;
  }
  media.style.setProperty('--wave-scale', String(scale));
}
function queueViewportUpdate() {
  if (viewportFrame) return;
  viewportFrame = requestAnimationFrame(() => {
    viewportFrame = 0; updateNavStickiness(); updateWaveMotion();
  });
}
window.addEventListener('scroll', queueViewportUpdate, {passive: true});
window.addEventListener('resize', queueViewportUpdate);
reducedMotion?.addEventListener('change', queueViewportUpdate);
async function load() {
  try {
    const response = await fetch('/kwater/api/report', {headers: {Accept: 'application/json'}});
    if (!response.ok) throw new Error('대회 안내를 불러오지 못했습니다.');
    const document = await response.json();
    mandatoryRequirements = document.requirements || {};
    report = {...document, sections: document.sections.map(section => ({...section, items: section.items.map(reportItem)}))};
    // Load the hero glyph subsets before first paint so the title does not swap fonts on screen.
    try {
      const sample = 'AI 경진대회 운영계획 2026 현장사진 기반 위험요인·예방조치 본선 시작까지 일정 보기 한국수자원공사 Challenge';
      await Promise.race([
        Promise.all(['800', '700', '500'].map(weight => window.document.fonts.load(`${weight} 40px "Pretendard Variable"`, sample))),
        new Promise(resolve => setTimeout(resolve, 1200)),
      ]);
    } catch {}
    adminSession = await fetch('/kwater/api/session', {cache: 'no-store'}).then(res => res.ok ? res.json() : null).catch(() => null);
    render();
    // 포스터는 대회 안내 첫 화면에서, 로그인하지 않은 첫 방문에만 띄운다(헤더의 「포스터」 버튼은 언제든).
    if (viewMode === 'participant' && !isAdmin() && !pageMode && !posterHiddenToday()) {
      let seen = false; try { seen = localStorage.getItem('kw-poster-seen-v1') === '1'; } catch {}
      if (!seen) member.ready().then(me => { if (!me?.authenticated && !pageMode) { try { localStorage.setItem('kw-poster-seen-v1', '1'); } catch {} openPosterPopup(); } }).catch(() => {});
    }
    // 공개 전 미리보기 허용 회원: 위쪽 띠, 공개 시각에 다시 불러와 띠를 뗀다.
    if (report.preview) {
      window.document.querySelector('.kw-preview-bar')?.remove();   // 이 함수 안의 document 는 받은 보고서라 window.document 로
      const at = kst(new Date(report.preview.until), {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
      const bar = el('div', 'kw-preview-bar', `공개 전 미리보기 · ${at.month}/${at.day} ${at.hour}:${at.minute} 공개 · 미리보기 제출은 횟수·리더보드에 반영되지 않습니다`); bar.setAttribute('role', 'status');
      window.document.body.prepend(bar);
      const left = Date.parse(report.preview.until) - Date.now();
      if (left > 0 && left < 2 ** 31) setTimeout(() => location.reload(), left + Math.random() * 30000);
    }
    // 공개 시각이 되면 다시 불러와 잠긴 구역을 연다(접속이 한꺼번에 몰리지 않게 최대 30초 흩뜨림).
    const untilReveal = report.reveal ? Date.parse(report.reveal.at) - Date.now() : -1;
    if (untilReveal > 0 && untilReveal < 2 ** 31) setTimeout(() => location.reload(), untilReveal + Math.random() * 30000);
  } catch {
    const box = el('div', 'container loading'); box.setAttribute('role', 'alert');
    box.append(el('h1', 'error-title', '대회 안내를 불러오지 못했습니다.'), el('p', '', '연결 상태를 확인하고 다시 시도해 주세요.'));
    const button = el('button', 'button primary', '다시 불러오기'); button.onclick = load; box.append(button); root.replaceChildren(box);
  }
}
// 참가자 배포 파일: 로그인·참가 신청 전이면 다운로드 대신 안내 화면으로.
document.addEventListener('click', event => {
  const a = event.target.closest?.('a[data-member-file]'); if (!a) return;
  const me = member.state.me;
  if (!me?.authenticated) { event.preventDefault(); member.openAuth('login'); return; }
  if (!me.application) { event.preventDefault(); location.hash = '#my'; }
});
window.addEventListener('hashchange', () => { if (report) syncDrawer(); });
window.addEventListener('popstate', () => { if (report) syncDrawer(); });
load();
