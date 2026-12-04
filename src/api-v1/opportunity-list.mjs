import {V1Error} from './errors.mjs';
import {validateContract} from '../contract-validate.mjs';
const id=/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const states=new Set(['open','needs_review','closed','cancelled']);
export function opportunityListRoutes(source){return[{method:'GET',path:/^\/v1\/opportunities$/u,scope:'opportunity:read',query:['cursor','limit','state'],handler:({query})=>{
 const state=query.get('state'),rawLimit=query.get('limit')??'50',cursor=query.get('cursor');let after=null;
 if((state!==null&&!states.has(state))||!/^(?:[1-9][0-9]?|100)$/u.test(rawLimit))throw new V1Error('invalid_field','invalid list query');
 if(cursor!==null){
  try{if(!/^[A-Za-z0-9_-]{1,512}$/u.test(cursor))throw Error();const bytes=Buffer.from(cursor,'base64url');if(bytes.toString('base64url')!==cursor)throw Error();const value=JSON.parse(bytes.toString('utf8'));
   if(Object.keys(value).sort().join(',')!=='after,state,v'||value.v!==1||value.state!==state||typeof value.after!=='string'||!id.test(value.after))throw Error();after=value.after;
  }catch{throw new V1Error('invalid_field','invalid list cursor');}
 }
 if(typeof source?.list!=='function')throw new V1Error('unavailable','opportunity list is not configured');
 const page=source.list({after,limit:Number(rawLimit)});
 if(!Array.isArray(page?.items)||page.items.length>Number(rawLimit)||page.items.some(item=>!validateContract('opportunity',item))||!(page.nextCursor===null||typeof page.nextCursor==='string'&&id.test(page.nextCursor)))throw new V1Error('contract_violation','invalid opportunity list');
 return{status:200,body:{schemaVersion:1,items:state===null?page.items:page.items.filter(item=>item.state===state),nextCursor:page.nextCursor===null?null:Buffer.from(JSON.stringify({v:1,after:page.nextCursor,state})).toString('base64url')}};
}}];}
