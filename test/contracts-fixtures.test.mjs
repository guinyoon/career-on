// Consumers in other repositories rely on both the layout and the validation
// results of these shared fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateContract} from '../src/contract-validate.mjs';

const root=resolve(fileURLToPath(new URL('../contracts/v1/',import.meta.url)));
const fixtures=join(root,'fixtures');
const contracts=['candidate','opportunity','prep-request','proposal','decision','event','activity','extension-manifest','planning-kit','project-provision-request','command-io','portfolio-evidence','portfolio-experience-candidate','portfolio-tool'];
const readJson=path=>JSON.parse(readFileSync(path,'utf8'));
const schemaFiles=()=>readdirSync(root).filter(name=>name.endsWith('.schema.json')).sort();
const contractNames=()=>schemaFiles().map(name=>name.slice(0,-'.schema.json'.length)).filter(name=>name!=='common');
const dirs=path=>readdirSync(path,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort();
const jsonFiles=path=>readdirSync(path).filter(name=>name.endsWith('.json')).sort();

test('every expected contract has a schema file and there are no unexpected ones',()=>{
 assert.deepEqual(contractNames(),[...contracts].sort());
 assert.ok(schemaFiles().includes('common.schema.json'));
});

test('every schema parses and declares draft 2020-12 $schema and a matching $id',()=>{
 for(const name of schemaFiles()){
  const schema=readJson(join(root,name));
  assert.equal(schema.$schema,'https://json-schema.org/draft/2020-12/schema',name);
  assert.equal(typeof schema.$id,'string',name);
  assert.ok(schema.$id.endsWith('/contracts/v1/'+name),name+' $id must end with its own path');
 }
});

test('relative $ref targets name an existing whole schema or $defs entry',()=>{
 const common=readJson(join(root,'common.schema.json'));
 const refs=[];
 const walk=(node,file)=>{
  if(Array.isArray(node))node.forEach(child=>walk(child,file));
  else if(node&&typeof node==='object')for(const [key,value] of Object.entries(node)){
   if(key==='$ref')refs.push([file,value]);else walk(value,file);
  }
 };
 for(const name of schemaFiles())walk(readJson(join(root,name)),name);
 assert.ok(refs.length>0);
 for(const [file,ref] of refs){
  const match=/^\.\/([a-z-]+\.schema\.json)(?:#\/\$defs\/([A-Za-z0-9]+))?$/.exec(ref);
  assert.ok(match,file+': unsupported $ref '+ref);
  assert.ok(schemaFiles().includes(match[1]),file+': missing '+match[1]);
  const target=match[1]==='common.schema.json'?common:readJson(join(root,match[1]));
  if(match[2]) assert.ok(target.$defs&&Object.hasOwn(target.$defs,match[2]),file+': missing def '+ref);
  else assert.equal(target.$schema,'https://json-schema.org/draft/2020-12/schema',file+': invalid document '+ref);
 }
});

test('every fixture folder matches a schema and every contract has valid and invalid fixtures',()=>{
 assert.deepEqual(dirs(fixtures),['invalid','valid']);
 for(const kind of ['valid','invalid']){
  const folders=dirs(join(fixtures,kind));
  for(const folder of folders)assert.ok(contractNames().includes(folder),kind+'/'+folder+' has no matching schema');
  for(const contract of contracts){
   assert.ok(folders.includes(contract),'missing fixtures/'+kind+'/'+contract);
   assert.ok(jsonFiles(join(fixtures,kind,contract)).length>=1,'no fixture in '+kind+'/'+contract);
  }
  const loose=readdirSync(join(fixtures,kind)).filter(name=>statSync(join(fixtures,kind,name)).isFile());
  assert.deepEqual(loose,[],'fixtures must live in per-contract folders');
 }
});

test('every fixture parses as a JSON object, and valid fixtures carry schemaVersion 1',()=>{
 let count=0;
 for(const kind of ['valid','invalid'])for(const contract of dirs(join(fixtures,kind)))for(const name of jsonFiles(join(fixtures,kind,contract))){
  const value=readJson(join(fixtures,kind,contract,name));
  assert.equal(typeof value,'object',kind+'/'+contract+'/'+name);
  if(kind==='valid') assert.equal(value.schemaVersion,1,kind+'/'+contract+'/'+name);
  count++;
 }
 assert.ok(count>=16);
});

test('required scenario fixtures exist with the intended shape',()=>{
 const valid=(contract,name)=>readJson(join(fixtures,'valid',contract,name));
 const invalid=(contract,name)=>readJson(join(fixtures,'invalid',contract,name));
 const first=valid('opportunity','revision-1.json'),second=valid('opportunity','revision-2-deadline-changed.json');
 assert.equal(first.opportunityId,second.opportunityId);
 assert.deepEqual([first.revision,second.revision],[1,2]);
 assert.notDeepEqual(first.deadlines,second.deadlines);
 const batch=valid('candidate','batch.json'),collision=valid('candidate','batch-collision-same-id-different-payload.json');
 assert.equal(batch.batchId,collision.batchId);
 assert.notDeepEqual(batch,collision);
 const precisions=valid('opportunity','date-only-and-datetime-deadlines.json').deadlines.map(deadline=>deadline.precision).sort();
 assert.deepEqual(precisions,['date','minute']);
 assert.ok(first.eligibility.some(item=>item.verification==='unknown'&&item.value===null));
 assert.equal(Object.hasOwn(invalid('extension-manifest','missing-display-name.json'),'displayName'),false);
 const personal=invalid('decision','personal-fields.json');
 assert.ok(Object.hasOwn(personal,'name')&&Object.hasOwn(personal,'email'));
 assert.ok(invalid('opportunity','deadline-with-d-day.json').deadlines.some(deadline=>Object.hasOwn(deadline,'dDay')));
});

test('scenario inputs point at existing valid fixtures',()=>{
 const scenarios=readJson(join(fixtures,'scenarios.json'));
 assert.ok(Array.isArray(scenarios)&&scenarios.length>0);
 for(const scenario of scenarios){
  assert.ok(contracts.includes(scenario.schema));
  assert.equal(scenario.inputs.length,scenario.expected.length);
  for(const input of scenario.inputs){
   assert.ok(input.startsWith('valid/'+scenario.schema+'/'),input);
   assert.equal(validateContract(scenario.schema,readJson(join(fixtures,input))),true,input);
  }
 }
});

for (const kind of ['valid','invalid']) {
 for (const contract of contracts) {
  for (const name of jsonFiles(join(fixtures,kind,contract))) {
   const fixture=join(kind,contract,name);
   test('contract fixture '+fixture,()=>{
    assert.equal(validateContract(contract,readJson(join(fixtures,fixture))),kind==='valid');
   });
  }
 }
}

test('contract formats reject normalized invalid dates, timestamps and web URLs',()=>{
 const event=readJson(join(fixtures,'valid','event','opportunity-revised.json'));
 for(const occurredAt of ['2024-02-29T12:00:00+09:00','2016-12-31T23:59:60Z','2017-01-01T08:59:60+09:00']){
  assert.equal(validateContract('event',{...event,occurredAt}),true,occurredAt);
 }
 for(const occurredAt of ['2023-02-29T12:00:00+09:00','2024-02-29T24:00:00Z','2024-02-29T12:00:00+09:60','2024-02-29T12:00:60Z']){
  assert.equal(validateContract('event',{...event,occurredAt}),false,occurredAt);
 }
 const batch=readJson(join(fixtures,'valid','candidate','batch.json'));
 const withUrl=sourceUrl=>({...batch,candidates:[{...batch.candidates[0],sourceUrl}]});
 assert.equal(validateContract('candidate',withUrl('https://[::1]/%EA%B3%B5%EA%B3%A0?q=a%20b#part')),true);
 for(const sourceUrl of ['https:///example.org/post','https://example.org/%xx','https://example.org/공고','https://example.org/[x]','https://example.org/?x=[a]']){
  assert.equal(validateContract('candidate',withUrl(sourceUrl)),false,sourceUrl);
 }
 assert.equal(validateContract('candidate',{...batch,schemaVersion:2}),false);
 const {schemaVersion,...missingVersion}=batch;
 assert.equal(validateContract('candidate',missingVersion),false);
 assert.throws(()=>validateContract('../unknown',{}),/Unknown v1 contract/);
});
