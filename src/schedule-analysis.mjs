// Deterministic critical-path analysis of supplied duration estimates, not observed workload.
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,32}$/.test(s);
export function normalizeSchedule(v){
 if(!exact(v,['tasks'])||!Array.isArray(v.tasks)||v.tasks.length<1||v.tasks.length>24)throw Error('1 to 24 tasks required');
 const seen=new Set();
 const tasks=v.tasks.map(t=>{
  if(!exact(t,['id','durationMinutes','predecessors'])||!id(t.id)||seen.has(t.id)||!Number.isSafeInteger(t.durationMinutes)||t.durationMinutes<1||t.durationMinutes>525600||!Array.isArray(t.predecessors)||t.predecessors.length>8||new Set(t.predecessors).size!==t.predecessors.length||t.predecessors.some(x=>!id(x)||x===t.id))throw Error('invalid task estimate');
  seen.add(t.id);return {id:t.id,durationMinutes:t.durationMinutes,predecessors:[...t.predecessors].sort()};
 }).sort((a,b)=>a.id.localeCompare(b.id,'en'));
 if(tasks.some(t=>t.predecessors.some(x=>!seen.has(x))))throw Error('missing predecessor');
 return {tasks};
}
export function analyzeSchedule(input){
 const {tasks}=normalizeSchedule(input),byId=new Map(tasks.map(t=>[t.id,t])),successors=new Map(tasks.map(t=>[t.id,[]])),remaining=new Map(tasks.map(t=>[t.id,t.predecessors.length]));
 for(const t of tasks)for(const p of t.predecessors)successors.get(p).push(t.id);
 const ready=tasks.filter(t=>!t.predecessors.length).map(t=>t.id),order=[],times=new Map();
 while(ready.length){
  ready.sort();const x=ready.shift(),t=byId.get(x),es=Math.max(0,...t.predecessors.map(p=>times.get(p).ef));
  times.set(x,{es,ef:es+t.durationMinutes});order.push(x);
  for(const s of successors.get(x)){remaining.set(s,remaining.get(s)-1);if(remaining.get(s)===0)ready.push(s);}
 }
 if(order.length!==tasks.length)throw Error('cyclic schedule');
 const finish=Math.max(...Array.from(times.values(),t=>t.ef));
 for(const x of [...order].reverse()){
  const t=byId.get(x),a=times.get(x);a.lf=successors.get(x).length?Math.min(...successors.get(x).map(s=>times.get(s).ls)):finish;a.ls=a.lf-t.durationMinutes;a.slack=a.ls-a.es;
 }
 const detail=order.map(x=>{const t=times.get(x);return {id:x,es:t.es,ef:t.ef,ls:t.ls,lf:t.lf,slack:t.slack,critical:t.slack===0};});
 const criticalTasks=detail.filter(t=>t.critical).map(t=>t.id);
 const path=[];let x=order.find(x=>!byId.get(x).predecessors.length&&times.get(x).slack===0);
 while(x){path.push(x);x=successors.get(x).filter(s=>times.get(s).slack===0&&times.get(s).es===times.get(x).ef).sort()[0];}
 return {estimatedDurationMinutes:finish,serialWorkMinutes:tasks.reduce((n,t)=>n+t.durationMinutes,0),criticalTasks,oneCriticalPath:path,tasks:detail,resourceCapacityModeled:false,calendarModeled:false,actualDurationVerified:false};
}
