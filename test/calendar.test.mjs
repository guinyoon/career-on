import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync,mkdirSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store,normalizeEvent } from '../src/store.mjs';
import { makeServer } from '../src/server.mjs';
import { WorkStore } from '../src/work.mjs';
const base={projectId:'SYNTHETIC-01',title:'Test event',kind:'finalist_event',dateKind:'day',start:'2026-12-05',sourceType:'official',sourceUrl:'https://example.org/rules',checkedAt:'2026-11-25T09:00:00+09:00',evidence:'Synthetic rule',condition:'finalist',attendance:'pending',status:'tentative'};
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'career-enterprise-test-'));
 const s=new Store(join(root,'enterprise'),{initialize:true});t.after(()=>{s.close();rmSync(root,{recursive:true,force:true});});
 const ta=s.provision({workspace:'A',id:'A-founder',scopes:['calendar:read','calendar:write']});
 const work=new WorkStore(s);work.transaction(()=>work.insertProject(s.authenticate(ta),base.projectId,{title:'Synthetic project',kind:'contest',department:'D',sourceUrl:'https://example.org/rules',notes:null,duplicateCandidate:null,status:'intake'}));
 const tb=s.provision({workspace:'B',id:'B-founder',scopes:['calendar:read','calendar:write']});
 const tr=s.provision({workspace:'A',id:'A-reader',scopes:['calendar:read']});
 return {s,ta,tb,tr,a:s.authenticate(ta),b:s.authenticate(tb),r:s.authenticate(tr),root};
}
test('no accidental personal data initialization',t=>{
 const root=mkdtempSync(join(tmpdir(),'career-boundary-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const personal=join(root,'personal');mkdirSync(personal);writeFileSync(join(personal,'personal.sqlite'),'unchanged');
 assert.throws(()=>new Store(personal,{initialize:true}),/new directory/);assert.throws(()=>new Store(personal));
});
test('unknown date and calendar ranges',t=>{
 const {s,a}=fixture(t);s.create(a,{...base,dateKind:'unknown',start:null});s.create(a,base);
 s.create(a,{...base,dateKind:'day',start:'2026-11-30',end:'2026-12-01'});
 assert.equal(s.list(a,'2026-12').length,3);assert.equal(s.list(a,'2026-11').length,2);
 assert.throws(()=>normalizeEvent({...base,dateKind:'unknown'}));assert.throws(()=>normalizeEvent({...base,start:'2026-02-30'}));
});
test('internal project milestones are first-class calendar events',()=>{
 const milestone=normalizeEvent({...base,kind:'milestone',dateKind:'day',start:'2026-12-12',sourceType:'internal',sourceUrl:null,checkedAt:null,evidence:null,condition:'none',attendance:'not_required',status:'confirmed'});
 assert.equal(milestone.kind,'milestone');assert.equal(milestone.startDay,'2026-12-12');assert.equal(milestone.status,'confirmed');
 assert.throws(()=>normalizeEvent({...base,kind:'milestone',sourceType:'portal',status:'confirmed'}),/portal/);
});
test('offset required; KST date correct',()=>{
 assert.equal(normalizeEvent({...base,dateKind:'time',start:'2026-11-30T16:00:00Z'}).startDay,'2026-12-01');
 assert.throws(()=>normalizeEvent({...base,dateKind:'time',start:'2026-12-01T01:00:00'}));
});
test('conditional attendance and official source gates',()=>{
 assert.throws(()=>normalizeEvent({...base,attendance:'accepted',status:'confirmed'}),/result evidence/);
 assert.throws(()=>normalizeEvent({...base,condition:'none'}),/conditional/);
 assert.throws(()=>normalizeEvent({...base,sourceType:'portal',status:'confirmed'}),/portal/);
 assert.throws(()=>normalizeEvent({...base,sourceUrl:null}),/official/);
 assert.equal(normalizeEvent({...base,attendance:'accepted',status:'confirmed',resultEvidence:'Synthetic finalist result'}).attendance,'accepted');
});
test('workspace and scope isolation; revision history',t=>{
 const {s,a,b,r}=fixture(t);const e=s.create(a,base);
 assert.equal(s.list(b,'2026-12').length,0);assert.equal(s.list(r,'2026-12').length,1);
 assert.throws(()=>s.update(b,e.id,1,base),{status:404});assert.throws(()=>s.history(b,e.id),{status:404});
 assert.throws(()=>s.create(r,base),{status:403});assert.throws(()=>s.authenticate('personal-token'),{status:401});
 const next=s.update(a,e.id,1,{...base,start:'2026-12-06'});assert.equal(next.version,2);
 assert.throws(()=>s.update(a,e.id,1,base),{status:409});assert.equal(s.history(a,e.id).length,2);
 s.revoke(a.id);assert.throws(()=>s.list(a,'2026-12'),{status:403});
});
test('HTTP boundary, bad input and no token leakage',async t=>{
 const {s,ta,tb,tr}=fixture(t);const server=makeServer(s);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>server.close(ok)));
 const root='http://127.0.0.1:'+server.address().port;
 const api=(token,method='GET',body,extra={})=>fetch(root+'/api/calendar?month=2026-12',{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...extra},body:body?JSON.stringify(body):undefined});
 assert.equal((await api(null)).status,401);
 assert.equal((await api(ta,'GET',null,{Origin:'https://other.example'})).status,403);
 assert.equal((await api(tr,'POST',base)).status,403);
 assert.equal((await api(ta,'POST',{...base,workspace:'B'})).status,400);
 const create=await api(ta,'POST',base);assert.equal(create.status,201);assert.ok(!(await create.text()).includes(ta));
 assert.equal((await (await api(tb)).json()).events.length,0);
 assert.equal((await (await api(ta)).json()).events.length,1);
 const page=await fetch(root);assert.equal(page.status,200);assert.match(await page.text(),/기업 일정/);assert.equal(page.headers.get('cache-control'),'no-store');
});
