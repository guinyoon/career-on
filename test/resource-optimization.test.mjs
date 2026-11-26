import test from 'node:test';import assert from 'node:assert/strict';
import {optimizeReport,renderOptimizationReport,RESOURCE_OPTIMIZATION_TEAM} from '../src/resource-optimization.mjs';
import {roleSlot} from '../src/roster.mjs';
const fixture=()=>({version:1,observedAt:1000,ramTotalMiB:16000,ramFreeMiB:2000,diskFreeMiB:48000,processes:[{name:'chrome',count:2,workingSetMiB:2000,privateMiB:2500},{name:'msmpeng',count:1,workingSetMiB:500,privateMiB:550}],installed:[{id:'mysql_docs',entries:1,estimatedMiB:86},{id:'mysql_server',entries:1,estimatedMiB:500},{id:'docker',entries:1,estimatedMiB:3200}],caches:[{id:'npm_cache',present:true,bytes:1048576,partial:true}],readOnly:true});
test('resource task force uses existing role slots and never grants destructive authority',()=>{
 for(const id of [RESOURCE_OPTIMIZATION_TEAM.lead,...RESOURCE_OPTIMIZATION_TEAM.members,RESOURCE_OPTIMIZATION_TEAM.independentReviewer])assert.ok(roleSlot(id));
 const r=optimizeReport(fixture());assert.equal(r.ramShortfallMiB,2096);assert.equal(r.reclaimableRamVerified,null);assert.equal(r.reclaimableDiskVerified,null);assert.equal(r.automaticDeletion,false);assert.equal(r.software.find(x=>x.name==='MySQL Server').risk,'protect');assert.equal(r.software.find(x=>x.name==='Docker Desktop').risk,'protect');assert.equal(r.processes.find(x=>x.name==='Microsoft Defender').category,'protect');
 assert.match(renderOptimizationReport(r),/부분 측정/);assert.match(renderOptimizationReport(r),/실제 회수량 아님/);
});
test('invalid/unknown/duplicate observations cannot become cleanup recommendations',()=>{
 for(const bad of [{...fixture(),readOnly:false},{...fixture(),ramFreeMiB:20000},{...fixture(),processes:[{name:'private-app',count:1,workingSetMiB:1,privateMiB:1}]},{...fixture(),installed:[...fixture().installed,fixture().installed[0]]}])assert.throws(()=>optimizeReport(bad));
});
