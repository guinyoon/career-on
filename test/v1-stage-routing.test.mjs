import test from 'node:test';import assert from 'node:assert/strict';import {stageExecutionPreparation} from '../src/v1-stage-routing.mjs';import {PRODUCTION_TOOLS,productionToolPresence} from '../src/production-tools.mjs';
test('fixed V1 stages choose GPT or Codex, never grant execution',()=>{
 for(const [kind,stage,provider] of [['contest','research','gpt'],['contest','output-prototype','codex'],['development','build-backend','codex'],['development','audit','gpt']]){
 const r=stageExecutionPreparation(kind,stage);assert.equal(r.provider,provider);assert.equal(r.status,'waiting_usage_verification');assert.equal(r.executionAuthorized,false);assert.equal(r.toolExecutionAuthorized,false);assert.ok(r.toolCandidates.every(x=>Object.hasOwn(PRODUCTION_TOOLS,x)));
 }
 assert.deepEqual(stageExecutionPreparation('contest','output-video').toolCandidates,['ffmpeg','ffprobe']);
 assert.equal(stageExecutionPreparation('business','plan'),null);assert.equal(stageExecutionPreparation('contest','__proto__'),null);
});
test('installed production inventory does not expose paths or imply verification',()=>{
 const r=productionToolPresence();assert.equal(r.executionAuthorized,false);for(const t of r.tools){assert.equal(t.versionVerified,false);assert.equal(t.executionVerified,false);assert.equal(t.executionAuthorized,false);assert.equal(t.path,undefined);}
});
