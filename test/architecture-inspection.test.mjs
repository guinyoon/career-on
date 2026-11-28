import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectArchitecture,architectureDocument} from '../src/architecture-inspection.mjs';
test('architecture inventory detects known debt and rejects new static cycles or missing module references',()=>{
 const a=inspectArchitecture();
 assert.ok(a.moduleCount>100);assert.ok(a.edgeCount>100);
 assert.deepEqual(a.missing,[]);
 const existing=new Set(['academy.mjs','people.mjs','revalidation.mjs']);
 assert.ok(a.cycles.every(c=>c.every(f=>existing.has(f))),'new cyclic dependency outside recorded legacy group');
 assert.ok(a.groups.every(g=>g.modules.every(m=>m.present)));
 const code=a.groups.find(g=>g.name==='Code automation').modules.find(m=>m.file==='tool-catalog.mjs');
 assert.ok(code.imports.every(f=>!['providers.mjs','model-routing.mjs','offline-model.mjs','server.mjs','worker-client.mjs'].includes(f)));
 assert.equal(a.modelCalled,false);assert.equal(a.productionVerified,false);
 for(const d of a.documents){const body=architectureDocument(d.id);assert.equal(body.publicationAuthorized,false);assert.ok(body.body.length>100);}
 assert.equal(architectureDocument('../AGENTS.md'),null);assert.equal(architectureDocument('auth.json'),null);
});
