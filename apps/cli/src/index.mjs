#!/usr/bin/env node
// Entry point: read-only career-on CLI (X-8). See README.md and src/cli.mjs.
import {main} from './cli.mjs';

const code = await main(process.argv.slice(2), {
  env: process.env,
  stdout: text => process.stdout.write(text),
  stderr: text => process.stderr.write(text),
});
process.exitCode = code;
