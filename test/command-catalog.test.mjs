import test from 'node:test';
import {registeredRoutes} from '../scripts/command-catalog-routes.mjs';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {TOOLS} from '../apps/mcp/src/tools.mjs';
import {main} from '../apps/cli/src/cli.mjs';
import {DEVLOG_INTENTS} from '../src/ext/devlog.mjs';
import {EXTENSION_COMMANDS} from '../apps/browser-extension/extension/lib/commands.js';
const dir = new URL('../contracts/v1/commands/', import.meta.url);
const json = name => JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
async function module() { return import(new URL('catalog.mjs', dir)); }
async function observations() {
  let cliHelp = '';
  const exit = await main(['help'], {env: {}, stdout: s => { cliHelp += s; }, stderr: () => { throw Error('unexpected stderr'); },
    fetchImpl: () => { throw Error('catalog checks must never connect'); }});
  assert.equal(exit, 0);
  return {tools: TOOLS, cliHelp, devlogIntents: DEVLOG_INTENTS, browserExtensionCommands: EXTENSION_COMMANDS,
    manifest: JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/extension-manifest/devlog.json', import.meta.url)))};
}
test('W-3 provides a versioned command catalog before adapters can consume it', () => {
  assert.ok(existsSync(new URL('catalog.json', dir)), 'missing W-3 command catalog');
});
test('catalog metadata is complete and generated surfaces are reproducible offline', async () => {
  const {validateCatalog, buildSurfaces} = await module();
  const catalog = json('catalog.json');
  assert.deepEqual(validateCatalog(catalog), []);
  assert.deepEqual(buildSurfaces(catalog), json('surfaces.json'));
});
test('existing MCP, CLI and devlog surfaces match the catalog', async () => {
  const {checkSurfaces} = await module();
  assert.deepEqual(checkSurfaces(json('catalog.json'), await observations()), []);
});
test('duplicate command identities and adapter bindings are rejected', async () => {
  const {validateCatalog} = await module();
  const catalog = json('catalog.json');
  catalog.commands.push(structuredClone(catalog.commands[0]));
  assert.ok(validateCatalog(catalog).some(x => x.includes('duplicate')));
});
test('mutating commands require confirmation while POST devlog remains a read', async () => {
  const {validateCatalog} = await module();
  const catalog = json('catalog.json');
  assert.ok(catalog.commands.filter(c => c.name.startsWith('devlog.')).every(c => c.effect === 'read' && c.confirmation === 'none'));
  const decision = catalog.commands.find(c => c.name === 'proposal.decide');
  assert.equal(decision.confirmation, 'required');
  decision.confirmation = 'none';
  assert.ok(validateCatalog(catalog).some(x => x.includes('confirmation')));
});
test('planned and backend-only commands cannot be advertised as executable adapters', async () => {
  const {validateCatalog, buildSurfaces} = await module();
  const catalog = json('catalog.json');
  const planned = catalog.commands.find(c => c.name === 'portfolio.build');
  assert.equal(planned.availability, 'planned');
  assert.ok(!buildSurfaces(catalog).mcp.some(t => t.command === planned.name));
  planned.bindings.mcp = {name: 'portfolio_build', available: true};
  assert.ok(validateCatalog(catalog).some(x => x.includes('availability')));
});
test('MCP input, availability and unexpected tool drift fail parity', async () => {
  const {checkSurfaces} = await module();
  for (const change of [tools => { tools[0].inputSchema.properties.extra = {type: 'string'}; },
    tools => { tools[0].available = !tools[0].available; }, tools => { tools.push({...tools[0], name: 'unexpected'}); }]) {
    const seen = await observations();
    seen.tools = seen.tools.map(({name, inputSchema, available}) => ({name, inputSchema: structuredClone(inputSchema), available}));
    change(seen.tools);
    assert.ok(checkSurfaces(json('catalog.json'), seen).some(x => x.includes('MCP')));
  }
});
test('CLI usage and newly added commands cannot drift unnoticed', async () => {
  const {checkSurfaces} = await module();
  for (const change of [s => s.replace('careeron opportunity <opportunityId>', 'careeron opportunity <changed>'),
    s => s.replace('명령:\n', '명령:\n  surprise    Unexpected command\n')]) {
    const seen = await observations();
    seen.cliHelp = change(seen.cliHelp);
    assert.ok(checkSurfaces(json('catalog.json'), seen).some(x => x.includes('CLI')));
  }
});
test('devlog intent, endpoint and permission drift are blocked', async () => {
  const {checkSurfaces} = await module();
  for (const change of [s => { s.devlogIntents = [...s.devlogIntents, 'devlog.extra']; },
    s => { s.manifest.permissions = ['activity:read']; }, s => { s.manifest.endpoint = '${CAREERON_API}/wrong'; }]) {
    const seen = await observations(); change(seen);
    assert.ok(checkSurfaces(json('catalog.json'), seen).some(x => x.includes('devlog')));
  }
});
test('X-7 browser extension commands cannot drift and cannot bind unimplemented or non-v1 commands', async () => {
  const {checkSurfaces, validateCatalog} = await module();
  for (const change of [s => { s.browserExtensionCommands = []; },
    s => { s.browserExtensionCommands = s.browserExtensionCommands.map(c => ({...c, path: '/v1/other'})); },
    s => { s.browserExtensionCommands = s.browserExtensionCommands.map(c => ({...c, scope: 'opportunity:read'})); },
    s => { s.browserExtensionCommands = [...s.browserExtensionCommands, {command: 'prep.request', name: 'x', method: 'POST', path: '/v1/prep-requests', scope: 'prep:write'}]; }]) {
    const seen = await observations(); change(seen);
    assert.ok(checkSurfaces(json('catalog.json'), seen).some(x => x.includes('browser extension')));
  }
  const ingest = json('catalog.json').commands.find(c => c.name === 'candidate.ingest');
  assert.deepEqual([ingest.effect, ingest.confirmation, ingest.scopes], ['write', 'required', ['candidate:ingest']]);
  const planned = json('catalog.json');
  planned.commands.find(c => c.name === 'portfolio.build').bindings.browserExtension = {name: 'x', available: true};
  assert.ok(validateCatalog(planned).some(x => x.includes('browser extension')));
  const unconfirmed = json('catalog.json');
  unconfirmed.commands.find(c => c.name === 'candidate.ingest').confirmation = 'none';
  assert.ok(validateCatalog(unconfirmed).some(x => x.includes('confirmation')));
});
test('devlog userRef input is the existing opaque v1 identity contract', () => {
  const common = JSON.parse(readFileSync(new URL('../contracts/v1/common.schema.json',import.meta.url)));
  for (const c of json('catalog.json').commands.filter(c => c.bindings.jebris)) {
    assert.deepEqual(c.inputSchema.properties.userRef,common.$defs.userRef);
  }
});
test('catalog transport and required scope match registered routes without opening any database', async () => {
  const {checkRoutes} = await module();
  assert.deepEqual(checkRoutes(json('catalog.json'),registeredRoutes()),[]);
  const changed=json('catalog.json');
  changed.commands.find(c=>c.name==='opportunity.get').scopes=['event:read'];
  assert.ok(checkRoutes(changed,registeredRoutes()).some(x=>x.includes('scope')));
});
test('authoritative writes cannot be reclassified to skip confirmation', async()=>{
  const {checkRoutes}=await module();const catalog=json('catalog.json');
  const c=catalog.commands.find(c=>c.name==='proposal.decide');c.effect='read';c.confirmation='none';
  assert.ok(checkRoutes(catalog,registeredRoutes()).some(x=>x.includes('confirmation')));
});
test('devlog conditional team scope is checked per intent rather than as a union', async()=>{
  const {checkRoutes}=await module();const catalog=json('catalog.json');
  catalog.commands.find(c=>c.name==='devlog.progress').scopes=['activity:read'];
  assert.ok(checkRoutes(catalog,registeredRoutes()).some(x=>x.includes('scope')));
});
test('CLI export option and output contracts retain all existing formats and flags',()=>{
 const commands=json('catalog.json').commands;
 for(const [name,fields] of [['events.export',['types','max-pages']],['opportunity.export',['revision']],['candidates.export',['max-pages']]]) {
  const c=commands.find(c=>c.name===name);
  for(const key of fields)assert.ok(c.bindings.cli.inputSchema.properties[key],name+': '+key);
 }
 for(const c of commands.filter(c=>c.bindings.cli)) {
  assert.ok(c.bindings.cli.output?.formats.includes('json'));
  assert.equal(c.bindings.cli.output.unwrap,['system.health','system.principal'].includes(c.name)?null:'data');
 }
 assert.ok(commands.find(c=>c.name==='events.export').bindings.cli.output.formats.includes('csv'));
});
test('proposal output and complete devlog manifest remain canonical',async()=>{
 const catalog=json('catalog.json'),{checkSurfaces}=await module();
 assert.ok(catalog.commands.find(c=>c.name==='proposal.get').resultSchema.required.includes('proposalId'));
 assert.ok(catalog.extensions.devlog.keywords.includes('CI'));
 const seen=await observations();seen.manifest.keywords=['PR'];
 assert.ok(checkSurfaces(catalog,seen).some(x=>x.includes('keywords')));
});
test('actual MCP and CLI execution obey catalog transports and JSON/CSV projections offline',async()=>{
 const {probeAdapters}=await import('../scripts/command-catalog-probes.mjs');
 assert.deepEqual(await probeAdapters(json('catalog.json')),[]);
});
test('generated CLI surface uses adapter inputs instead of overwriting them with canonical MCP inputs',async()=>{
 const {buildSurfaces}=await module(),catalog=json('catalog.json');
 for(const generated of buildSurfaces(catalog).cli) {
  const binding=catalog.commands.find(c=>c.name===generated.command).bindings.cli;
  assert.deepEqual(generated.inputSchema,binding.inputSchema);
 }
});
