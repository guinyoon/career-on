import {bodyDigest} from './idempotency.mjs';
import {V1Error} from './errors.mjs';
import {validateContract} from '../contract-validate.mjs';
export function projectCompletedPage(db,workspace,projectId,{after=null,limit=50}={}){
 const scope=bodyDigest([workspace,projectId]);let version=0;
 if(after!==null)try{if(!/^[A-Za-z0-9_-]{1,1024}$/.test(after)||Buffer.from(after,'base64url').toString('base64url')!==after)throw Error();const v=JSON.parse(Buffer.from(after,'base64url').toString());if(v.scope!==scope||!Number.isSafeInteger(v.version)||v.version<1||Object.keys(v).sort().join(',')!=='scope,version')throw Error();version=v.version;}catch{throw new V1Error('invalid_field','invalid completed cursor');}
 if(!Number.isInteger(limit)||limit<1||limit>100)throw new V1Error('invalid_field','invalid completed limit');
 const rows=db.prepare(`SELECT event_id,entity_version,created_at FROM work_outbox WHERE workspace=? AND entity_id=? AND topic='project.completed' AND entity_version>? ORDER BY entity_version LIMIT ?`).all(workspace,projectId,version,limit+1);
 const items=rows.slice(0,limit).map(r=>{const event={schemaVersion:1,eventId:r.event_id,sequence:r.entity_version,occurredAt:r.created_at,type:'project.completed',subjectRef:{kind:'project',id:projectId,revision:r.entity_version},payload:{schemaVersion:1}};if(!validateContract('event',event))throw new V1Error('contract_violation','invalid project completion');return event;});
 const resumeCursor=items.length?Buffer.from(JSON.stringify({scope,version:items.at(-1).sequence})).toString('base64url'):after;
 return {schemaVersion:1,projectId,items,resumeCursor,nextCursor:rows.length>limit?resumeCursor:null,hasMore:rows.length>limit};
}
export function projectCompletedRoutes({projectsDb,authorizeProject}){return[{method:'GET',path:/^\/v1\/projects\/([A-Za-z0-9_-]{1,80})\/completed-events$/u,scope:'event:read',query:['cursor','limit'],handler({principal,params:[projectId],query}){
 if(principal.id!=='studio'||!principal.scopes.includes('portfolio:read'))throw new V1Error('forbidden','Studio portfolio scope required');
 const workspace=authorizeProject(principal,projectId),raw=query.get('limit')??'50';if(!/^(?:[1-9][0-9]?|100)$/.test(raw))throw new V1Error('invalid_field','invalid completed limit');
 return {status:200,headers:{'Cache-Control':'no-store'},body:projectCompletedPage(projectsDb,workspace,projectId,{after:query.get('cursor'),limit:Number(raw)})};
}}];}
