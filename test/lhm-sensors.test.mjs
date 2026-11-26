import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,utimesSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {parseSensorRows,readLhmSensors} from '../src/lhm-sensors.mjs';
const now=Date.parse('2026-11-26T15:13:24+09:00'),header=',/intelcpu/0/temperature/0,/intelcpu/0/temperature/18,/intelcpu/0/power/0',names='Time,"Core Max","CPU Package","CPU Package"',row='11/26/2026 15:13:22,81,76,22.7';
test('actual LHM format uses hottest core/package, never CPU package power',()=>{
 const r=parseSensorRows(header,names,row,now);assert.equal(r.cpuTempC,81);assert.equal(r.cpuPackageC,76);assert.equal(r.gpuTempC,null);
 for(const bad of [row.replace(',81,',',,'),row.replace(',76,',',0,'),row.replace('15:13:22','15:13:00'),row.replace('15:13:22','15:14:22'),row+',1'])assert.equal(parseSensorRows(header,names,bad,now).cpuTempC,null);
});
test('latest local log, unfinished tail and stale rotation fail closed',async t=>{
 const root=mkdtempSync(join(tmpdir(),'lhm-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const f=join(root,'LibreHardwareMonitorLog-2026-11-26-1.csv');writeFileSync(f,[header,names,row,'11/26/2026 15:13:23,'].join('\r\n'));utimesSync(f,now/1000,now/1000);
 assert.equal((await readLhmSensors({root,now})).cpuTempC,81);
 const newer=join(root,'LibreHardwareMonitorLog-2026-11-26-2.csv');writeFileSync(newer,header+'\n'+names+'\n');utimesSync(newer,now/1000,now/1000);
 assert.equal((await readLhmSensors({root,now})).cpuTempC,null);
 assert.equal((await readLhmSensors({root,now:now+20000})).cpuTempC,null);
});
