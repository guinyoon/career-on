import test from 'node:test';import assert from 'node:assert/strict';import {recoveryGuide} from '../experiments/in006/facility-recovery.mjs';
const now=Date.parse('2026-11-26T12:00:00+09:00'),day='2026-11-26';
const base={type:'gym',observedAt:now-1000,source:'synthetic://fixture',closedDays:[],exceptionDates:[],weekday:{start:'09:00',end:'18:00'},weekend:{start:'10:00',end:'16:00'}};
const cases=[
 ['open',{},day,'12:00','scheduled_open'],['before',{},day,'08:59','closed'],['start',{},day,'09:00','scheduled_open'],['end',{},day,'18:00','closed'],['after',{},day,'19:00','closed'],
 ['weekly closure',{closedDays:[4]},day,'12:00','closed'],['exception',{exceptionDates:[day]},day,'12:00','closed'],['unknown closure',{closedDays:null},day,'12:00','unknown'],
 ['stale',{observedAt:now-86400001},day,'12:00','unknown'],['future',{observedAt:now+1},day,'12:00','unknown'],['missing source',{source:null},day,'12:00','unknown'],
 ['weekend',{},'2026-11-28','10:00','scheduled_open'],['weekend before',{},'2026-11-28','09:00','closed'],['weekend end',{},'2026-11-28','16:00','closed'],
 ['weekend missing',{weekend:null},'2026-11-28','12:00','unknown'],['invalid hour',{weekday:{start:'25:00',end:'18:00'}},day,'12:00','unknown'],['overnight unsupported',{weekday:{start:'22:00',end:'06:00'}},day,'12:00','unknown'],
 ['unparseable exceptions',{exceptionDates:[null]},day,'12:00','unknown'],['unparseable observation',{observedAt:'now'},day,'12:00','unknown'],['missing hours',{weekday:null},day,'12:00','unknown']
];
for(const [name,change,date,time,state] of cases)test('IN006 synthetic '+name,()=>{const r=recoveryGuide([{...base,id:'target',...change},{...base,id:'other'},{...base,id:'unrelated',type:'pool'},{...base,id:'stale',observedAt:now-86400001}],{targetId:'target',day:date,time,now});assert.equal(r.original.state,state);assert.ok(r.alternatives.every(x=>x.id==='other'&&x.state==='scheduled_open'));assert.equal(r.reservationConfirmed,false);assert.equal(r.requiresOfficialConfirmation,true);assert.equal(r.modelCalled,false);});
test('invalid dates and duplicate ids fail closed',()=>{const req={targetId:'a',day,time:'12:00',now};assert.throws(()=>recoveryGuide([{...base,id:'a'},{...base,id:'a'}],req));assert.throws(()=>recoveryGuide([{...base,id:'a'}],{...req,day:'2026-02-30'}));});
