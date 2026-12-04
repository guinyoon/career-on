import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {validateContract} from '../src/contract-validate.mjs';
for(const name of ['portfolio-evidence','portfolio-experience-candidate','portfolio-tool'])for(const kind of ['valid','invalid'])test(name+' '+kind+' fixtures',()=>{
 const base=new URL('../contracts/v1/fixtures/'+kind+'/'+name+'/',import.meta.url);
 for(const file of readdirSync(base))assert.equal(validateContract(name,JSON.parse(readFileSync(new URL(file,base)))),kind==='valid',file);
});

test('portfolio.build never accepts published/private archive data in its result envelope',()=>{
 const samples=JSON.parse(readFileSync(new URL('../contracts/v1/commands/fixtures/io.json',import.meta.url)));
 const sample=samples.find(x=>x.command==='portfolio.build'&&x.direction==='result');
 assert.equal(validateContract('command-io',sample),true);
 for(const data of [{draftId:'draft-fixture',state:'PUBLISHED',visibility:'public'},{draftId:'draft-fixture',state:'DRAFT',visibility:'private',rawArchive:'synthetic'}])assert.equal(validateContract('command-io',{...sample,value:{...sample.value,data}}),false);
});
