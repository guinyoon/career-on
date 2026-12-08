// Read-only career-on CLI (X-8): lookup and export commands over the /v1 API.
// `main(argv, io)` is the whole program; src/index.mjs only binds it to the process.
// Every request goes through the GET-only client (src/http-client.mjs). The token
// is read from the environment, never from argv, and never printed.
import {constants as fsConstants} from 'node:fs';
import {open, stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {BASE_URL_ENV, ConfigError, TOKEN_ENV, loadConfig} from './config.mjs';
import {ApiError, createApiClient, redact} from './http-client.mjs';
import {createMobileEntryClient, MobileEntryError} from '../../../src/mobile-entry-client.mjs';
import {
  DEADLINE_COLUMNS, EVENT_COLUMNS, UNTRUSTED_NOTE, cleanText, csv, deadlineRows, eventRows, keyValues, projectDeadlines, safeJson, table,
} from './format.mjs';

export const EXIT = Object.freeze({ok: 0, failed: 1, usage: 2});

// Same rules as the backend (src/api-v1/routes.mjs, src/api-v1/events.mjs, src/events/log.mjs).
const opportunityIdShape = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/u;
const cursorShape = /^[A-Za-z0-9_=-]{1,2048}$/u;
export const EVENT_TYPES = Object.freeze([
  'opportunity.created', 'opportunity.revised', 'opportunity.state_changed', 'prep.task_state_changed',
  'proposal.published', 'decision.recorded', 'team.task_changed', 'team.scrum_submitted',
  'team.vote_finalized', 'activity.recorded', 'collection.failed',
]);
const DEFAULT_MAX_PAGES = 50;
const MAX_PAGES_LIMIT = 1000;
const EXPORT_PAGE_SIZE = 100;

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

// --- argument parsing -------------------------------------------------------
// Values given on the command line are never echoed back in messages: a user who
// pastes a token by mistake must not see it repeated in an error or a log.

const commonOptions = {json: 'flag', help: 'flag'};
const pagingOptions = {cursor: 'value', limit: 'value'};
const exportOptions = {format: 'value', out: 'value', force: 'flag', 'max-pages': 'value'};
const mobileOptions = {...commonOptions, payload: 'value', key: 'value', 'ttl-ms': 'value'};
const mobileCommands = new Set(['company.status','factory.status','factory.pause','team.tasks','review.results','task.resume','task.stop','opportunity.search']);

function parseArgs(args, spec) {
  const options = {}, positionals = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') { positionals.push(...args.slice(i + 1)); break; }
    if (arg === '-o' && spec.out) { options.out = takeValue(args, ++i, 'out'); continue; }
    if (arg === '-h') { options.help = true; continue; }
    if (!arg.startsWith('--') || arg === '-') { positionals.push(arg); continue; }
    const eq = arg.indexOf('=');
    const name = (eq === -1 ? arg.slice(2) : arg.slice(2, eq)).toLowerCase();
    if (/token|secret|password|auth/u.test(name)) {
      throw new UsageError('the API token is read only from the ' + TOKEN_ENV + ' environment variable, never from the command line');
    }
    const kind = spec[name];
    if (!kind) throw new UsageError('unknown option' + (/^[a-z][a-z-]{0,23}$/u.test(name) ? ': --' + name : ''));
    if (kind === 'flag') {
      if (eq !== -1) throw new UsageError('--' + name + ' does not take a value');
      options[name] = true;
    } else {
      options[name] = eq === -1 ? takeValue(args, ++i, name) : arg.slice(eq + 1);
    }
  }
  return {options, positionals};
}

function takeValue(args, index, name) {
  if (index >= args.length) throw new UsageError('--' + name + ' needs a value');
  return args[index];
}

function integerOption(raw, name, min, max) {
  if (raw === undefined) return undefined;
  if (!/^[0-9]{1,6}$/u.test(raw) || Number(raw) < min || Number(raw) > max) {
    throw new UsageError('--' + name + ' must be an integer from ' + min + ' to ' + max);
  }
  return Number(raw);
}

function cursorOption(raw) {
  if (raw === undefined) return undefined;
  if (!cursorShape.test(raw)) throw new UsageError('--cursor has an invalid format');
  return raw;
}

function typesOption(raw) {
  if (raw === undefined) return undefined;
  const types = raw.split(',').map(type => type.trim()).filter(Boolean);
  if (!types.length || new Set(types).size !== types.length || types.some(type => !EVENT_TYPES.includes(type))) {
    throw new UsageError('--types must be distinct event types from: ' + EVENT_TYPES.join(', '));
  }
  return types.join(',');
}

function opportunityIdArg(positionals) {
  if (positionals.length !== 1) throw new UsageError('expected exactly one opportunity id');
  if (!opportunityIdShape.test(positionals[0])) throw new UsageError('the opportunity id has an invalid format');
  return positionals[0];
}

function noPositionals(positionals) {
  if (positionals.length) throw new UsageError('unexpected argument');
}

// --- reading ----------------------------------------------------------------

/** Read every page of a cursor feed, bounded by `maxPages`. */
async function readAllPages(fetchPage, {maxPages, isLast, nextOf}) {
  const items = [];
  let cursor, last = null, pages = 0, complete = false;
  while (pages < maxPages) {
    const body = await fetchPage(cursor);
    pages++;
    last = body;
    if (Array.isArray(body.items)) items.push(...body.items);
    const next = nextOf(body);
    if (isLast(body) || typeof next !== 'string' || next === cursor) { complete = isLast(body); break; }
    cursor = next;
  }
  return {items, last, pages, complete};
}

const readEventPage = (client, {cursor, limit, types}) => client.get('/v1/events', {cursor, limit, types}).then(r => r.body);
const readCandidatePage = (client, {cursor, limit}) => client.get('/v1/candidates/ledger', {limit: limit ?? 50, cursor}).then(r => r.body);
const readOpportunity = (client, id, revision) => client.get('/v1/opportunities/' + encodeURIComponent(id), {revision}).then(r => r.body);

async function readAllEvents(client, {types, maxPages}) {
  return readAllPages(cursor => readEventPage(client, {cursor, limit: EXPORT_PAGE_SIZE, types}), {
    maxPages, isLast: body => body.hasMore !== true, nextOf: body => body.nextCursor,
  });
}

// --- commands -----------------------------------------------------------------

const wrap = (resource, data) => ({source: 'career-on /v1', resource, note: UNTRUSTED_NOTE, data});

const COMMANDS = {
  health: {
    summary: 'API 상태 확인 (GET /v1/health, 토큰을 보내지 않음)',
    usage: 'careeron health [--json]',
    options: commonOptions,
    auth: false,
    async run({client, positionals, options, out}) {
      noPositionals(positionals);
      const body = (await client.get('/v1/health', null, {auth: false})).body;
      if (options.json) return out(safeJson(body) + '\n');
      const components = body.components && typeof body.components === 'object' ? Object.entries(body.components) : [];
      out(keyValues([['status', body.status], ...components.map(([k, v]) => ['component ' + k, v])]));
    },
  },
  whoami: {
    summary: '현재 토큰의 principal과 scope (GET /v1/principal)',
    usage: 'careeron whoami [--json]',
    options: commonOptions,
    async run({client, positionals, options, out}) {
      noPositionals(positionals);
      const body = (await client.get('/v1/principal')).body;
      if (options.json) return out(safeJson(body) + '\n');
      const principal = body.principal ?? {};
      out(keyValues([['id', principal.id], ['kind', principal.kind], ['scopes', Array.isArray(principal.scopes) ? principal.scopes.join(', ') : '']]));
    },
  },
  opportunities: {
    summary: '공고 목록과 공식 원문 버전 참조 (opportunity:read)',
    usage: 'careeron opportunities [--kind KIND] [--since ISO] [--state STATE] [--cursor CURSOR] [--limit N] [--json]',
    options: {...commonOptions,...pagingOptions,kind:'value',since:'value',state:'value'},
    async run({client,positionals,options,out}) {
      noPositionals(positionals);const limit=integerOption(options.limit,'limit',1,100);
      if(options.kind!==undefined&&!['scholarship','sw_contest'].includes(options.kind))throw new UsageError('invalid kind');
      if(options.state!==undefined&&!['open','needs_review','closed','cancelled'].includes(options.state))throw new UsageError('invalid state');
      if(options.since!==undefined&&(!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(options.since)||!Number.isFinite(Date.parse(options.since))))throw new UsageError('invalid since');
      if(options.cursor!==undefined&&!cursorShape.test(options.cursor))throw new UsageError('invalid cursor');
      out(safeJson(wrap('opportunities',(await client.get('/v1/opportunities',{kind:options.kind,since:options.since,state:options.state,cursor:options.cursor,limit})).body))+'\n');
    },
  },
  opportunity: {
    summary: '공고 한 건 조회, JSON (GET /v1/opportunities/{id}, opportunity:read)',
    usage: 'careeron opportunity <opportunityId> [--revision N]',
    options: {...commonOptions, revision: 'value'},
    async run({client, positionals, options, out}) {
      const id = opportunityIdArg(positionals);
      const revision = integerOption(options.revision, 'revision', 1, 999_999);
      out(safeJson(wrap('opportunity', await readOpportunity(client, id, revision))) + '\n');
    },
  },
  deadlines: {
    summary: '공고의 마감·자격 조건 (GET /v1/opportunities/{id}의 일부)',
    usage: 'careeron deadlines <opportunityId> [--json]',
    options: commonOptions,
    async run({client, positionals, options, out}) {
      const id = opportunityIdArg(positionals);
      const item = await readOpportunity(client, id);
      if (options.json) return out(safeJson(wrap('opportunity-deadlines', projectDeadlines(item))) + '\n');
      out(keyValues([['opportunity', item.opportunityId], ['revision', item.revision], ['state', item.state], ['title', item.title]]));
      out('\n' + table(DEADLINE_COLUMNS.filter(c => c.key !== 'opportunityId' && c.key !== 'revision'), deadlineRows(item)));
      if (item.state === 'conflict') out('주의: 출처끼리 내용이 다르다(state conflict). 공식 출처를 직접 확인한다.\n');
    },
  },
  tasks: {
    summary: '프로젝트 업무 조회 (GET /v1/projects/{id}/tasks, team:read)',
    usage: 'careeron tasks <projectId> [--status STATUS] [--cursor C] [--limit 1-100] [--json]',
    options: {...commonOptions, ...pagingOptions, status: 'value'},
    async run({client, positionals, options, out}) {
      if (positionals.length !== 1 || !/^[A-Za-z0-9_-]{1,80}$/u.test(positionals[0])) {
        throw new UsageError('expected exactly one valid project id');
      }
      const [projectId] = positionals;
      const cursor = cursorOption(options.cursor);
      const limit = integerOption(options.limit, 'limit', 1, 100);
      const {body} = await client.get('/v1/projects/' + encodeURIComponent(projectId) + '/tasks',
        {cursor, limit, status: options.status});
      if (options.json) return out(safeJson(wrap('project-tasks', body)) + '\n');
      out(table(['taskId', 'title', 'status', 'end', 'version'].map(key => ({key, label: key})), body.tasks));
      if (body.nextCursor) out(keyValues([['nextCursor', body.nextCursor]]));
    },
  },
  events: {
    summary: '변경 이벤트 피드 (GET /v1/events, event:read)',
    usage: 'careeron events [--cursor C] [--limit 1-100] [--types a,b] [--all [--max-pages N]] [--json]',
    options: {...commonOptions, ...pagingOptions, types: 'value', all: 'flag', 'max-pages': 'value'},
    async run({client, positionals, options, out, err}) {
      noPositionals(positionals);
      const limit = integerOption(options.limit, 'limit', 1, 100);
      const cursor = cursorOption(options.cursor);
      const types = typesOption(options.types);
      const maxPages = integerOption(options['max-pages'], 'max-pages', 1, MAX_PAGES_LIMIT) ?? DEFAULT_MAX_PAGES;
      if (options['max-pages'] !== undefined && !options.all) throw new UsageError('--max-pages needs --all');
      if (options.all && cursor !== undefined) throw new UsageError('--all reads from the start; do not combine it with --cursor');
      let body;
      if (options.all) {
        const read = await readAllEvents(client, {types, maxPages});
        if (!read.complete) err('주의: --max-pages ' + maxPages + '에서 멈췄다. 이어 읽으려면 --cursor에 nextCursor를 넣는다.\n');
        body = {schemaVersion: read.last?.schemaVersion, items: read.items, nextCursor: read.last?.nextCursor ?? null, hasMore: !read.complete};
      } else {
        body = await readEventPage(client, {cursor, limit, types});
      }
      if (options.json) return out(safeJson(wrap('events', body)) + '\n');
      out(table(EVENT_COLUMNS, eventRows(body.items)));
      out(keyValues([['items', Array.isArray(body.items) ? body.items.length : 0], ['hasMore', body.hasMore === true], ['nextCursor', body.nextCursor]]));
    },
  },
  candidates: {
    summary: '미검증 후보 원장 한 페이지, JSON (GET /v1/candidates/ledger; discord·jebris 주체만)',
    usage: 'careeron candidates [--cursor C] [--limit 1-100]',
    options: {...commonOptions, ...pagingOptions},
    async run({client, positionals, options, out}) {
      noPositionals(positionals);
      const limit = integerOption(options.limit, 'limit', 1, 100);
      const cursor = cursorOption(options.cursor);
      out(safeJson(wrap('candidate-ledger-page', await readCandidatePage(client, {cursor, limit}))) + '\n');
    },
  },
  mobile: {
    summary: '공통 모바일 명령 요청/상태 조회 (별도 opt-in·전용 토큰 필요; 쓰기 요청은 owner 확인 후 배차)',
    usage: 'careeron mobile submit <command> --payload JSON --key IDEMPOTENCY_KEY [--ttl-ms 1000-900000] | careeron mobile status <commandId>',
    options: mobileOptions,
    auth: false,
    async run({mobileEntryClient, positionals, options, out}) {
      if (!mobileEntryClient) throw new UsageError('모바일 명령 제출은 별도 opt-in이 필요합니다');
      const [action, value, ...extra] = positionals;
      if (extra.length) throw new UsageError('unexpected argument');
      if (action === 'status') {
        if (!value || options.payload !== undefined || options.key !== undefined || options['ttl-ms'] !== undefined) throw new UsageError('status needs exactly one command id');
        out(safeJson(await mobileEntryClient.status(value)) + '\n');
        return;
      }
      if (action !== 'submit' || !value) throw new UsageError('expected submit <command> or status <commandId>');
      if (!mobileCommands.has(value)) throw new UsageError('command is not in the mobile command catalog');
      if (typeof options.key !== 'string' || options.payload === undefined) throw new UsageError('submit needs --payload JSON and --key IDEMPOTENCY_KEY');
      let payload;
      try { payload = JSON.parse(options.payload); } catch { throw new UsageError('--payload must be valid JSON'); }
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw new UsageError('--payload must be a JSON object');
      const ttlMs = integerOption(options['ttl-ms'], 'ttl-ms', 1_000, 900_000);
      out(safeJson(await mobileEntryClient.submit({command: value, payload, idempotencyKey: options.key, ttlMs})) + '\n');
    },
  },
  export: {
    summary: '파일(또는 표준 출력)로 내보내기: events·deadlines(json|csv), opportunity·candidates(json)',
    usage: 'careeron export <events|deadlines|opportunity|candidates> [opportunityId] [--format json|csv] [--out PATH|-] [--force] [--types a,b] [--revision N] [--max-pages N]',
    options: {...commonOptions, ...exportOptions, types: 'value', revision: 'value'},
    run: runExport,
  },
};

const EXPORTS = {
  events: {formats: ['json', 'csv'], options: ['types', 'max-pages'], async read(client, {positionals, options}) {
    noPositionals(positionals);
    const types = typesOption(options.types);
    const maxPages = integerOption(options['max-pages'], 'max-pages', 1, MAX_PAGES_LIMIT) ?? DEFAULT_MAX_PAGES;
    const read = await readAllEvents(client, {types, maxPages});
    return {
      json: {items: read.items, nextCursor: read.last?.nextCursor ?? null, complete: read.complete, pages: read.pages},
      csv: () => csv(EVENT_COLUMNS, eventRows(read.items)),
      count: read.items.length,
      incomplete: read.complete ? null : maxPages,
    };
  }},
  deadlines: {formats: ['json', 'csv'], options: [], async read(client, {positionals}) {
    const item = await readOpportunity(client, opportunityIdArg(positionals));
    const rows = deadlineRows(item);
    return {json: projectDeadlines(item), csv: () => csv(DEADLINE_COLUMNS, rows), count: rows.length, incomplete: null};
  }},
  opportunity: {formats: ['json'], options: ['revision'], async read(client, {positionals, options}) {
    const id = opportunityIdArg(positionals);
    const item = await readOpportunity(client, id, integerOption(options.revision, 'revision', 1, 999_999));
    return {json: item, count: 1, incomplete: null};
  }},
  candidates: {formats: ['json'], options: ['max-pages'], async read(client, {positionals, options}) {
    noPositionals(positionals);
    const maxPages = integerOption(options['max-pages'], 'max-pages', 1, MAX_PAGES_LIMIT) ?? DEFAULT_MAX_PAGES;
    const read = await readAllPages(cursor => readCandidatePage(client, {cursor, limit: EXPORT_PAGE_SIZE}), {
      maxPages, isLast: body => body.nextCursor === null || body.nextCursor === undefined, nextOf: body => body.nextCursor,
    });
    const {items: _items, nextCursor, ...summary} = read.last ?? {};
    return {json: {...summary, items: read.items, nextCursor: nextCursor ?? null, complete: read.complete, pages: read.pages}, count: read.items.length, incomplete: read.complete ? null : maxPages};
  }},
};

function exportFormat(options) {
  if (options.format !== undefined) {
    if (options.format !== 'json' && options.format !== 'csv') throw new UsageError('--format must be json or csv');
    return options.format;
  }
  return typeof options.out === 'string' && /\.csv$/iu.test(options.out) ? 'csv' : 'json';
}

async function runExport({client, positionals, options, out, err, cwd, exportedAt}) {
  const [resource, ...rest] = positionals;
  const spec = EXPORTS[resource];
  if (!spec) throw new UsageError('export needs one of: ' + Object.keys(EXPORTS).join(', '));
  for (const name of ['types', 'revision', 'max-pages']) {
    if (options[name] !== undefined && !spec.options.includes(name)) throw new UsageError('--' + name + ' does not apply to export ' + resource);
  }
  const format = exportFormat(options);
  if (!spec.formats.includes(format)) throw new UsageError('export ' + resource + ' supports only: ' + spec.formats.join(', '));
  const toStdout = options.out === undefined || options.out === '-';
  if (options.force && toStdout) throw new UsageError('--force applies only to --out PATH');
  if (!toStdout && options.out === '') throw new UsageError('--out needs a path');
  const path = toStdout ? null : resolve(cwd, options.out);
  // Refuse early, before any network call, when the target exists and --force is absent.
  if (path && !options.force && await exists(path)) throw new UsageError('the output file already exists; pass --force to overwrite it');

  const result = await spec.read(client, {positionals: rest, options});
  const text = format === 'csv'
    ? result.csv()
    : safeJson({source: 'career-on /v1', resource, exportedAt, note: UNTRUSTED_NOTE, data: result.json}) + '\n';
  if (result.incomplete) err('주의: --max-pages ' + result.incomplete + '에서 멈춰 내보내기가 완전하지 않다(complete: false).\n');
  if (toStdout) return out(text);
  // A UTF-8 BOM lets spreadsheet programs (Excel) read Korean text in CSV correctly.
  await writeNew(path, (format === 'csv' ? '\ufeff' : '') + text, {force: options.force === true});
  err('내보냄: ' + resource + ' ' + result.count + '건 (' + format + ')\n');
}

async function exists(path) {
  try { await stat(path); return true; } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

/**
 * Write the export. Without --force the file is created exclusively (O_EXCL), so an
 * existing file — including one created between the early check and now — is never
 * replaced. The file is readable by the owner only: exports may hold internal data.
 */
async function writeNew(path, text, {force}) {
  const flags = force
    ? fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC
    : fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL;
  let handle;
  try {
    handle = await open(path, flags, 0o600);
  } catch (error) {
    if (error?.code === 'EEXIST') throw new UsageError('the output file already exists; pass --force to overwrite it');
    if (error?.code === 'EISDIR') throw new UsageError('--out names a directory');
    throw new FileError();
  }
  try { await handle.writeFile(text, 'utf8'); } catch { throw new FileError(); } finally { await handle.close(); }
}

class FileError extends Error {
  constructor() {
    super('the output file could not be written');
    this.name = 'FileError';
  }
}

// --- help -----------------------------------------------------------------------

function helpText() {
  const lines = [
    'careeron — career-on /v1 API 조회·내보내기 CLI; 모바일 제출은 별도 opt-in 필요',
    '',
    '환경 변수: ' + BASE_URL_ENV + ' (기준 URL, https 또는 loopback http), ' + TOKEN_ENV + ' (토큰; 명령행 인자로 받지 않음)',
    '모바일 entry: CAREERON_CLI_MOBILE_ENTRY_ENABLED=true와 CAREERON_CLI_MOBILE_ENTRY_TOKEN 별도 설정 필요 (기본 비활성)',
    '',
    '명령:',
    ...Object.entries(COMMANDS).map(([name, command]) => '  ' + name.padEnd(14) + command.summary),
    '',
    '사용법:',
    ...Object.values(COMMANDS).map(command => '  ' + command.usage),
    '',
    '종료 코드: 0 성공, 1 API·네트워크·파일 오류, 2 사용법·설정 오류',
  ];
  return lines.join('\n') + '\n';
}

// --- entry ------------------------------------------------------------------------

/**
 * Run the CLI. `io`: {env, stdout(text), stderr(text), fetchImpl?, cwd?, now?}.
 * Returns the exit code; never throws for expected failures.
 */
export async function main(argv, {env = process.env, stdout, stderr, fetchImpl, cwd = process.cwd(), now = () => new Date()} = {}) {
  // Defence in depth: whatever reaches the terminal passes through redaction of the configured token.
  const secrets = [env[TOKEN_ENV], env.CAREERON_CLI_MOBILE_ENTRY_TOKEN].filter(value => typeof value === 'string' && value.length >= 8);
  const redactOutput = text => secrets.reduce((value, secret) => redact(value, secret), text);
  const out = text => stdout(redactOutput(text));
  const err = text => stderr(redactOutput(text));
  const fail = (message, code, usage) => {
    err('careeron: ' + cleanText(message, 500) + '\n' + (usage ? 'usage: ' + usage + '\n' : ''));
    return code;
  };

  const [name, ...rest] = argv;
  if (name === undefined || name === 'help' || name === '--help' || name === '-h') { out(helpText()); return name === undefined ? EXIT.usage : EXIT.ok; }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
  if (!command) return fail('unknown command (see careeron help)', EXIT.usage);

  let parsed;
  try { parsed = parseArgs(rest, command.options); } catch (error) {
    if (error instanceof UsageError) return fail(error.message, EXIT.usage, command.usage);
    throw error;
  }
  if (parsed.options.help) { out('usage: ' + command.usage + '\n' + command.summary + '\n'); return EXIT.ok; }

  let config;
  let mobileEntryClient;
  try {
    config = loadConfig(env, {requireToken: command.auth !== false});
    if (name === 'mobile') {
      if (env.CAREERON_CLI_MOBILE_ENTRY_ENABLED !== 'true') throw new ConfigError('mobile entry is disabled');
      const token = env.CAREERON_CLI_MOBILE_ENTRY_TOKEN;
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/u.test(token)) throw new ConfigError('CAREERON_CLI_MOBILE_ENTRY_TOKEN is required and must have the expected format');
      if (token === env[TOKEN_ENV]) throw new ConfigError('CAREERON_CLI_MOBILE_ENTRY_TOKEN must be separate from CAREERON_API_TOKEN');
      mobileEntryClient = createMobileEntryClient({base: config.base, token, timeoutMs: config.timeoutMs, maxResponseBytes: Math.min(config.maxResponseBytes, 65_536), ...(fetchImpl ? {fetchImpl} : {})});
    }
  } catch (error) {
    return fail(error instanceof ConfigError ? error.message : 'configuration could not be read', EXIT.usage);
  }
  const client = createApiClient({...config, ...(fetchImpl ? {fetchImpl} : {})});
  try {
    await command.run({client, mobileEntryClient, positionals: parsed.positionals, options: parsed.options, out, err, cwd, exportedAt: now().toISOString()});
    return EXIT.ok;
  } catch (error) {
    if (error instanceof UsageError) return fail(error.message, EXIT.usage, command.usage);
    if (error instanceof ApiError) {
      const parts = ['error ' + error.code];
      if (error.status) parts.push('HTTP ' + error.status);
      let message = parts.join(' ') + ': ' + error.message;
      if (error.retryable) message += ' (retryable)';
      if (error.correlationId) message += ' [correlationId ' + error.correlationId + ']';
      return fail(message, EXIT.failed);
    }
    if (error instanceof MobileEntryError) {
      const parts = ['mobile entry ' + error.code];
      if (error.status) parts.push('HTTP ' + error.status);
      if (error.retryable) parts.push('(retryable; reuse the same --key)');
      return fail(parts.join(' '), EXIT.failed);
    }
    if (error instanceof FileError) return fail(error.message, EXIT.failed);
    // Unexpected failure: a fixed message, internals are not exposed.
    return fail('the command failed unexpectedly', EXIT.failed);
  }
}
