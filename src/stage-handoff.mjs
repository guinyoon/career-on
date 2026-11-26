import {contestStageContext} from './contest-workflow.mjs';
import {developmentStageContext} from './development-workflow.mjs';
export function stageContext(db,w,taskId,now){
 return contestStageContext(db,w,taskId,now)??developmentStageContext(db,w,taskId);
}
export function stageContextMetadata(c){
 if(!c)return null;
 return {...c,predecessors:c.predecessors.map(({body,...a})=>({...a,bytes:Buffer.byteLength(body,'utf8'),acceptedRecord:true,verifiedClaim:false})),untrustedData:true,externalAuthorized:false,sourceExcerptAccessRequiresGrant:true};
}
