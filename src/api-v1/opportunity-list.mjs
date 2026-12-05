import {V1Error} from './errors.mjs';
import {validateContract} from '../contract-validate.mjs';
import {bodyDigest} from './idempotency.mjs';
import {activityInstant} from '../activity-ledger.mjs';
const id=/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const states=new Set(['open','needs_review','closed','cancelled']);
export function opportunityListRoutes(source){return[{method:'GET',path:/^\/v1\/opportunities$/u,scope:'opportunity:read',query:['cursor','limit','state','kind','since'],handler:({query})=>{
 const state=query.get('state'),kind=query.get('kind'),since=query.get('since'),rawLimit=query.get('limit')??'50',cursor=query.get('cursor');let after=null;
 if((state!==null&&!states.has(state))||(kind!==null&&!['scholarship','sw_contest'].includes(kind))||!/^(?:[1-9][0-9]?|100)$/u.test(rawLimit))throw new V1Error('invalid_field','invalid list query');
 if(since!==null)activityInstant(since);
 if(cursor!==null){try{if(!/^[A-Za-z0-9_-]{1,1024}$/u.test(cursor))throw Error();const bytes=Buffer.from(cursor,'base64url');if(bytes.toString('base64url')!==cursor)throw Error();const value=JSON.parse(bytes.toString('utf8'));
 if(Object.keys(value).sort().join(',')!=='after,kind,since,state,v'||value.v!==2||value.state!==state||value.kind!==kind||value.since!==since||typeof value.after!=='string'||!id.test(value.after))throw Error();after=value.after;
 }catch{throw new V1Error('invalid_field','invalid list cursor');}}
 if(typeof source?.list!=='function')throw new V1Error('unavailable','opportunity list is not configured');
 const limit=Number(rawLimit),items=[];let page,scanned=0;
 do{
 page=source.list({after,limit:100});
 if(!Array.isArray(page?.items)||page.items.length>100||page.items.some(item=>!validateContract('opportunity',item))||!(page.nextCursor===null||typeof page.nextCursor==='string'&&id.test(page.nextCursor)))throw new V1Error('contract_violation','invalid opportunity list');
 let previous=after??'';
 for(const item of page.items){if(item.opportunityId<=previous)throw new V1Error('contract_violation','unordered opportunity list');previous=item.opportunityId;scanned++;
 if((state===null||item.state===state)&&(kind===null||item.category===kind)&&(since===null||Date.parse(item.updatedAt??item.observedAt)>=Date.parse(since)))items.push(item);
 if(items.length>limit)break;
 }
 if(items.length>limit||page.nextCursor===null)break;
 if(!page.items.length||page.nextCursor!==page.items.at(-1).opportunityId||page.nextCursor===after)throw new V1Error('contract_violation','list cursor did not advance');after=page.nextCursor;
 }while(scanned<10000);
 if(scanned>=10000&&items.length<=limit&&page.nextCursor!==null)throw new V1Error('unavailable','opportunity scan budget exceeded');
 const selected=items.slice(0,limit),more=items.length>limit;
 return{status:200,headers:{'Cache-Control':'no-store'},body:{schemaVersion:1,items:selected,snapshotRefs:selected.map(item=>({opportunityId:item.opportunityId,revision:item.revision,digest:bodyDigest(item),officialSources:(item.sourceRefs??[]).filter(s=>s.kind==='official')})),hasMore:more,nextCursor:more?Buffer.from(JSON.stringify({v:2,after:selected.at(-1).opportunityId,state,kind,since})).toString('base64url'):null}};
}}];}
