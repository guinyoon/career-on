import {execFileSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
test('X-5 offline plugin core, bridge, UI and F-1 receipt',()=>{
 const env={...process.env};delete env.NODE_TEST_CONTEXT;
 const output=execFileSync(process.execPath,['--test','--test-reporter=tap','apps/figma-plugin/test/core.test.mjs','apps/figma-plugin/test/bridge.test.mjs','apps/figma-plugin/test/ui.test.mjs'],{stdio:'pipe',encoding:'utf8',env});
 assert.ok(Number(output.match(/^# tests (\d+)$/mu)?.[1])>=11,output);
});
