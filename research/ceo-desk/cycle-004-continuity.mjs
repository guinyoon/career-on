// Research fixture only. Tests minimum viable community service in one operating period.
// All money values are integer KRW, time integer minutes. Inputs require verified consent/qualification.
export function assess({services,people,budget,absent=[]}){
 const int=(n)=>Number.isSafeInteger(n)&&n>=0;
 if(!Array.isArray(services)||!services.length||services.length>8||!Array.isArray(people)||people.length>8||!int(budget)||!Array.isArray(absent))throw Error('invalid input');
 const unique=xs=>new Set(xs.map(x=>x.id)).size===xs.length;
 if(!unique(services)||!unique(people)||absent.some(id=>!people.some(p=>p.id===id)))throw Error('invalid IDs');
 for(const s of services)if(typeof s.id!=='string'||!s.id||!int(s.minutes)||s.minutes===0||!int(s.fixedCost)||typeof s.skill!=='string'||!s.skill)throw Error('invalid service');
 for(const p of people)if(typeof p.id!=='string'||!p.id||!Array.isArray(p.skills)||!int(p.minutes)||!int(p.costPerMinute)||![true,false,null].includes(p.consent))throw Error('invalid person');
 const available=people.filter(p=>!absent.includes(p.id));
 if(available.some(p=>p.consent===null))return {status:'UNKNOWN',reason:'consent_unverified'};
 const usable=available.filter(p=>p.consent===true);
 const remaining=Object.fromEntries(usable.map(p=>[p.id,p.minutes]));
 let best=null;
 function dfs(i,cost,plan){
   if(cost>budget)return;
   if(i===services.length){if(!best||cost<best.cost)best={cost,plan:[...plan]};return;}
   const s=services[i];
   for(const p of usable){
     if(!p.skills.includes(s.skill)||remaining[p.id]<s.minutes)continue;
     remaining[p.id]-=s.minutes;
     dfs(i+1,cost+s.fixedCost+s.minutes*p.costPerMinute,[...plan,{service:s.id,person:p.id}]);
     remaining[p.id]+=s.minutes;
   }
 }
 dfs(0,0,[]);
 return best?{status:'FEASIBLE_IN_FIXTURE',...best}:{status:'INFEASIBLE_IN_FIXTURE',reason:'no_assignment_within_constraints'};
}
