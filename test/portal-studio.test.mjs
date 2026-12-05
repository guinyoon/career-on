import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('W-2 accepts only an explicit unambiguous loopback root with a port',async()=>{
 const {studioURL}=await import('../web/portal-studio.mjs');
 for(const value of ['http://127.0.0.1:3000','http://127.0.0.1:3000/'])assert.equal(studioURL(value),'http://127.0.0.1:3000/');
 for(const value of ['',null,'http://localhost:3000','https://127.0.0.1:3000','http://127.1:3000','http://2130706433:3000','http://127.0.0.1','http://127.0.0.1:0','http://127.0.0.1:65536','http://user@127.0.0.1:3000','http://127.0.0.1:3000/path','http://127.0.0.1:3000/?token=secret','http://127.0.0.1:3000/#secret',' http://127.0.0.1:3000','http://127.0.0.1:3000\\foo','javascript:alert(1)','http://example.test:3000'])assert.equal(studioURL(value),null,String(value));
});
test('W-2 module has no network/storage/proxy bridge and uses a separate opener-free tab',async()=>{
 const {studioURL}=await import('../web/portal-studio.mjs');assert.equal(typeof studioURL,'function');
 const source=readFileSync(new URL('../web/portal-studio.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\bfetch\s*\(|\b(?:localStorage|sessionStorage|postMessage|innerHTML)\b/);
 assert.match(source,/noopener noreferrer/);assert.match(source,/no-referrer/);
 const html=readFileSync(new URL('../web/portal.html',import.meta.url),'utf8');assert.match(html,/data-view="studio"/);assert.match(html,/id="portal-studio"/);
 const portal=readFileSync(new URL('../web/portal.js',import.meta.url),'utf8');assert.match(portal,/studioLaunch\.reset\(\)/);
});
