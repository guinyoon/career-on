// Read-only planner. No process launch, configuration change or external transmission.
export const POLICY=Object.freeze({maxAgeMs:15000,idleSeconds:900,nightStart:0,nightEnd:7,minFreeRamMiB:2048,minFreeDiskMiB:5120,maxCpuTemp:80,maxGpuTemp:80});
const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const nullable=(v,min,max)=>v===null||number(v,min,max);
export function validateSample(s){
 const fields=['at','cpuPercent','ramTotalMiB','ramFreeMiB','diskFreeMiB','gpuPercent','cpuTempC','gpuTempC','idleSeconds','ac','batteryPercent'];
 if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).sort().join(',')!==fields.sort().join(','))throw Error('invalid sample fields');
 if(!Number.isSafeInteger(s.at)||s.at<0||!nullable(s.cpuPercent,0,100)||!number(s.ramTotalMiB,1,1e9)||!number(s.ramFreeMiB,0,s.ramTotalMiB)||!nullable(s.diskFreeMiB,0,1e12)||!nullable(s.gpuPercent,0,100)||!nullable(s.cpuTempC,0,150)||!nullable(s.gpuTempC,0,150)||!nullable(s.idleSeconds,0,1e9)||!(s.ac===null||typeof s.ac==='boolean')||!nullable(s.batteryPercent,0,100))throw Error('invalid sample values');
 return {...s};
}
export function recommend(input,{now=Date.now(),enabled=false,nightAllowed=false,stop=false}={}){
 const blocked=(reason)=>({mode:'blocked',reason,cpuBudgetPercent:0,gpuTargetPercent:0,executionAuthorized:false});
 let s;try{s=validateSample(input)}catch{return blocked('invalid_sample')}
 if(!enabled||stop)return blocked('disabled');
 if(!Number.isSafeInteger(now)||now-s.at>POLICY.maxAgeMs||s.at>now+1000)return blocked('stale_sample');
 if(s.cpuPercent===null||s.diskFreeMiB===null||s.idleSeconds===null||s.ac!==true)return blocked('power_or_telemetry_unknown');
 if(s.ramFreeMiB<POLICY.minFreeRamMiB||s.diskFreeMiB<POLICY.minFreeDiskMiB)return blocked('low_capacity');
 if(s.cpuTempC!==null&&s.cpuTempC>=POLICY.maxCpuTemp||s.gpuTempC!==null&&s.gpuTempC>=POLICY.maxGpuTemp)return blocked('temperature_limit');
 if(s.cpuPercent>=70||s.gpuPercent!==null&&s.gpuPercent>=80)return blocked('host_busy');
 const hour=new Date(now+9*3600000).getUTCHours();
 const night=hour>=POLICY.nightStart&&hour<POLICY.nightEnd;
 const idle=s.idleSeconds>=POLICY.idleSeconds;
 const cpuSafe=s.cpuTempC!==null;
 const gpuSafe=s.gpuPercent!==null&&s.gpuTempC!==null;
 const mode=!idle?'active':night&&nightAllowed&&cpuSafe?'night':cpuSafe?'idle':'eco';
 const cpuCap=mode==='night'?60:mode==='idle'?30:10;
 return {mode,reason:cpuSafe?'within_proposed_policy':'cpu_temperature_unknown',cpuBudgetPercent:Math.max(0,Math.min(cpuCap,70-s.cpuPercent)),gpuTargetPercent:idle&&gpuSafe&&cpuSafe?Math.max(0,Math.min(mode==='night'?60:30,80-s.gpuPercent)):0,executionAuthorized:false};
}
