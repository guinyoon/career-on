import {readdirSync,readFileSync} from 'node:fs';
import {architectureBlueprints} from './architecture-blueprints.mjs';
import {fileURLToPath} from 'node:url';
const root=new URL('./',import.meta.url);
const docs=Object.freeze([
 ['architecture','Architecture / C4','../docs/architecture/README.md'],
 ['release-gates','V1 / Release gate action plan','../docs/DEV-v1-release-gate-action-plan-2026-11-28.md'],
 ['operations-runbook','V1 / Local operations runbook','../docs/DEV-v1-operations-runbook-2026-11-28.md'],
 ['department-operating-model','Organization / 14 department charters','../docs/department-operating-model.md'],
 ['staffing-recruitment-pack','People / Staffing and independent-review pack','../docs/DEV-v1-staffing-recruitment-pack-2026-11-28.md'],
 ['stage1-author-self-review','Academy / Author-side draft gap analysis','../docs/DEV-v1-stage1-author-self-review-2026-11-28.md'],
 ['adr-001','ADR-001 / Code first','../docs/architecture/ADR-001-code-first.md'],
 ['adr-002','ADR-002 / Manual operation','../docs/architecture/ADR-002-manual-operation.md'],
 ['adr-003','ADR-003 / Evidence-query boundaries','../docs/architecture/ADR-003-evidence-boundaries.md'],
 ['adr-006','ADR-006 / Independent academy review packets','../docs/architecture/ADR-006-independent-academy-review-packets.md'],
 ['adr-template','ADR / Decision template','../docs/architecture/ADR-TEMPLATE.md'],
 ['cir-template','CIR / Change intent template','../docs/architecture/CIR-TEMPLATE.md'],
 ['system-design-template','System design / Template','../docs/architecture/SYSTEM-DESIGN-TEMPLATE.md'],
 ['blog-standard','Technical blog / editorial standard','../docs/architecture/TECH-BLOG.md'],
 ['blog-research','Technical blog / external engineering research','../docs/architecture/TECH-BLOG-RESEARCH-2026-11-28.md'],
 ['blog-template','Technical blog / Writing template','../docs/architecture/TECH-BLOG-TEMPLATE.md'],
 ['blog-draft','Technical blog / first draft','../docs/architecture/BLOG-001-code-first-draft.md'],
 ['blog-draft-002','Technical blog / fail-closed AI admission','../docs/architecture/BLOG-002-fail-closed-ai-admission.md'],
 ['blog-draft-003','Technical blog / cycle-free evidence layer','../docs/architecture/BLOG-003-cycle-free-evidence-layer.md']
]);
const groups=Object.freeze([
 ['Web and access',['server.mjs','manual-company-portal.mjs','v1-founder-technical-view.mjs','store.mjs']],
 ['Company control plane',['v1-operation-session.mjs','v1-company-cycle.mjs','management.mjs','ops.mjs','coordination.mjs']],
 ['People and education',['people.mjs','academy.mjs','academy-evidence.mjs','revalidation.mjs','revalidation-evidence.mjs','v1-academy-queue.mjs']],
 ['Academy review evidence',['academy-review-packet.mjs','academy-review-packet-verify.mjs','v1-candidate-enrollment.mjs','academy.mjs']],
 ['Organization and staffing',['roster.mjs','department-operating-model.mjs','v1-staffing-plan.mjs','v1-candidate-enrollment.mjs']],
 ['Projects and delivery',['work.mjs','contest-workflow.mjs','development-workflow.mjs','pipeline.mjs','quality.mjs','stage-handoff.mjs']],
 ['Code automation',['tool-catalog.mjs','local-tools.mjs','schedule-analysis.mjs','v1-intake-monitor.mjs','notice-capture.mjs']],
 ['Knowledge and performance',['knowledge.mjs','finance.mjs','improvement.mjs']],
 ['Model and security',['providers.mjs','provider-contract.mjs','model-routing.mjs','codex-pilot-readiness.mjs','offline-model.mjs','release-attestation.mjs']],
 ['Storage and recovery',['store.mjs','schema-migration.mjs','backup.mjs','v1-staging.mjs']]
]);
export function inspectArchitecture(){
 const files=readdirSync(fileURLToPath(root)).filter(f=>/^[a-z0-9-]+\.mjs$/.test(f)).sort(),names=new Set(files);
 const edges=new Map(files.map(f=>[f,[...new Set([...readFileSync(new URL(f,root),'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*)['"]\.\/([a-z0-9-]+\.mjs)['"]/g)].map(m=>m[1]))].sort()]));
 const missing=[...edges].flatMap(([from,ds])=>ds.filter(to=>!names.has(to)).map(to=>({from,to})));
 // Tarjan SCC; static local import scan only, not a JS parser or runtime trace.
 let index=0;const stack=[],on=new Set(),ids=new Map(),low=new Map(),cycles=[];
 function visit(f){ids.set(f,index);low.set(f,index++);stack.push(f);on.add(f);
  for(const d of edges.get(f)){if(!names.has(d))continue;if(!ids.has(d)){visit(d);low.set(f,Math.min(low.get(f),low.get(d)));}else if(on.has(d))low.set(f,Math.min(low.get(f),ids.get(d)));}
  if(low.get(f)===ids.get(f)){const component=[];let d;do{d=stack.pop();on.delete(d);component.push(d);}while(d!==f);if(component.length>1||edges.get(f).includes(f))cycles.push(component.sort());}
 }
 for(const f of files)if(!ids.has(f))visit(f);
 return {blueprints:architectureBlueprints(),observedAt:Date.now(),method:'static relative import scan; not runtime verification',moduleCount:files.length,edgeCount:[...edges.values()].reduce((n,d)=>n+d.length,0),missing,cycles,highFanOut:[...edges].map(([file,d])=>({file,count:d.length})).sort((a,b)=>b.count-a.count||a.file.localeCompare(b.file)).slice(0,12),groups:groups.map(([name,fs])=>({name,modules:fs.map(file=>({file,present:names.has(file),imports:edges.get(file)??[]}))})),modules:[...edges].map(([file,imports])=>({file,imports})),documents:docs.map(([id,title])=>({id,title})),modelCalled:false,productionVerified:false};
}
export function architectureDocument(id){
 const d=docs.find(x=>x[0]===id);if(!d)return null;
 const body=readFileSync(new URL(d[2],import.meta.url),'utf8');
 if(Buffer.byteLength(body)>65536)throw Error('document too large');
 return {id,title:d[1],body,publicationAuthorized:false};
}
