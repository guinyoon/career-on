// Opportunity fact extraction contract and evaluation scorer (P4-A, REQ-AI-004/006/007/013/016).
// The model only proposes facts. Code decides: output must parse into the strict format below, and a
// "confirmed" fact must carry a single-sentence quote that appears verbatim in the text actually sent.
// Anything else is downgraded to unknown ("판단 보류"), never filled in.
import {redactPersonalData} from '../ai-hub-guard.mjs';
import {estimateTokens, AIHUB_LIMITS} from '../ai-hub.mjs';

export const EXTRACTION_FIELDS = Object.freeze(['title', 'organizer', 'deadline', 'eligibility', 'fee', 'prize']);
export const EXTRACTION_RULES_VERSION = 'opportunity-extraction-rules-v2';
export const EXTRACTION_MAX_TOKENS = 500;
const fieldSet = new Set(EXTRACTION_FIELDS);
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/u.test(v);
const nfc = v => v.normalize('NFC').replace(/\r\n?/gu, '\n');
const isoDeadline = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/u;

// Paragraphs that usually carry the six fields (REQ-AI-004: send only relevant paragraphs).
const relevant = /마감|접수|신청|기간|기한|까지|대상|자격|참가|응모|주최|주관|상금|시상|상품|기념품|참가비|응모료|비용|무료|deadline|eligib|prize|fee|organi[sz]er/iu;

export function selectRelevantParagraphs(text) {
  const paragraphs = nfc(text).split(/\n\s*\n/u).map(p => p.trim()).filter(Boolean);
  return paragraphs.filter((p, i) => i === 0 || relevant.test(p)).join('\n\n');
}

const SYSTEM_PROMPT = [
  '너는 공고문에서 사실만 뽑는 추출기다. 추측하지 않는다.',
  '반드시 JSON 객체 하나만 출력한다. 형식: {"facts":[{"field":...,"status":"confirmed"|"unknown","value":...,"quote":...}]}',
  'field는 title, organizer, deadline, eligibility, fee, prize 각각 정확히 한 번씩 쓴다.',
  'confirmed이면 quote는 원문에 글자 그대로 있는 한 문장이고, deadline 이외의 value는 그 문장에서 그대로 짧게 발췌한다.',
  'deadline value는 종료 날짜와 실제 시각 정밀도를 유지해 YYYY-MM-DD 또는 YYYY-MM-DDTHH:MM 형식으로 쓴다.',
  '원문에 근거가 없으면 status를 unknown으로 하고 value와 quote를 null로 둔다.',
].join('\n');

/**
 * Builds the AI Hub request for one posting. Returns {refused} instead of truncating evidence when
 * the relevant text is still over the input cap.
 */
export function buildExtractionRequest({text, sourceRevision}, {inputTokenCap = AIHUB_LIMITS.inputTokenCap} = {}) {
  if (typeof text !== 'string' || !text.trim()) return {refused: 'empty_text'};
  if (typeof sourceRevision !== 'string' || !sourceRevision.trim() || sourceRevision.length > 200) return {refused: 'source_revision_required'};
  const sentText = redactPersonalData(selectRelevantParagraphs(text));
  const messages = [
    {role: 'system', content: SYSTEM_PROMPT},
    {role: 'user', content: '공고문:\n<<<\n' + sentText + '\n>>>'},
  ];
  const promptTokensEstimate = estimateTokens(messages);
  if (promptTokensEstimate > inputTokenCap) return {refused: 'input_token_cap', promptTokensEstimate};
  return {
    messages, sentText, promptTokensEstimate, maxTokens: EXTRACTION_MAX_TOKENS,
    cacheKey: {sourceRevision, taskIntent: 'opportunity_extraction', rulesVersion: EXTRACTION_RULES_VERSION},
  };
}

function stripFence(content) {
  const m = /^```(?:json)?\s*\n([\s\S]*?)\n```$/u.exec(content.trim());
  return m ? m[1] : content.trim();
}

/** Strict format check (REQ-AI-006). Returns the facts array or null. */
export function parseExtraction(content) {
  if (typeof content !== 'string' || content.length > 20000) return null;
  let json;
  try { json = JSON.parse(stripFence(content)); } catch { return null; }
  if (!json || typeof json !== 'object' || Array.isArray(json) || Object.keys(json).join(',') !== 'facts' || !Array.isArray(json.facts)) return null;
  if (json.facts.length !== EXTRACTION_FIELDS.length) return null;
  const seen = new Set();
  for (const f of json.facts) {
    if (!f || typeof f !== 'object' || Array.isArray(f) || Object.keys(f).sort().join(',') !== 'field,quote,status,value') return null;
    if (!fieldSet.has(f.field) || seen.has(f.field)) return null;
    seen.add(f.field);
    if (f.status === 'unknown') { if (f.value !== null || f.quote !== null) return null; continue; }
    if (f.status !== 'confirmed') return null;
    if (typeof f.value !== 'string' || !f.value.trim() || f.value.length > 200) return null;
    if (typeof f.quote !== 'string' || !f.quote.trim() || f.quote.length > 300) return null;
    if (f.field === 'deadline' && !validIsoDeadline(f.value)) return null;
  }
  return json.facts.map(f => ({field: f.field, status: f.status, value: f.value === null ? null : f.value.trim(), quote: f.quote === null ? null : nfc(f.quote).trim()}));
}

function validIsoDeadline(value) {
  const m = isoDeadline.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return false;
  return m[4] === undefined || (Number(m[4]) < 24 && Number(m[5]) < 60);
}

export const quoteIsVerbatim = (sentText, quote) => typeof quote === 'string' && quote.length > 0 && nfc(sentText).includes(quote);
// More than one sentence: a newline, or a terminator followed by space and a new word (dates like "2027. 2. 28." are allowed).
export const quoteIsSingleSentence = quote => !/\n/u.test(quote) && !/[.!?。]\s+(?=[가-힣A-Za-z"'“‘(])/u.test(quote.trim());

// A single deadline may use one fully stated date or the end of one explicit date range.
const quotedDate = /(?<!\d)(\d{4})(?:\s*년\s*|[./-]\s*)(\d{1,2})(?:\s*월\s*|[./-]\s*)(\d{1,2})(?!\d)(?:\s*일)?(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\d:]))?/gu;
const normValue = v => nfc(String(v)).replace(/\s+/gu, ' ').trim().toLowerCase();

export function deadlineMatchesQuote(value, quote) {
  const expected = isoDeadline.exec(value);
  if (!expected || !/(?:마감|기간|기한|까지|deadline|closes?)/iu.test(quote)) return false;
  const dates = Array.from(quote.matchAll(quotedDate));
  const end = dates.at(-1);
  if (!end || end[6] !== undefined || dates.length > 2) return false;
  const trailing = quote.slice(end.index + end[0].length);
  if (/^\s*(?:부터|[~～–—-])\s*\d/u.test(trailing)) return false;
  if (end[4] !== undefined && /^\s*(?:z\b|[+-]\d{2}:?\d{2})/iu.test(trailing)) return false;
  if (end[4] === undefined && /(?:오전|오후|\d\s*시|\d:\d)/u.test(trailing)) return false;
  if (dates.length === 2) {
    const start = dates[0];
    const separator = quote.slice(start.index + start[0].length, end.index).trim();
    if (!/^(?:부터|[~～–—-])$/u.test(separator)) return false;
    const sortKey = date => date.slice(1, 6).map(part => (part ?? '0').padStart(2, '0')).join('');
    if (sortKey(start) > sortKey(end)) return false;
  }
  return [1, 2, 3, 4, 5].every(i =>
    expected[i] === undefined ? end[i] === undefined : Number(expected[i]) === Number(end[i]));
}

const sentenceSegmenter = new Intl.Segmenter('ko', {granularity: 'sentence'});

function quoteIsCompleteSourceUnit(sentText, quote) {
  for (const line of nfc(sentText).split(/\r?\n/u)) {
    if (!line.includes(quote)) continue;
    if (line.trim() === quote) return true;
    for (const {segment} of sentenceSegmenter.segment(line)) {
      if (segment.trim() === quote) return true;
    }
  }
  return false;
}

function factEvidenceProblem(sentText, fact) {
  if (!quoteIsVerbatim(sentText, fact.quote)) return 'quote_not_in_source';
  if (!quoteIsSingleSentence(fact.quote)) return 'quote_sentence_count';
  if (!quoteIsCompleteSourceUnit(sentText, fact.quote)) return 'quote_requires_full_context';
  if (fact.field === 'deadline') return deadlineMatchesQuote(fact.value, fact.quote) ? null : 'deadline_not_in_quote';
  const quote = normValue(fact.quote);
  const value = normValue(fact.value);
  if (!quote.includes(value)) return 'value_not_in_quote';
  // A short excerpt can reverse an exclusion. Keep the full wording or leave it for review.
  if (value !== quote && /(?:아니|아닌|아닙|제외|불가|\b(?:not|except|ineligible)\b)/iu.test(quote)) {
    return 'quote_requires_full_context';
  }
  return null;
}

/**
 * Code gate used before any extraction is stored (REQ-AI-007/012/013): confirmed facts without
 * verbatim single-sentence evidence become unknown with a reason. Returns null for invalid format.
 */
export function gateExtraction(sentText, content) {
  const facts = parseExtraction(content);
  if (!facts) return null;
  return facts.map(f => {
    if (f.status !== 'confirmed') return {...f, reviewReason: null};
    const problem = factEvidenceProblem(sentText, f);
    return problem ? {field: f.field, status: 'unknown', value: null, quote: null, reviewReason: problem} : {...f, reviewReason: null};
  });
}

/** Dataset format check. Expected quotes must themselves be verbatim in the case text. */
export function validateEvalDataset(dataset) {
  const problems = [];
  if (!dataset || typeof dataset !== 'object' || dataset.schemaVersion !== 1 || !id(dataset.datasetId) || !Array.isArray(dataset.cases)) {
    return {valid: false, problems: ['dataset header: schemaVersion 1, datasetId and cases[] required']};
  }
  if (dataset.cases.length < 1 || dataset.cases.length > 500) problems.push('cases: 1..500 required');
  const ids = new Set();
  for (const [i, c] of dataset.cases.entries()) {
    const at = `cases[${i}]`;
    if (!c || typeof c !== 'object' || !id(c.caseId)) { problems.push(at + ': caseId'); continue; }
    if (ids.has(c.caseId)) problems.push(at + ': duplicate caseId');
    ids.add(c.caseId);
    if (typeof c.sourceRevision !== 'string' || !c.sourceRevision.trim()) problems.push(at + ': sourceRevision');
    if (typeof c.text !== 'string' || !c.text.trim() || c.text.length > 50000) { problems.push(at + ': text'); continue; }
    const facts = c.expected?.facts, unknown = c.expected?.unknownFields;
    if (!Array.isArray(facts) || !Array.isArray(unknown)) { problems.push(at + ': expected.facts and expected.unknownFields'); continue; }
    const covered = new Set();
    for (const f of facts) {
      if (!f || !fieldSet.has(f.field) || covered.has(f.field) || typeof f.value !== 'string' || typeof f.quote !== 'string') { problems.push(at + ': expected fact shape'); continue; }
      covered.add(f.field);
      if (!nfc(c.text).includes(nfc(f.quote))) problems.push(at + `: expected quote for ${f.field} not verbatim in text`);
      if (f.field === 'deadline' && !validIsoDeadline(f.value)) problems.push(at + ': expected deadline not ISO');
    }
    for (const u of unknown) {
      if (!fieldSet.has(u) || covered.has(u)) problems.push(at + `: unknownFields ${u}`);
      covered.add(u);
    }
    if (covered.size !== EXTRACTION_FIELDS.length) problems.push(at + ': every field must be either an expected fact or unknown');
  }
  return {valid: problems.length === 0, problems};
}

/** Scores one model output against one case. `sentText` is the text the model actually received. */
export function scoreCase(caseDef, {sentText, content, failure = null, latencyMs = null, usage = null}) {
  const base = {caseId: caseDef.caseId, latencyMs, promptTokens: usage?.promptTokens ?? null, completionTokens: usage?.completionTokens ?? null,
    credits: usage?.credits ?? null, humanCorrections: null};
  if (failure) return {...base, called: false, failure, formatValid: false, confirmed: 0, quoteMatched: 0, unsupportedConfirmed: 0,
    quoteSentenceViolations: 0, datePrecisionValid: null, confirmedExpectedUnknown: 0, valueCorrect: 0, expectedFacts: caseDef.expected.facts.length, acceptedUnsupported: 0};
  const facts = parseExtraction(content);
  const expected = new Map(caseDef.expected.facts.map(f => [f.field, f]));
  const expectedUnknown = new Set(caseDef.expected.unknownFields);
  let confirmed = 0, quoteMatched = 0, unsupported = 0, sentenceViolations = 0, valueCorrect = 0, confirmedExpectedUnknown = 0, datePrecisionValid = null;
  if (facts) {
    for (const f of facts) {
      if (f.status !== 'confirmed') continue;
      confirmed++;
      const verbatim = quoteIsVerbatim(sentText, f.quote);
      if (verbatim) quoteMatched++;
      if (factEvidenceProblem(sentText, f)) unsupported++;
      if (!quoteIsSingleSentence(f.quote)) sentenceViolations++;
      if (f.field === 'deadline') {
        const want = expected.get('deadline');
        datePrecisionValid = want ? (want.value.includes('T') === f.value.includes('T')) : false;
      }
      if (expectedUnknown.has(f.field)) confirmedExpectedUnknown++;
      else if (expected.has(f.field) && normValue(expected.get(f.field).value) === normValue(f.value)) valueCorrect++;
    }
  }
  const gated = facts ? gateExtraction(sentText, content) : null;
  const acceptedUnsupported = gated ? gated.filter(f => f.status === 'confirmed' && factEvidenceProblem(sentText, f)).length : 0;
  return {...base, called: true, failure: null, formatValid: facts !== null, confirmed, quoteMatched, unsupportedConfirmed: unsupported,
    quoteSentenceViolations: sentenceViolations, datePrecisionValid, confirmedExpectedUnknown, valueCorrect,
    expectedFacts: caseDef.expected.facts.length, acceptedUnsupported};
}

const ratio = (a, b) => (b === 0 ? null : Math.round((a / b) * 10000) / 10000);

export function summarizeEval(results) {
  const sum = k => results.reduce((n, r) => n + (r[k] ?? 0), 0);
  const called = results.filter(r => r.called);
  const latencies = called.map(r => r.latencyMs).filter(Number.isFinite).sort((a, b) => a - b);
  const credits = results.some(r => r.credits !== null) ? sum('credits') : null;
  const summary = {
    cases: results.length,
    called: called.length,
    failures: results.filter(r => r.failure).map(r => ({caseId: r.caseId, reason: r.failure})),
    formatValidRate: ratio(called.filter(r => r.formatValid).length, called.length),
    confirmedFacts: sum('confirmed'),
    quoteMatchRate: ratio(sum('quoteMatched'), sum('confirmed')),
    unsupportedConfirmed: sum('unsupportedConfirmed'),
    acceptedUnsupported: sum('acceptedUnsupported'),
    quoteSentenceViolations: sum('quoteSentenceViolations'),
    confirmedExpectedUnknown: sum('confirmedExpectedUnknown'),
    valueAccuracy: ratio(sum('valueCorrect'), sum('confirmed')),
    recall: ratio(sum('valueCorrect'), sum('expectedFacts')),
    datePrecisionValidRate: ratio(called.filter(r => r.datePrecisionValid === true).length, called.filter(r => r.datePrecisionValid !== null).length),
    promptTokens: sum('promptTokens'),
    completionTokens: sum('completionTokens'),
    credits,
    latencyMs: latencies.length ? {p50: latencies[Math.floor((latencies.length - 1) / 2)], max: latencies.at(-1)} : null,
    humanCorrections: 'not_measured_requires_reviewer',
  };
  // REQ-AI-013 gate: zero unsupported confirmations, every case called, every output well-formed.
  summary.gate = {
    passed: summary.unsupportedConfirmed === 0 && summary.acceptedUnsupported === 0 && summary.failures.length === 0 && summary.formatValidRate === 1,
    rule: 'unsupportedConfirmed=0 AND acceptedUnsupported=0 AND failures=0 AND formatValidRate=1',
  };
  return summary;
}

/** Runs a dataset through an adapter with the AI Hub `complete()` shape. Sequential to respect quotas. */
export async function runOpportunityEval(dataset, adapter, {clock = () => Date.now(), maxCases = 30} = {}) {
  const check = validateEvalDataset(dataset);
  if (!check.valid) throw new Error('invalid dataset: ' + check.problems.slice(0, 5).join('; '));
  const results = [];
  for (const c of dataset.cases.slice(0, maxCases)) {
    const request = buildExtractionRequest(c);
    if (request.refused) { results.push(scoreCase(c, {sentText: '', failure: request.refused})); continue; }
    let usage = null;
    const started = clock();
    const r = await adapter.complete({messages: request.messages, maxTokens: request.maxTokens, cacheKey: request.cacheKey,
      accept: content => gateExtraction(request.sentText, content)?.every(fact => fact.reviewReason === null) === true});
    const latencyMs = clock() - started;
    if (!r.ok) { results.push(scoreCase(c, {sentText: request.sentText, failure: r.reason, latencyMs})); continue; }
    usage = r.usage ?? null;
    results.push(scoreCase(c, {sentText: request.sentText, content: r.content, latencyMs, usage}));
  }
  return {datasetId: dataset.datasetId, rulesVersion: EXTRACTION_RULES_VERSION, results, summary: summarizeEval(results)};
}
