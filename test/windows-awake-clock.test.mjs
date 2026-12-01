import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {startWindowsAwakeClock} from '../src/windows-awake-clock.mjs';
import {ManualOperation} from '../src/manual-company-portal.mjs';

test('Windows-only clock refuses unsupported platforms',async()=>{
 await assert.rejects(startWindowsAwakeClock({platform:'linux'}),/Windows unbiased interrupt clock required/);
});

test('real QueryUnbiasedInterruptTime helper returns a live monotonic awake-time sample',{
 skip:process.env.GUINYOON_WINDOWS_AWAKE_CLOCK_TEST!=='1',
 timeout:10000
},async t=>{
 const clock=await startWindowsAwakeClock();
 t.after(()=>clock.close());
 const first=clock.read();
 const operation=new ManualOperation({run:()=>({at:Date.now(),queued:0,openIssues:0,modelCalled:false,externalAuthorized:false,paidBudget:0,productionAuthorized:false}),awakeClock:()=>clock.read(),sleepDetection:'windows_unbiased_interrupt_time'});
 operation.start();operation.pulse();assert.equal(operation.status().state,'running');
 await sleep(700);
 const second=clock.read();
 assert.ok(Number.isSafeInteger(first)&&first>=0);
 assert.ok(Number.isSafeInteger(second)&&second>first);
 await sleep(700);
 const third=clock.read();
 assert.ok(third>second);
 operation.pulse();assert.equal(operation.status().state,'running');operation.stop();
 clock.close();
 assert.throws(()=>clock.read(),/unavailable/);
});
