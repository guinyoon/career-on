// Read-only static proposal validation, not an application test.
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
const plan=JSON.parse(readFileSync(new URL('./task-plan.json',import.meta.url),'utf8'));
const pkg=JSON.parse(readFileSync(new URL('package.json',root),'utf8'));
const tasks=new Map();
for(const t of plan.tasks){
 if(!/^CU-\d{2}-\d{2}$/.test(t.id)||tasks.has(t.id))throw Error('Invalid/duplicate '+t.id);
 if(t.state!=='PROPOSED'||!Array.isArray(t.evidenceRefs)||t.evidenceRefs.length)throw Error('Proposal status '+t.id);
 for(const k of ['title','locationHint','implementation','acceptance','recovery','approval'])if(!t[k])throw Error('Missing '+k+' '+t.id);
 if(!plan.chapters.some(c=>c.id===t.chapter))throw Error('Chapter '+t.id);
 for(const f of t.specFiles)if(!existsSync(fileURLToPath(new URL(f,root))))throw Error('Missing spec '+f);
 for(const c of t.existingTestCommands){const m=/^npm run ([\w:-]+)$/.exec(c);if(!m||!pkg.scripts[m[1]])throw Error('Unknown script '+c);}
 tasks.set(t.id,t);
}
const seen=new Set(),active=new Set();
function visit(id){if(seen.has(id))return;if(active.has(id)||!tasks.has(id))throw Error('Cycle/missing '+id);active.add(id);for(const d of tasks.get(id).dependsOn)visit(d);active.delete(id);seen.add(id);}
for(const id of tasks.keys())visit(id);
console.log(JSON.stringify({chapters:plan.chapters.length,tasks:tasks.size,edges:plan.tasks.reduce((s,t)=>s+t.dependsOn.length,0),status:'PROPOSAL_STRUCTURE_OK'},null,2));
