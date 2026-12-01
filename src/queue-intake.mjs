import { Store } from './store.mjs';
import { Ops } from './ops.mjs';
import { WorkStore } from './work.mjs';
import { readFileSync } from 'node:fs';
import { resolve,join } from 'node:path';
const root=resolve('.enterprise-data'),store=new Store(root);
try{
 const p=store.authenticate(readFileSync(join(root,'founder.token'),'utf8').trim()),work=new WorkStore(store),ops=new Ops(store);
 // Preliminary triage, not official eligibility or assignment. The verification-only
 // task for a duplicate candidate is allowed; no competing submission is started.
 const priority={'IN-005':100,'IN-003':100,'IN-009':95,'IN-007':90,'IN-002':85,'IN-004':85,'IN-008':85,'IN-010':85,'IN-006':70,'IN-001':60};
 const before=ops.listRuns(p).length;
 for(const [projectId,value] of Object.entries(priority)){
  const task=work.listTasks(p,projectId).find(t=>t.id==='INTAKE-'+projectId+'-VERIFY');
  if(!task||!['open','in_progress','rework'].includes(task.status))continue;
  ops.enqueue(p,{taskId:task.id,expectedVersion:task.version,priority:value});
 }
 const runs=ops.listRuns(p);console.log(JSON.stringify({added:runs.length-before,queued:runs.filter(r=>r.status==='queued').length,total:runs.length}));
}finally{store.close();}
