// Read-only research continuation view. Does not reopen or pass any gate.
import {readFileSync} from 'node:fs';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const w=read('work.json'),p=read('portfolio.json');
const record=t=>({id:t.id,projectId:t.projectId,status:t.status,gate:t.gate,evidence:t.evidence,reason:t.blockedReason??null,focus:p.projects.find(x=>x.id===t.projectId)?.nextAction??null});
const unresolved=w.tasks.filter(t=>t.status==='done'&&t.gate!=='PASS').map(record);
const active=w.tasks.filter(t=>t.status==='in_progress').map(record);
const blocked=w.tasks.filter(t=>t.status==='blocked').map(record);
console.log(JSON.stringify({scope:'research_only',executionAuthorized:false,unresolved,active,blocked},null,2));
