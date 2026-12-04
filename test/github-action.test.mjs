import test from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
test('X-4 submission checks, actual F-4/F-1 integration and safe Action defaults',()=>{
 const env={...process.env};delete env.NODE_TEST_CONTEXT;
 const output=execFileSync(process.execPath,['--test','--test-reporter=tap','apps/github-action/test/check.test.mjs','apps/github-action/test/api.test.mjs','apps/github-action/test/run.test.mjs','apps/github-action/test/metadata.test.mjs','apps/github-action/test/entry.test.mjs'],{stdio:'pipe',encoding:'utf8',env});
 assert.ok(Number(output.match(/^# tests (\d+)$/mu)?.[1])>=14,output);
});
