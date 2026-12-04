import {execFileSync} from 'node:child_process';
import test from 'node:test';
test('X-5 offline plugin core, bridge, UI and F-1 receipt',()=>{
 execFileSync(process.execPath,['--test','apps/figma-plugin/test/core.test.mjs','apps/figma-plugin/test/bridge.test.mjs','apps/figma-plugin/test/ui.test.mjs'],{stdio:'pipe'});
});
