// Offline only: no token reads, HTTP requests, provider execution or generated writes.
import {readFileSync} from 'node:fs';
import {PORTAL_WORKSPACE_COMMANDS} from '../src/portal-workspace.mjs';
import {registeredRoutes} from './command-catalog-routes.mjs';
import {probeAdapters} from './command-catalog-probes.mjs';
import {checkCommandContracts} from './command-contract-validation.mjs';
import {resolve} from 'node:path';
import {TOOLS} from '../apps/mcp/src/tools.mjs';
import {main} from '../apps/cli/src/cli.mjs';
import {DEVLOG_INTENTS} from '../src/ext/devlog.mjs';
import {EXTENSION_COMMANDS} from '../apps/browser-extension/extension/lib/commands.js';
import {loadCatalog, buildSurfaces, checkSurfaces, checkRoutes, checkPortalBindings} from '../contracts/v1/commands/catalog.mjs';
import {isDeepStrictEqual} from 'node:util';
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--jebris-root')) throw Error('usage: node scripts/check-command-catalog.mjs [--jebris-root PATH]');
const catalog = loadCatalog();
let cliHelp = '';
const exit = await main(['help'], {env:{},stdout:s=>{cliHelp+=s;},stderr:()=>{throw Error('unexpected CLI stderr');},fetchImpl:()=>{throw Error('network disabled');}});
if (exit !== 0) throw Error('CLI help failed');
const fixture = JSON.parse(readFileSync(new URL('../contracts/v1/fixtures/valid/extension-manifest/devlog.json',import.meta.url),'utf8'));
const errors = checkSurfaces(catalog,{tools:TOOLS,cliHelp,devlogIntents:DEVLOG_INTENTS,manifest:fixture,browserExtensionCommands:EXTENSION_COMMANDS});
if (!isDeepStrictEqual(buildSurfaces(catalog),JSON.parse(readFileSync(new URL('../contracts/v1/commands/surfaces.json',import.meta.url),'utf8')))) errors.push('generated surfaces.json is stale');
if (args.length) {
  const manifest = JSON.parse(readFileSync(resolve(args[1],'extensions/devlog.json'),'utf8'));
  errors.push(...checkSurfaces(catalog,{tools:TOOLS,cliHelp,devlogIntents:DEVLOG_INTENTS,manifest,browserExtensionCommands:EXTENSION_COMMANDS}));
}
errors.push(...checkRoutes(catalog,registeredRoutes()));
errors.push(...checkPortalBindings(catalog,PORTAL_WORKSPACE_COMMANDS));
errors.push(...await probeAdapters(catalog));
errors.push(...checkCommandContracts(catalog));
if (errors.length) { process.stderr.write(errors.join('\n')+'\n'); process.exitCode=1; }
else process.stdout.write('Command catalog: '+catalog.commands.length+' commands, MCP/CLI/devlog/browser-extension parity, generated surfaces current; offline\n');
