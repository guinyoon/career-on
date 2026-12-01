import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Store,ENTERPRISE_SCHEMAS} from '../src/store.mjs';
import {inspectSchema} from '../src/schema-migration.mjs';

const root=resolve('.enterprise-data'),token=readFileSync(join(root,'gpt-founder.token'),'utf8').trim();
const store=new Store(root);
try{
 const principal=store.authenticate(token),scopes=new Set(JSON.parse(principal.scopes));
 assert.equal(principal.id,'local-founder-gpt');
 for(const scope of ['chat:read','chat:write','chat:manage','work:read','work:write','work:review','agent-account:read','agent-account:manage'])assert.ok(scopes.has(scope),'missing '+scope);
 const base='http://127.0.0.1:5186';
 const page=await fetch(base+'/messenger',{signal:AbortSignal.timeout(3000)});
 assert.equal(page.status,200,'messenger page unavailable');
 const html=await page.text();assert.ok(html.includes('AI 직원 배정 / GPT 업무'));
 const script=await fetch(base+'/gpt-workbench.js',{signal:AbortSignal.timeout(3000)});
 assert.equal(script.status,200,'GPT workbench module unavailable');
 const moduleText=await script.text();assert.ok(moduleText.includes('/api/gpt-handoffs'));
 const api=async path=>{
  const r=await fetch(base+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200,path+' HTTP '+r.status);return r.json();
 };
 const [assignmentData,handoffData,projectData,providerData,channelData]=await Promise.all([
  api('/api/ai-assignments'),api('/api/gpt-handoffs'),api('/api/projects'),api('/api/providers'),api('/api/chat/channels')
 ]);
 const assignments=assignmentData.assignments??[],handoffs=handoffData.handoffs??[],projects=projectData.projects??[];
 const channels=channelData.channels??[];
 assert.equal(assignments.length,14,'expected 14 current service-worker employee slots');
 const assignmentAudit=await api('/api/ai-assignments/'+encodeURIComponent(assignments[0].employeeId)+'/audit');assert.equal((assignmentAudit.history??[]).length,0);
 assert.ok(assignments.every(x=>x.selectable===false&&x.eligibilityReason==='employee_not_activated'),'service-worker identities must not be selectable as qualified GPT employees');
 assert.ok(assignments.every(x=>x.provider==='unassigned'),'migration must not auto-assign a provider');
 assert.equal(handoffs.length,0,'live GPT handoff history must start empty');
 assert.equal(channels.length,15,'GPT founder should see all existing company channels');
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM company_channel_member WHERE workspace=? AND principal_id=? AND revoked_at IS NULL').get(principal.workspace,principal.id).n,15);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM employee_ai_assignment').get().n,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM gpt_handoff').get().n,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM gpt_handoff_audit').get().n,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM employee_ai_assignment_audit').get().n,0);
 const schema=inspectSchema(store.db,ENTERPRISE_SCHEMAS);
 assert.ok(schema.version>=11,'GPT handoff schema V11 or later required');assert.equal(schema.missingObjects,0);
 assert.ok(store.db.prepare('PRAGMA integrity_check').all().every(x=>Object.values(x)[0]==='ok'));
 assert.equal(store.db.prepare('PRAGMA foreign_key_check').all().length,0);
 assert.equal(providerData.paidBudget,0);assert.equal(providerData.liveEnabled,false);
 assert.ok(providerData.providers.some(x=>x.id==='chatgpt_manual'));
 assert.ok(providerData.providers.some(x=>x.id==='openai_api'&&x.status==='blocked_zero_budget'));
 console.log(JSON.stringify({status:'live_gpt_smoke_passed',principalId:principal.id,schemaVersion:schema.version,employeeSlots:assignments.length,selectableEmployees:assignments.filter(x=>x.selectable).length,unqualifiedServiceWorkers:assignments.filter(x=>x.eligibilityReason==='employee_not_activated').length,assignedEmployees:assignments.filter(x=>x.provider!=='unassigned').length,activeInternalProjects:projects.filter(x=>x.kind==='internal'&&x.status==='active').length,gptHandoffs:handoffs.length,visibleChannels:channels.length,integrity:'ok',foreignKeyViolations:0,paidBudgetKrw:0,modelCalled:false,executionAuthorized:false,tokenPrinted:false},null,2));
}finally{store.close();}
