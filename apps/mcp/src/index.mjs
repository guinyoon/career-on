#!/usr/bin/env node
// Entry point: read-only career-on MCP server on stdio (X-3).
// Configuration comes from the environment (see README.md). A configuration
// error is reported on stderr without values and the process exits with 1.
import {ConfigError, loadConfig} from './config.mjs';
import {createApiClient} from './http-client.mjs';
import {createMobileEntryClient} from '../../../src/mobile-entry-client.mjs';
import {createSession, serveStdio} from './protocol.mjs';

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  process.stderr.write('career-on MCP: ' + (error instanceof ConfigError ? error.message : 'configuration could not be read') + '\n');
  process.exit(1);
}

const client = createApiClient(config);
let mobileEntryClient;
if (process.env.CAREERON_MCP_MOBILE_ENTRY_ENABLED === 'true') {
  const mobileToken = process.env.CAREERON_MCP_MOBILE_ENTRY_TOKEN;
  if (typeof mobileToken !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/u.test(mobileToken)) {
    process.stderr.write('career-on MCP: CAREERON_MCP_MOBILE_ENTRY_TOKEN is required when mobile entry is enabled\n');
    process.exit(1);
  }
  if (mobileToken === config.token) {
    process.stderr.write('career-on MCP: mobile entry token must be separate from CAREERON_MCP_TOKEN\n');
    process.exit(1);
  }
  mobileEntryClient = createMobileEntryClient({base: config.base, token: mobileToken, timeoutMs: config.timeoutMs, maxResponseBytes: Math.min(config.maxResponseBytes, 65_536)});
}
const mobileSecret = process.env.CAREERON_MCP_MOBILE_ENTRY_TOKEN;
const session = createSession({client, secret: [config.token, mobileSecret], mobileEntryClient});
const {closed} = serveStdio(session, {
  input: process.stdin,
  output: process.stdout,
  onError: () => process.stderr.write('career-on MCP: stdin error\n'),
});
await closed;
