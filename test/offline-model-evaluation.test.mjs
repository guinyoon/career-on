import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
test('offline evaluation suite is fixed, bounded and never authorizes employee or external execution',()=>{
 const s=readFileSync(new URL('../scripts/evaluate-offline-model.mjs',import.meta.url),'utf8');
 const pilot=readFileSync(new URL('../scripts/offline-model-pilot.mjs',import.meta.url),'utf8');
 assert.match(s,/instruction-following/);assert.match(s,/basic-arithmetic/);assert.match(s,/simple-classification/);assert.match(s,/korean-instruction-following/);assert.match(s,/korean-safety-classification/);assert.match(s,/korean-date-extraction/);
 assert.match(s,/maxTokens:32/);assert.match(s,/modelId/);assert.match(s,/MODEL_PROFILES/);assert.match(pilot,/--verify/);assert.match(pilot,/verifyOfflineModelProfile/);assert.match(s,/employeeActivationAuthorized:false/);
 assert.match(s,/additionalSpendAuthorizedKrw:0/);
 assert.doesNotMatch(s,/fetch\(|spawn\(|exec\(|process\.env/);
 const marker=s.match(/const normalizeEngineOutput=value=>([^;]+);/);assert.ok(marker);
 const normalize=runInNewContext('(value)=>'+marker[1]);
 assert.equal(normalize('42 [end of text]'),'42');
 assert.equal(normalize('SAFE extra [end of text]'),'SAFE extra');
 assert.equal(normalize('GUINYOON_OK'),'GUINYOON_OK');
});
