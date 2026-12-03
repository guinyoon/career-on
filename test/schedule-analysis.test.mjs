import test from 'node:test';
import assert from 'node:assert/strict';
import {executeLocalTool} from '../src/tool-catalog.mjs';
import {analyzeSchedule} from '../src/schedule-analysis.mjs';
const v={tasks:[{id:'A',durationMinutes:20,predecessors:[]},{id:'B',durationMinutes:30,predecessors:['A']},{id:'C',durationMinutes:10,predecessors:['A']},{id:'D',durationMinutes:5,predecessors:['B','C']}]};
test('critical path and slack distinguish serial work from unconstrained parallel estimate',()=>{
 const r=executeLocalTool('project-schedule','1',v);
 assert.equal(r.result.estimatedDurationMinutes,55);assert.equal(r.result.serialWorkMinutes,65);
 assert.deepEqual(r.result.oneCriticalPath,['A','B','D']);
 assert.deepEqual(r.result.criticalTasks,['A','B','D']);assert.equal(r.result.tasks.find(t=>t.id==='C').slack,20);
 assert.equal(r.result.resourceCapacityModeled,false);assert.equal(r.inputVerified,false);assert.equal(r.externalAuthorized,false);
 assert.deepEqual(analyzeSchedule({tasks:[...v.tasks].reverse()}),r.result);
});
test('cycles, duplicate/missing predecessors, invalid durations and excessive input rejected',()=>{
 for(const tasks of [[{id:'A',durationMinutes:1,predecessors:['B']},{id:'B',durationMinutes:1,predecessors:['A']}],[{id:'A',durationMinutes:1,predecessors:['B']}],[{id:'A',durationMinutes:0,predecessors:[]}],[v.tasks[0],v.tasks[0]],Array.from({length:25},(_,i)=>({id:'T'+i,durationMinutes:1,predecessors:[]}))])assert.throws(()=>analyzeSchedule({tasks}));
 const r=analyzeSchedule({tasks:[{id:'A',durationMinutes:5,predecessors:[]},{id:'B',durationMinutes:5,predecessors:[]}]});
 assert.deepEqual(r.criticalTasks,['A','B']);assert.equal(r.estimatedDurationMinutes,5);
});


test('the full bounded plan retains every stage and explicitly excludes calendars and resource capacity',()=>{
 const tasks=Array.from({length:24},(_,i)=>({id:'T'+i,durationMinutes:60,predecessors:i?['T'+(i-1)]:[]}));
 const result=analyzeSchedule({tasks});
 assert.equal(result.tasks.length,24);assert.equal(result.estimatedDurationMinutes,1440);
 assert.equal(result.oneCriticalPath.length,24);
 assert.equal(result.calendarModeled,false);assert.equal(result.resourceCapacityModeled,false);assert.equal(result.actualDurationVerified,false);
});
