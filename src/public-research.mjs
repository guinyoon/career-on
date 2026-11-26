import {createHash} from 'node:crypto';
export const SOURCE_CATALOG=Object.freeze({
 'kr-population':Object.freeze({code:'SP.POP.TOTL',name:'Population, total',unit:'people'}),
 'kr-gdp':Object.freeze({code:'NY.GDP.MKTP.CD',name:'GDP (current US$)',unit:'current USD'}),
 'kr-internet':Object.freeze({code:'IT.NET.USER.ZS',name:'Individuals using the Internet',unit:'percent of population'})
});
const sha=x=>createHash('sha256').update(x).digest('hex');
const maxBytes=131072;
const terms='https://www.worldbank.org/ext/en/legal/terms-conditions/datasets';
function definition(key){if(typeof key!=='string'||!Object.hasOwn(SOURCE_CATALOG,key))throw Error('unapproved public source');return SOURCE_CATALOG[key];}
export function sourceRequest(key){
 const d=definition(key);
 return 'https://api.worldbank.org/v2/country/KOR/indicator/'+d.code+'?source=2&format=json&per_page=8';
}
export function parseWorldBank(key,bytes,observedAt){
 const d=definition(key);if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>maxBytes||!Number.isSafeInteger(observedAt)||observedAt<0)throw Error('invalid capture');
 const data=JSON.parse(bytes.toString('utf8'));
 if(!Array.isArray(data)||data.length!==2||!data[0]||String(data[0].page)!=='1'||String(data[0].sourceid)!=='2'||!Array.isArray(data[1])||data[1].length<1||data[1].length>8)throw Error('invalid source response');
 const seen=new Set(),year=new Date(observedAt).getUTCFullYear();
 const series=data[1].map(r=>{
  if(!r||r.countryiso3code!=='KOR'||r.indicator?.id!==d.code||typeof r.date!=='string'||!/^[0-9]{4}$/.test(r.date)||Number(r.date)<1960||Number(r.date)>year||seen.has(r.date)||!(r.value===null||typeof r.value==='number'&&Number.isFinite(r.value)))throw Error('source observation mismatch');
  if(r.value!==null&&(r.value<0||d.unit==='percent of population'&&r.value>100||d.unit==='people'&&!Number.isSafeInteger(r.value)))throw Error('invalid indicator value');
  seen.add(r.date);return {year:Number(r.date),value:r.value};
 }).sort((a,b)=>b.year-a.year);
 const updated=data[0].lastupdated;
 if(typeof updated!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(updated)||!Number.isFinite(Date.parse(updated))||new Date(updated).toISOString().slice(0,10)!==updated||Date.parse(updated)>observedAt)throw Error('invalid source update date');
 const rawDigest=sha(bytes),sourceUrl='https://data.worldbank.org/indicator/'+d.code;
 return {kind:'public_source_candidate',sourceKey:key,sourceUrl,requestUrl:sourceRequest(key),observedAt,lastUpdated:updated,series,unit:d.unit,rawDigest,attribution:'World Bank: World Development Indicators: '+d.name+'; original source credits and indicator-specific terms to be checked.',termsUrl:terms,
 evidenceDraft:{sourceUrl,title:'Korea, Rep. — '+d.name,excerpt:series.map(x=>x.year+': '+(x.value===null?'missing':x.value)).join('; ')+' ('+d.unit+')',observedAt,limitations:'World Bank WDI API; country KOR, source 2, first 8 records, updated '+updated+'; raw SHA-256 '+rawDigest+'. Missing values preserved. Macro context only, not direct demand or revenue. Indicator-specific rights and original attribution require review.'},verifiedClaim:false,rightsReviewed:false,marketValidated:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}
// Fixed public GET only. No credentials, user input, private data, redirects or arbitrary URLs.
export async function collectPublicCapture(key,{fetcher=fetch,clock=Date.now}={}){
 const url=sourceRequest(key);
 const r=await fetcher(url,{method:'GET',headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok||r.url&&r.url!==url||!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')??''))throw Error('public source unavailable or response type invalid');
 const advertised=r.headers.get('content-length');if(advertised!==null&&(!/^[0-9]+$/.test(advertised)||Number(advertised)>maxBytes))throw Error('source response too large');
 let size=0;const chunks=[];
 if(!r.body)throw Error('empty response body');
 const reader=r.body.getReader();
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes)throw Error('source response too large');chunks.push(Buffer.from(value));}}finally{try{await reader.cancel();}catch{}reader.releaseLock();}
 const raw=Buffer.concat(chunks);return {raw,candidate:parseWorldBank(key,raw,clock())};
}
export async function collectPublicSource(key,options){return (await collectPublicCapture(key,options)).candidate;}
