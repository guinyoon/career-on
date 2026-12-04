import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import {startPlugin} from '../src/runtime.mjs';
import {createPluginController} from '../src/core.mjs';
import {createActivityLedger} from '../../../src/activity-ledger.mjs';

const brief={projectId:'PRJ-1',projectVersion:1,digest:'a'.repeat(64),approved:true,body:{
  deadlineKst:'2026-12-31T18:00+09:00',submissionFormat:'Synthetic PDF',requirements:'Synthetic requirements',
  judgingCriteria:[]}};
const binding={projectId:'PRJ-1',fileKey:'SyntheticFile',taskId:null,actorRef:'opaque:actor',aiAssisted:'unknown'};
const config={type:'configure',requestId:1,raw:JSON.stringify(brief),binding};

test('UI bridge requires explicit confirmation and does not expose errors or perform implicit saves',async()=>{
  const messages=[];let calls=0;
  const api={fileKey:'SyntheticFile',showUI:()=>{},ui:{postMessage:message=>messages.push(message)},
    saveVersionHistoryAsync:async()=>{calls++;return{id:'v1'};}};
  startPlugin(api,'synthetic-html');
  await api.ui.onmessage(config);
  assert.equal(messages.at(-1).type,'configured');assert.equal(calls,0);
  await api.ui.onmessage({type:'save',requestId:2,confirmed:false});
  assert.equal(messages.at(-1).type,'error');assert.equal(calls,0);
  await api.ui.onmessage({type:'save',requestId:3,confirmed:true});
  assert.equal(messages.at(-1).type,'receipt');assert.equal(calls,1);
  await api.ui.onmessage({type:'recover',requestId:4});
  assert.equal(messages.at(-1).receipt.items[0].activityId,'figma:version:SyntheticFile:v1');
  await api.ui.onmessage({type:'unknown',requestId:5,token:'synthetic-secret'});
  assert.equal(messages.at(-1).code,'unsupported_message');
  assert.equal(JSON.stringify(messages).includes('synthetic-secret'),false);
  await api.ui.onmessage({type:'save',requestId:3,confirmed:true});
  assert.equal(calls,1,'replayed confirmation never creates a second version');
});

test('version receipt matches the real F1 contract and replay preserves first declaration',async()=>{
  const controller=createPluginController({fileKey:'SyntheticFile',saveVersionHistoryAsync:async()=>({id:'version-1'})},
    {clock:()=>Date.parse('2026-12-04T00:00:00Z')});
  controller.configure(JSON.stringify(brief),binding);
  const receipt=await controller.save();
  const db=new DatabaseSync(':memory:');
  try{
    const ledger=createActivityLedger(db);
    assert.equal(ledger.ingest({workspace:'A',projectId:'PRJ-1',items:receipt.items}).accepted,1);
    assert.equal(ledger.ingest({workspace:'A',projectId:'PRJ-1',items:receipt.items}).duplicates,1);
    const conflict=ledger.ingest({workspace:'A',projectId:'PRJ-1',items:[{...receipt.items[0],aiAssisted:true}]});
    assert.equal(conflict.rejected.length,1);
    assert.equal(ledger.list({workspace:'A',projectId:'PRJ-1'}).items[0].aiAssisted,'unknown');
  }finally{db.close();}
});

test('offline build is deterministic, requires assigned ID for a real manifest, and boots with fake Figma',()=>{
  const root=mkdtempSync(join(tmpdir(),'figma-build-'));
  try{
    const a=join(root,'a'),b=join(root,'b');
    const build=out=>execFileSync(process.execPath,['apps/figma-plugin/build.mjs','--out',out],{stdio:'pipe'});
    build(a);build(b);
    for(const file of ['code.js','ui.html','manifest.template.json']) assert.equal(readFileSync(join(a,file),'utf8'),readFileSync(join(b,file),'utf8'));
    const manifest=JSON.parse(readFileSync(join(a,'manifest.template.json'),'utf8'));
    assert.equal(manifest.id,undefined);
    assert.deepEqual(manifest.networkAccess.allowedDomains,['none']);
    assert.equal(manifest.documentAccess,'dynamic-page');assert.equal(manifest.enablePrivatePluginApi,true);
    let ready;
    const api={fileKey:'SyntheticFile',showUI:()=>{},ui:{postMessage:message=>ready=message}};
    vm.runInNewContext(readFileSync(join(a,'code.js'),'utf8'),{figma:api,__html__:'synthetic-html'});
    assert.equal(ready.type,'ready');assert.equal(typeof api.ui.onmessage,'function');
    assert.throws(()=>execFileSync(process.execPath,['apps/figma-plugin/build.mjs','--out',join(root,'bad'),'--id','not-assigned'],{stdio:'pipe'}));
  }finally{rmSync(root,{recursive:true,force:true});}
});
