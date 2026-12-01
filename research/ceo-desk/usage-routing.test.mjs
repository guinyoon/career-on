import test from 'node:test';
import assert from 'node:assert/strict';
import {routeWork} from './usage-routing.mjs';
import {researchJobs} from './company-loop-jobs.mjs';
test('automatic registry contains only model-free local work',()=>{
 const jobs=researchJobs(Date.parse('2026-12-01T06:00:00Z'));
 assert.ok(jobs.length>0);
 for(const j of jobs)assert.deepEqual(j.routing,{channel:'local_engine',automatic:true,modelRequired:false});
});
test('planning and coding are never silently dispatched',()=>{
 for(const k of ['strategy','planning','idea','research_analysis','proposal','review'])assert.equal(routeWork(k).automatic,false);
 for(const k of ['implementation','code_fix','code_test'])assert.equal(routeWork(k).requiresExecutionApproval,true);
 assert.throws(()=>routeWork('unknown'));
});
test('opportunity routing keeps routine operations model-free and reserves generation for language work',()=>{
 for(const kind of ['opportunity_intake','opportunity_deduplication','eligibility_rule_check','deadline_comparison',
  'opportunity_notification','proposal_decision','run_existing_tests','model_output_validation']){
  assert.deepEqual(routeWork(kind),{channel:'local_engine',automatic:true,modelRequired:false});
 }
 for(const kind of ['extract_unstructured_requirements','synthesize_conflicting_sources','proposal_options','user_scenario_draft']){
  const route=routeWork(kind);
  assert.equal(route.modelRequired,true);
  assert.equal(route.automatic,false);
 }
});
