#!/usr/bin/env node
// Entry point: read-only career-on MCP server on stdio (X-3).
// Configuration comes from the environment (see README.md). A configuration
// error is reported on stderr without values and the process exits with 1.
import {ConfigError, loadConfig} from './config.mjs';
import {createApiClient} from './http-client.mjs';
import {createSession, serveStdio} from './protocol.mjs';

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  process.stderr.write('career-on MCP: ' + (error instanceof ConfigError ? error.message : 'configuration could not be read') + '\n');
  process.exit(1);
}

const client = createApiClient(config);
const session = createSession({client, secret: config.token});
const {closed} = serveStdio(session, {
  input: process.stdin,
  output: process.stdout,
  onError: () => process.stderr.write('career-on MCP: stdin error\n'),
});
await closed;
