// Treasury research only. Pure hypothetical KRW ledger; no brokerage, quotes or statutory tax engine.
export const PAPER_CAPITAL_KRW=10000000;
export const PAPER_MANDATE=Object.freeze({projectType:'optional_future_research',companyLaunchDependency:false,operating:false,department:'I',owner:'I-R001',reconciliation:'I-R002',evidence:'I-R003',cost:'I-R004',budgetRisk:'I-R005',analysis:'I-R006',independentAudit:'J',initialVirtualCapitalKrw:PAPER_CAPITAL_KRW,horizon:'one year',realTradingAuthorized:false,realFundingAuthorizedKrw:0});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const symbol=s=>typeof s==='string'&&/^[A-Z0-9][A-Z0-9.-]{0,15}$/.test(s);
const ref=s=>typeof s==='string'&&/^[A-Za-z0-9:_-]{1,100}$/.test(s);
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const fee=(amount,bps)=>Number((BigInt(amount)*BigInt(bps)+9999n)/10000n);
function endDate(start){
 const d=new Date(start),y=d.getUTCFullYear()+1,m=d.getUTCMonth(),day=d.getUTCDate();
 d.setUTCFullYear(y);if(d.getUTCMonth()!==m)d.setUTCDate(0);
 return d.toISOString().slice(0,10);
}
export function normalizePaperInput(v){
 const keys=['buyFeeBps','sellFeeBps','sellTaxBps','dividendWithholdingBps','gainTaxBps','gainAllowanceKrw'];
 check(exact(v,['startDay','policyRef','costs','events','endQuotes'])&&date(v.startDay)&&v.startDay>='2000-01-01'&&v.startDay<='2098-12-31'&&ref(v.policyRef)&&exact(v.costs,keys)&&keys.every(k=>int(v.costs[k],0,k==='gainAllowanceKrw'?1000000000:10000)),'invalid hypothetical cost policy');
 check(Array.isArray(v.events)&&v.events.length<=60&&Array.isArray(v.endQuotes)&&v.endQuotes.length<=20,'bounded simulation required');
 const end=endDate(v.startDay),seen=new Set();let previous=v.startDay;
 const events=v.events.map(e=>{
  const dividend=e?.kind==='dividend';
  check(exact(e,dividend?['id','day','symbol','kind','perShareKrw','sourceRef']:['id','day','symbol','kind','quantity','priceKrw','sourceRef'])&&ref(e.id)&&!seen.has(e.id)&&date(e.day)&&e.day>=previous&&e.day<=end&&symbol(e.symbol)&&ref(e.sourceRef)&&['buy','sell','dividend'].includes(e.kind),'invalid chronological event');
  check(dividend?int(e.perShareKrw,1,1000000):int(e.quantity,1,100000)&&int(e.priceKrw,1,1000000000)&&e.quantity*e.priceKrw<=1000000000,'invalid event amount');
  previous=e.day;seen.add(e.id);
  return dividend?{id:e.id,day:e.day,symbol:e.symbol,kind:e.kind,perShareKrw:e.perShareKrw,sourceRef:e.sourceRef}:{id:e.id,day:e.day,symbol:e.symbol,kind:e.kind,quantity:e.quantity,priceKrw:e.priceKrw,sourceRef:e.sourceRef};
 });
 const quoted=new Set(),endQuotes=v.endQuotes.map(x=>{
  check(exact(x,['symbol','day','priceKrw','sourceRef'])&&symbol(x.symbol)&&!quoted.has(x.symbol)&&x.day===end&&int(x.priceKrw,1,1000000000)&&ref(x.sourceRef),'exact period-end valuation required');quoted.add(x.symbol);
  return {symbol:x.symbol,day:x.day,priceKrw:x.priceKrw,sourceRef:x.sourceRef};
 }).sort((a,b)=>a.symbol.localeCompare(b.symbol));
 return {startDay:v.startDay,policyRef:v.policyRef,costs:Object.fromEntries(keys.map(k=>[k,v.costs[k]])),events,endQuotes};
}
export function simulatePaperInvestment(input){
 const v=normalizePaperInput(input),c=v.costs,holdings=new Map();
 let cash=PAPER_CAPITAL_KRW,buyFees=0,sellFees=0,saleTaxes=0,dividendGross=0,withholding=0,realized=0,buys=0,sells=0;
 const quantity=lots=>lots.reduce((n,l)=>n+l.qty,0);
 for(const e of v.events){
  const lots=holdings.get(e.symbol)??[];
  if(e.kind==='dividend'){
   check(lots.length>0,'dividend without holding');
   const gross=quantity(lots)*e.perShareKrw;check(int(gross,1,1000000000),'dividend limit');const tax=fee(gross,c.dividendWithholdingBps);
   dividendGross+=gross;withholding+=tax;cash+=gross-tax;continue;
  }
  const gross=e.quantity*e.priceKrw;
  if(e.kind==='buy'){
   const commission=fee(gross,c.buyFeeBps);check(cash>=gross+commission,'insufficient virtual cash');
   lots.push({qty:e.quantity,cost:gross+commission});holdings.set(e.symbol,lots);cash-=gross+commission;buyFees+=commission;buys+=gross;
  }else{
   check(quantity(lots)>=e.quantity,'short sale not permitted');
   const commission=fee(gross,c.sellFeeBps),tax=fee(gross,c.sellTaxBps);
   check(gross>=commission+tax,'sale proceeds negative');
   let remain=e.quantity,basis=0;
   while(remain){
    const lot=lots[0],take=Math.min(remain,lot.qty),allocated=Number(BigInt(lot.cost)*BigInt(take)/BigInt(lot.qty));
    basis+=allocated;lot.qty-=take;lot.cost-=allocated;remain-=take;if(lot.qty===0)lots.shift();
   }
   const net=gross-commission-tax;cash+=net;realized+=net-basis;sellFees+=commission;saleTaxes+=tax;sells+=gross;
   if(!lots.length)holdings.delete(e.symbol);
  }
 }
 check(holdings.size===v.endQuotes.length,'missing or excess closing quotes');
 const positions=v.endQuotes.map(q=>{
  const lots=holdings.get(q.symbol);check(lots?.length,'closing quote without holding');
  const shares=quantity(lots),basis=lots.reduce((s,l)=>s+l.cost,0),value=shares*q.priceKrw;
  check(int(value,1,1000000000),'position valuation limit');
  return {symbol:q.symbol,shares,costBasisKrw:basis,marketValueKrw:value,unrealizedKrw:value-basis,sourceRef:q.sourceRef};
 });
 const marketValue=positions.reduce((s,p)=>s+p.marketValueKrw,0),gainTax=fee(Math.max(0,realized-c.gainAllowanceKrw),c.gainTaxBps);
 const endingCash=cash-gainTax,netAssets=endingCash+marketValue;
 return {simulation:true,department:'I',startDay:v.startDay,endDay:endDate(v.startDay),initialVirtualCapitalKrw:PAPER_CAPITAL_KRW,policyRef:v.policyRef,cashKrw:endingCash,marketValueKrw:marketValue,netAssetsKrw:netAssets,netProfitKrw:netAssets-PAPER_CAPITAL_KRW,returnPercent:(netAssets-PAPER_CAPITAL_KRW)/PAPER_CAPITAL_KRW*100,realizedKrw:realized,unrealizedKrw:positions.reduce((s,p)=>s+p.unrealizedKrw,0),cashFlow:{buyPrincipalKrw:buys,sellPrincipalKrw:sells,buyFeesKrw:buyFees,sellFeesKrw:sellFees,saleTaxesKrw:saleTaxes,grossDividendsKrw:dividendGross,dividendWithholdingKrw:withholding,estimatedGainTaxKrw:gainTax},positions,taxCashShortfallKrw:Math.max(0,-endingCash),realPricesVerified:false,statutoryTaxVerified:false,actualRevenueKrw:null,realTradingAuthorized:false,realFundingAuthorizedKrw:0};
}
