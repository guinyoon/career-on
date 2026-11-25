import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {People} from '../src/people.mjs';
import {Ops} from '../src/ops.mjs';
import {Quality} from '../src/quality.mjs';
import {Creative} from '../src/creative.mjs';
import {preflight,renderPreview,CARD_PROFILE} from '../src/card-preflight.mjs';
import {syntheticEmployee} from '../test-support/queue-fixture.mjs';
const brief={width:90,height:50,bleed:3,safe:4,fields:{name:'Sample Studio',role:'Design team',contact:'hello@example.invalid'}};
const layout={profile:CARD_PROFILE,background:'#10243D',elements:[
 {field:'name',text:brief.fields.name,x:8,y:9,w:74,h:8,fontMm:4.8,color:'#FFFFFF'},
 {field:'role',text:brief.fields.role,x:8,y:20,w:70,h:5,fontMm:3,color:'#B9D9F5'},
 {field:'contact',text:brief.fields.contact,x:8,y:35,w:74,h:5,fontMm:3,color:'#FFFFFF'}
]};
const checks={acceptance:'PASS',evidence:'PASS',safety:'PASS'},rubric={briefFit:4,typography:4,layout:4,originality:4,delivery:4},mandatory={visualInspection:'PASS',contentAccuracy:'PASS',assetRights:'PASS',technicalLimits:'PASS'};
test('card prototype validates text, safe area, contrast, overlap and emits inert SVG',()=>{
 assert.equal(preflight(brief,layout).pass,true);assert.equal(preflight(brief,layout).printReady,false);
 const svg=renderPreview(brief,layout);assert.match(svg,/width="96mm" height="56mm"/);assert.ok(svg.includes('Sample Studio'));assert.ok(!svg.includes('<script'));
 for(const patch of [{x:1},{y:48},{text:'wrong'},{color:'#10243D'},{w:1},{y:20}]){const bad=structuredClone(layout);Object.assign(bad.elements[0],patch);assert.equal(preflight(brief,bad).pass,false);}
 const b=structuredClone(brief),l=structuredClone(layout);b.fields.role='<script>';l.elements[1].text='<script>';assert.match(renderPreview(b,l),/&lt;script&gt;/);
 const bad=structuredClone(layout);bad.elements[0].extra='https://example.com';assert.equal(preflight(brief,bad).pass,false);
});
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'creative-quality-')),store=new Store(join(root,'db'),{initialize:true});
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
 const p=(id,scopes,workspace='A')=>store.authenticate(store.provision({id,workspace,scopes}));
 const owner=p('owner',['work:write','work:read','creative:configure','creative:review']),worker=p('worker',['runtime:worker']),reviewer=p('reviewer',['work:review']),designerQA=p('design-qa',['creative:review','work:approve']),approver=p('approver',['work:approve']),other=p('other',['creative:review'],'B');
 const work=new WorkStore(store),ops=new Ops(store),quality=new Quality(store),creative=new Creative(store),people=new People(store);
 const project=work.createProject(owner,{requestKey:'project',project:{title:'Synthetic creative pilot',kind:'internal',department:'G',status:'active'}});
 const task=work.createTask(owner,project.id,{requestKey:'task',task:{title:'Synthetic business card',department:'G',roleSlot:'G-R009',acceptance:'Preview only'}});
 creative.configure(owner,{taskId:task.id,brief});
 const employee=syntheticEmployee(store,people,worker,'G-R009',[task.id]);
 const draft=(v,body)=>{
  if(v>1)people.grant(employee.approver,employee.e.id,{taskId:task.id,expectedVersion:v,expiresAt:Date.now()+600000,evidence:'Synthetic rework authorization'});
  const run=ops.enqueue(owner,{taskId:task.id,expectedVersion:v}),claim=ops.claim(worker);
  ops.finish(worker,run.id,{generation:claim.run.generation,outcome:'result',result:JSON.stringify(body)});
  const a=quality.capture(owner,run.id);quality.review(reviewer,a.id,{digest:a.digest,checks,reason:'Synthetic general review'});return a;
 };
 return {store,owner,worker,reviewer,designerQA,approver,other,work,ops,quality,creative,task,project,draft};
}
const reviewInput=(a,patch={})=>({digest:a.digest,rubric,mandatory,evidence:'Synthetic visual review assertion, not real print QA',...patch});
const decision=(a,d='accept')=>({digest:a.digest,expectedVersion:a.task_version,decision:d,reason:'Synthetic final decision'});
test('failed creative preflight blocks acceptance even with perfect review; rework and new revision require fresh independent QA',t=>{
 const f=fixture(t),bad=structuredClone(layout);bad.elements[0].x=0;
 const a=f.draft(1,bad);assert.equal(f.creative.inspect(f.designerQA,a.id).pass,false);
 assert.throws(()=>f.creative.inspect(f.other,a.id),{status:404});
 assert.throws(()=>f.quality.decide(f.approver,a.id,decision(a)),{status:409});
 assert.equal(f.creative.review(f.designerQA,a.id,reviewInput(a)).decision,'BLOCKED');
 assert.throws(()=>f.quality.decide(f.approver,a.id,decision(a)),{status:409});
 f.quality.decide(f.approver,a.id,decision(a,'rework'));
 const b=f.draft(2,layout);
 assert.throws(()=>f.creative.review(f.owner,b.id,reviewInput(b)),{status:403});
 assert.throws(()=>f.quality.decide(f.approver,b.id,decision(b)),{status:409});
 assert.equal(f.creative.review(f.designerQA,b.id,reviewInput(b)).decision,'PASS');
 assert.throws(()=>f.quality.decide(f.designerQA,b.id,decision(b)),{status:409});
 assert.equal(f.quality.decide(f.approver,b.id,decision(b)).decision,'accept');
 assert.equal(f.work.listTasks(f.owner,f.project.id)[0].status,'completed');
});
test('unverified visual or rights check blocks perfect score and missing scores remain null',t=>{
 const f=fixture(t),a=f.draft(1,layout);
 const r=f.creative.review(f.designerQA,a.id,reviewInput(a,{mandatory:{...mandatory,assetRights:'UNVERIFIED'}}));assert.equal(r.score,100);assert.equal(r.decision,'BLOCKED');
 f.quality.decide(f.approver,a.id,decision(a,'rework'));
 const b=f.draft(2,layout);const s=f.creative.review(f.designerQA,b.id,reviewInput(b,{rubric:{...rubric,typography:null}}));assert.equal(s.score,null);assert.equal(s.decision,'BLOCKED');
});

test('three creative iterations exhaust the pilot limit, including automatic management queue',async t=>{
 const {Management}=await import('../src/management.mjs'),f=fixture(t);
 for(let v=1;v<=3;v++){
  const a=f.draft(v,layout);
  f.creative.review(f.designerQA,a.id,reviewInput(a,{mandatory:{...mandatory,visualInspection:'UNVERIFIED'}}));
  f.quality.decide(f.approver,a.id,decision(a,'rework'));
 }
 assert.throws(()=>f.ops.enqueue(f.owner,{taskId:f.task.id,expectedVersion:4}),{status:409});
 const employee=f.store.db.prepare("SELECT id FROM employee WHERE workspace='A' AND role_slot='G-R009'").get();
 const grantor=f.store.authenticate(f.store.provision({id:'new-grantor',workspace:'A',scopes:['people:grant']}));
 new People(f.store).grant(grantor,employee.id,{taskId:f.task.id,expectedVersion:4,expiresAt:Date.now()+600000,evidence:'Synthetic'});
 const manager=f.store.authenticate(f.store.provision({id:'manager-loop',workspace:'A',scopes:['management:operate']}));
 const management=new Management(f.store);assert.equal(management.tick(manager).queued.length,0);
 assert.ok(management.dashboard(f.owner).issues.some(i=>i.kind==='creative_limit'&&i.department==='B'));
 assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM run').get().n,3);
});
