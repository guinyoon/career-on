import test from 'node:test';
import assert from 'node:assert/strict';
import {createPluginController,parseBrief} from '../src/core.mjs';
const brief=()=>({projectId:'PRJ-1',projectVersion:1,digest:'a'.repeat(64),approved:true,body:{deadlineKst:'2026-12-31T18:00+09:00',submissionFormat:'PDF 5 pages',requirements:'Synthetic requirements',judgingCriteria:[{criterion:'Feasibility',scoring:'unknown',sourceRevision:null}]}});
const binding=()=>({projectId:'PRJ-1',fileKey:'SyntheticFile',taskId:null,actorRef:'opaque:actor',aiAssisted:'unknown'});
function fixture(save=async()=>({id:'version-1'})){
 const api={fileKey:'SyntheticFile',saveVersionHistoryAsync:save};
 const controller=createPluginController(api,{clock:()=>Date.parse('2026-12-04T00:00:00Z')});
 const configure=()=>controller.configure(JSON.stringify(brief()),binding());
 return {api,controller,configure};
}
test('brief validates exact calendar date, bounds and explicit unknown judging scores',()=>{
 assert.equal(parseBrief(JSON.stringify(brief())).body.judgingCriteria[0].scoring,'unknown');
 for(const value of [{...brief(),approved:false},{...brief(),body:{...brief().body,deadlineKst:'2026-02-30T18:00+09:00'}},{...brief(),body:{...brief().body,submissionFormat:'x'.repeat(2001)}}])assert.throws(()=>parseBrief(JSON.stringify(value)));
});
test('explicit version save produces an exact immutable F1 activity receipt',async()=>{
 let calls=0;const f=fixture(async()=>{calls++;return {id:'version-1'};});f.configure();
 assert.equal(calls,0);const receipt=await f.controller.save();assert.equal(calls,1);
 assert.equal(receipt.items[0].source,'figma');assert.equal(receipt.items[0].file,'SyntheticFile');assert.equal(receipt.items[0].kind,'design_version');assert.equal(receipt.items[0].aiAssisted,'unknown');assert.equal(receipt.items[0].actorRef,'opaque:actor');assert.ok(receipt.items[0].activityId.includes('version-1'));
 assert.deepEqual(f.controller.recover(),receipt);assert.ok(Object.isFrozen(receipt.items[0]));
});
test('unavailable or mismatched actual file blocks save before external effect',async()=>{
 for(const actual of [undefined,'OtherFile']){let calls=0;const f=fixture(async()=>{calls++;return{id:'v'};});f.api.fileKey=actual;assert.throws(f.configure);await assert.rejects(f.controller.save());assert.equal(calls,0);}
});
test('failed and null version saves cannot invent a receipt',async()=>{
 for(const save of [async()=>null,async()=>{throw Error('synthetic failure');}]){const f=fixture(save);f.configure();await assert.rejects(f.controller.save());assert.equal(f.controller.recover(),null);}
});
test('in-flight configuration and duplicate save are blocked, file change after save never reports success',async()=>{
 let resolve;let calls=0;const f=fixture(()=>{calls++;return new Promise(ok=>resolve=ok);});f.configure();const pending=f.controller.save();
 await assert.rejects(f.controller.save());assert.throws(f.configure);f.api.fileKey='OtherFile';resolve({id:'v'});await assert.rejects(pending);assert.equal(calls,1);assert.equal(f.controller.recover(),null);
});
test('latest successful receipt remains recoverable after a later failed save',async()=>{
 let fail=false;const f=fixture(async()=>{if(fail)throw Error('synthetic failure');return{id:'v'};});f.configure();const receipt=await f.controller.save();fail=true;await assert.rejects(f.controller.save());assert.deepEqual(f.controller.recover(),receipt);
});

test('contact-shaped binding identifiers are refused before any version save',async()=>{
 for(const key of ['actorRef','projectId','taskId','fileKey']){
  let calls=0;const f=fixture(async()=>{calls++;return{id:'v'};});const input={...binding(),[key]:'01012345678'},data=brief();
  if(key==='projectId')data.projectId=input.projectId;
  if(key==='fileKey')f.api.fileKey=input.fileKey;
  assert.throws(()=>f.controller.configure(JSON.stringify(data),input),key);
  await assert.rejects(f.controller.save());assert.equal(calls,0,key+' has zero external effect');
 }
});
