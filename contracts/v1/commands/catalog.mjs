// W-3: metadata and offline projections only. This module never dispatches a command.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
export function loadCatalog() {
  return JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8'));
}
const sorted = xs => [...xs].sort();
const same = (a,b) => isDeepStrictEqual(a,b);
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export function validateCatalog(catalog) {
  const errors = [];
  if (!record(catalog) || catalog.schemaVersion !== 1 || !Array.isArray(catalog.commands) || !catalog.commands.length) return ['invalid catalog version or commands'];
  const names = new Set(), mcp = new Set(), cli = new Set(), aliases = new Set();
  const declaredNames = new Set(catalog.commands.map(c=>c?.name));
  for (const c of catalog.commands) {
    if (!record(c)) { errors.push('invalid command'); continue; }
    const issue = message => errors.push(String(c.name) + ': ' + message);
    if (typeof c.name !== 'string' || !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u.test(c.name)) issue('invalid name');
    if (names.has(c.name)) issue('duplicate command name'); names.add(c.name);
    if (c.aliases !== undefined) {
      if (!Array.isArray(c.aliases)) issue('invalid aliases');
      else for (const alias of c.aliases) {
        if (typeof alias !== 'string' || !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u.test(alias) || declaredNames.has(alias) || aliases.has(alias)) issue('invalid or duplicate alias');
        aliases.add(alias);
      }
    }
    if (!record(c.inputSchema) || (!c.inputSchema.$ref && c.inputSchema.type !== 'object')) issue('missing inputSchema');
    if (!record(c.resultSchema) || c.resultSchema.type !== 'object') issue('missing resultSchema');
    if (!Array.isArray(c.scopes) || c.scopes.some(x => typeof x !== 'string' || !/^[a-z][a-z0-9_-]*:[a-z][a-z0-9_-]*$/u.test(x)) || new Set(c.scopes).size !== c.scopes.length) issue('invalid scopes');
    if (!['read','write','external'].includes(c.effect)) issue('invalid effect');
    if (!['none','required'].includes(c.confirmation) || (c.effect !== 'read' && c.confirmation !== 'required')) issue('invalid confirmation for effect');
    if (!['implemented','backend_only','planned'].includes(c.availability)) issue('invalid availability');
    if ((!record(c.transport) || !['GET','POST','PUT','PATCH','DELETE'].includes(c.transport.method) || typeof c.transport.path !== 'string' || !c.transport.path.startsWith('/v1/') && !c.transport.path.startsWith('/api/'))) issue('missing transport');
    if (c.transport) {
      const {service,authentication,path} = c.transport;
      if (!['careeron','studio'].includes(service)) issue('invalid transport service');
      const expected = service === 'studio' ? 'studio-scoped-token' : path === '/v1/health' ? 'public' : path?.startsWith('/v1/') ? 'v1-service-token' : 'enterprise-token';
      if (authentication !== expected) issue('authentication domain differs from transport');
      if (service === 'studio' && (!path?.startsWith('/api/v1/') || c.availability !== 'planned')) issue('Studio availability remains planned until owning features implement it');
    }
    if (c.unresolved || (!c.resultSchema?.$ref && !c.resultSchema?.required?.length)) issue('incomplete result contract');
    if (c.transport?.method === 'GET' && c.effect !== 'read') issue('GET must be read');
    if (!record(c.bindings)) { issue('missing bindings'); continue; }
    if (Object.keys(c.bindings).some(k => !['mcp','cli','jebris','portal','browserExtension'].includes(k))) issue('unknown binding');
    if (c.bindings.mcp) {
      const b = c.bindings.mcp;
      if (typeof b.name !== 'string' || typeof b.available !== 'boolean') issue('invalid MCP binding');
      if (mcp.has(b.name)) issue('duplicate MCP binding'); mcp.add(b.name);
      if (b.available && c.availability !== 'implemented') issue('availability cannot enable an unimplemented MCP binding');
      if (c.effect !== 'read') issue('existing MCP surface is read-only');
    }
    if (c.bindings.cli) {
      const b = c.bindings.cli, key = b.name + ':' + (b.resource ?? '');
      if (typeof b.name !== 'string' || typeof b.usage !== 'string' || !b.usage.startsWith('careeron ' + b.name)) issue('invalid CLI binding');
      if (cli.has(key)) issue('duplicate CLI binding'); cli.add(key);
      if (c.availability !== 'implemented') issue('availability cannot enable an unimplemented CLI binding');
    }
    if (c.bindings.portal && (c.availability !== 'implemented' || typeof c.bindings.portal.action !== 'string' || !record(c.bindings.portal.inputSchema))) issue('invalid portal availability or binding');
    if (c.bindings.jebris && (c.availability !== 'implemented' || c.bindings.jebris.intent !== c.name)) issue('invalid jebris availability or intent');
    // X-7: the browser extension submits on an explicit confirm click; it never receives a read surface.
    if (c.bindings.browserExtension) {
      const b = c.bindings.browserExtension;
      if (typeof b.name !== 'string' || typeof b.available !== 'boolean') issue('invalid browser extension binding');
      if (b.available && c.availability !== 'implemented') issue('availability cannot enable an unimplemented browser extension binding');
      if (c.transport?.authentication !== 'v1-service-token') issue('browser extension binding requires a v1 service token');
    }
  }
  return errors;
}
export function buildSurfaces(catalog) {
  const errors = validateCatalog(catalog);
  if (errors.length) throw new Error(errors.join('\n'));
  return {schemaVersion:1,
    commands:catalog.commands.map(c=>({name:c.name,aliases:c.aliases??[],designStatus:c.designStatus??"specified",implementationDependsOn:c.implementationDependsOn??[],inputSchema:c.inputSchema,scopes:c.scopes,confirmation:c.confirmation,effect:c.effect,resultSchema:c.resultSchema,availability:c.availability,transport:c.transport,
      adapterReady:Boolean(c.bindings.portal||c.bindings.cli||c.bindings.jebris||c.bindings.mcp?.available||c.bindings.browserExtension?.available)})),
    portal:catalog.commands.filter(c=>c.bindings.portal).map(c=>({command:c.name,...c.bindings.portal,scopes:c.scopes,confirmation:c.confirmation,resultSchema:c.resultSchema})),
    mcp:catalog.commands.filter(c => c.bindings.mcp).map(c => ({command:c.name,...c.bindings.mcp,inputSchema:c.bindings.mcp.inputSchema??c.inputSchema,scopes:c.scopes,resultSchema:c.resultSchema,confirmation:c.confirmation})),
    cli:catalog.commands.filter(c => c.bindings.cli).map(c => ({command:c.name,...c.bindings.cli,inputSchema:c.bindings.cli.inputSchema,scopes:c.scopes,resultSchema:c.resultSchema,confirmation:c.confirmation})),
    browserExtension:catalog.commands.filter(c => c.bindings.browserExtension).map(c => ({command:c.name,...c.bindings.browserExtension,method:c.transport.method,path:c.transport.path,scopes:c.scopes,confirmation:c.confirmation,resultSchema:c.resultSchema})),
    extensions:Object.fromEntries(Object.entries(catalog.extensions).map(([id,template]) => [id,{...template,
      intents:catalog.commands.filter(c => c.bindings.jebris?.extension === id).map(c => c.name),
      permissions:[...new Set(catalog.commands.filter(c => c.bindings.jebris?.extension === id).flatMap(c => c.scopes))]}]))};
}
export function checkSurfaces(catalog, {tools, cliHelp, devlogIntents, manifest, browserExtensionCommands}) {
  const errors = validateCatalog(catalog);
  if (errors.length) return errors;
  const generated = buildSurfaces(catalog);
  // Mobile entry tools are transport adapters for catalog commands, not a second
  // command catalog. Keep the adapter surface explicit and verify its exact names.
  const mobileTools = tools.filter(tool => tool.mobileEntry === true);
  const domainTools = tools.filter(tool => tool.mobileEntry !== true);
  if (!same(sorted(mobileTools.map(t => t.name)),['careeron_mobile_status','careeron_mobile_submit'])) errors.push('mobile entry adapter tools differ');
  if (!same(sorted(generated.mcp.map(t => t.name)),sorted(domainTools.map(t => t.name)))) errors.push('MCP tool names differ');
  for (const expected of generated.mcp) {
    const actual = tools.find(t => t.name === expected.name);
    if (!actual || !same(actual.inputSchema,expected.inputSchema) || actual.available !== expected.available) errors.push('MCP input or availability differs: ' + expected.name);
  }
  const commandSection = cliHelp.split('명령:\n')[1]?.split('\n사용법:')[0] ?? '';
  const listedNames = [...commandSection.matchAll(/^  ([a-z]+)\s/gmu)].map(m => m[1]);
  const adapterNames = listedNames.filter(name => name === 'mobile');
  const actualNames = listedNames.filter(name => name !== 'mobile');
  if (!same(adapterNames,['mobile'])) errors.push('mobile entry CLI adapter differs');
  if (!same(sorted([...new Set(generated.cli.map(c => c.name))]),sorted(actualNames))) errors.push('CLI command names differ');
  for (const c of generated.cli) if (!cliHelp.split('\n').some(line => line.trim() === c.usage)) errors.push('CLI usage differs: ' + c.name);
  if (!same(generated.extensions.devlog.intents,devlogIntents)) errors.push('devlog backend intents differ');
  // X-7: apps/browser-extension/extension/lib/commands.js declares exactly the catalog's browserExtension bindings.
  const expectedExtension = generated.browserExtension.filter(b => b.available)
    .map(b => ({command:b.command,name:b.name,method:b.method,path:b.path,scope:b.scopes[0] ?? null})).sort((a,b) => a.command.localeCompare(b.command));
  const actualExtension = (browserExtensionCommands ?? []).map(b => ({command:b.command,name:b.name,method:b.method,path:b.path,scope:b.scope ?? null}))
    .sort((a,b) => a.command.localeCompare(b.command));
  if (!same(expectedExtension,actualExtension)) errors.push('browser extension commands differ');
  for (const key of ['schemaVersion','id','version','displayName','keywords','intents','permissions','endpoint','auth','outputs','ai','timeoutMs']) {
    const a = generated.extensions.devlog[key], b = manifest[key];
    if (!same(key==='permissions'?sorted(a):a,key==='permissions'?sorted(b):b)) errors.push('devlog manifest differs: ' + key);
  }
  return errors;
}
// Compare metadata, never execute a backend handler. Conditional grants still belong to it.
export function checkRoutes(catalog, routes) {
  const errors = validateCatalog(catalog);
  if (errors.length) return errors;
  for (const c of catalog.commands.filter(c => c.availability !== 'planned')) {
    const path = c.transport.path.replace(/\{opportunityId\}/gu,'OPP-fixture').replace(/\{projectId\}/gu,'project-fixture').replace(/\{requestId\}/gu,'PRQ-fixture').replace(/\{proposalId\}/gu,'PRP-'+'a'.repeat(40));
    const route = routes.find(r=>r.method===c.transport.method && r.path.test(path));
    if (!route) errors.push(c.name + ': registered transport differs');
    else if (route.authentication && route.authentication !== c.transport.authentication) errors.push(c.name + ': registered authentication differs');
    else {
      if ((route.scope ?? null)!==(c.scopes[0] ?? null)) errors.push(c.name + ': registered scope differs');
      if (route.write && (c.effect === 'read' || c.confirmation !== 'required')) errors.push(c.name + ': authoritative write requires confirmation');
      // Conditional scopes are part of the reviewed devlog compatibility contract.
      // Keep this mapping aligned with devlogRoutes taskIntent's requireScope check.
      if (c.bindings.jebris?.extension === 'devlog') {
        const expected = ['activity:read',...(['devlog.progress','devlog.remaining'].includes(c.name)?['team:read']:[])];
        if (!same(c.scopes,expected)) errors.push(c.name + ': conditional scope differs');
      }
    }
  }
  return errors;
}

export function checkPortalBindings(catalog,commands){
 const expected=catalog.commands.filter(c=>c.bindings.portal).map(c=>[c.bindings.portal.action,c.name]).sort();
 return same(expected,Object.entries(commands).sort())?[]:['portal command bindings differ'];
}
