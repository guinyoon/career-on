// Forecast only; no ledger mutation, loans, payments or verified cash observations.
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
const money=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000000;
export function normalizeCashflow(v){
 if(!exact(v,['initialCashKrw','reserveKrw','months','revenueReductionBps','costIncreaseBps'])||!money(v.initialCashKrw)||!money(v.reserveKrw)||!Array.isArray(v.months)||v.months.length<1||v.months.length>12||![v.revenueReductionBps,v.costIncreaseBps].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10000))throw Error('bounded forecast scenario required');
 const months=v.months.map((m,i)=>{
  if(!exact(m,['month','receiptsKrw','operatingPaymentsKrw','oneTimePaymentsKrw'])||m.month!==i+1||![m.receiptsKrw,m.operatingPaymentsKrw,m.oneTimePaymentsKrw].every(money))throw Error('invalid consecutive month');
  return {month:m.month,receiptsKrw:m.receiptsKrw,operatingPaymentsKrw:m.operatingPaymentsKrw,oneTimePaymentsKrw:m.oneTimePaymentsKrw};
 });
 return {initialCashKrw:v.initialCashKrw,reserveKrw:v.reserveKrw,months,revenueReductionBps:v.revenueReductionBps,costIncreaseBps:v.costIncreaseBps};
}
export function forecastCashflow(input){
 const v=normalizeCashflow(input);
 function scenario(stress){
  let cash=v.initialCashKrw,receipts=0,payments=0,minCash=cash;
  const rows=v.months.map(m=>{
   const received=stress?Math.floor(m.receiptsKrw*(10000-v.revenueReductionBps)/10000):m.receiptsKrw;
   const paid=stress?Math.ceil((m.operatingPaymentsKrw+m.oneTimePaymentsKrw)*(10000+v.costIncreaseBps)/10000):m.operatingPaymentsKrw+m.oneTimePaymentsKrw;
   const net=received-paid;cash+=net;receipts+=received;payments+=paid;minCash=Math.min(minCash,cash);
   return {month:m.month,netCashKrw:net,endingCashKrw:cash};
  });
  const firstShortfallMonth=v.initialCashKrw<v.reserveKrw?0:rows.find(m=>m.endingCashKrw<v.reserveKrw)?.month??null;
  const firstNegativeMonth=rows.find(m=>m.endingCashKrw<0)?.month??null;
  return {endingCashKrw:cash,minimumCashKrw:minCash,totalReceiptsKrw:receipts,totalPaymentsKrw:payments,firstShortfallMonth,firstNegativeMonth,reserveGapKrw:Math.max(0,v.reserveKrw-minCash),months:rows};
 }
 return {base:scenario(false),stress:scenario(true),horizonMonths:v.months.length,actualBalanceVerified:false,financingAuthorized:false,assumptions:{revenueReductionBps:v.revenueReductionBps,costIncreaseBps:v.costIncreaseBps}};
}
