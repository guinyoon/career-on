// IN-006 internal experiment, not production or AI output. All times KST.
const minutes=s=>typeof s==='string'&&/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.split(':')[0])*60+Number(s.split(':')[1]):null;
const DAY=86400000;
function classify(f,request){
 const unknown=reason=>({id:f.id,state:'unknown',reason,source:f.source,observedAt:f.observedAt});
 if(!Number.isSafeInteger(f.observedAt)||f.observedAt>request.now||request.now-f.observedAt>DAY||!f.source)return unknown('stale_or_missing_evidence');
 if(!Array.isArray(f.closedDays)||!Array.isArray(f.exceptionDates)||f.exceptionDates.some(x=>typeof x!=='string'))return unknown('closure_rules_unknown');
 if(f.exceptionDates.includes(request.day)||f.closedDays.includes(request.weekday))return {id:f.id,state:'closed',reason:'documented_closure',source:f.source,observedAt:f.observedAt};
 const window=request.weekday===0||request.weekday===6?f.weekend:f.weekday;
 const a=minutes(window?.start),b=minutes(window?.end),t=minutes(request.time);
 if(a===null||b===null||a>=b||t===null)return unknown('hours_unknown');
 return {id:f.id,state:t>=a&&t<b?'scheduled_open':'closed',reason:'published_hours',source:f.source,observedAt:f.observedAt};
}
export function recoveryGuide(facilities,{targetId,day,time,now}){
 if(!Array.isArray(facilities)||facilities.length>100||typeof targetId!=='string'||!Number.isSafeInteger(now)||typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||minutes(time)===null)throw Error('bounded KST request required');
 const date=new Date(day+'T00:00:00+09:00');
 if(!Number.isFinite(+date)||new Date(+date+32400000).toISOString().slice(0,10)!==day)throw Error('invalid day');
 if(new Set(facilities.map(f=>f.id)).size!==facilities.length)throw Error('duplicate facility');
 const target=facilities.find(f=>f.id===targetId);if(!target)throw Error('unknown target');
 const req={day,weekday:new Date(+date+32400000).getUTCDay(),time,now};
 const original=classify(target,req);
 const alternatives=facilities.filter(f=>f.id!==targetId&&f.type===target.type).map(f=>classify(f,req)).filter(r=>r.state==='scheduled_open').sort((a,b)=>a.id.localeCompare(b.id)).slice(0,3);
 return {original,alternatives,reservationConfirmed:false,realTimeAvailabilityVerified:false,modelCalled:false,requiresOfficialConfirmation:true};
}
