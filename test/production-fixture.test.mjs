import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {fixtureGate,validateFixtureReceipt} from '../src/production-fixture.mjs';
test('synthetic production gate fails closed on stale, heat, unknown, low memory',()=>{
 const now=123456,s={at:now,ac:true,cpuTempC:60,cpuPercent:10,ramFreeMiB:5000,diskFreeMiB:50000};
 assert.equal(fixtureGate(s,now).allowed,true);
 for(const bad of [{...s,at:now-16000},{...s,cpuTempC:75},{...s,cpuTempC:null},{...s,ramFreeMiB:2048},{...s,ac:null},{...s,cpuPercent:NaN}])assert.equal(fixtureGate(bad,now).allowed,false);
});
test('receipt requires actual matching bytes, exact names and versions, never production approval',()=>{
 const data=Buffer.from('synthetic'),sha256=createHash('sha256').update(data).digest('hex');
 const r={kind:'synthetic_production_fixture',versions:{'python-docx':'1.2.0','python-pptx':'1.0.2',reportlab:'5.1.2',openpyxl:'3.1.5',Pillow:'13.0.0',pypdf:'7.1.1'},files:['fixture.docx','fixture.pdf','fixture.png','fixture.pptx','fixture.xlsx'].map(name=>({name,bytes:data.length,sha256})),contentRoundtrip:true,layoutVerified:false,productionAuthorized:false,externalAuthorized:false};
 assert.equal(validateFixtureReceipt(r,()=>data).productionAuthorized,false);
 assert.throws(()=>validateFixtureReceipt(r,()=>Buffer.from('wrong')));
 assert.throws(()=>validateFixtureReceipt({...r,productionAuthorized:true},()=>data));
 assert.throws(()=>validateFixtureReceipt({...r,versions:{}},()=>data));
});
