import {createHash} from 'node:crypto';
import {readActivityRecord} from './activity-ledger.mjs';
import {parseActorGrants} from './activity-scrum-draft.mjs';
import {bodyDigest} from './api-v1/idempotency.mjs';
import {V1Error} from './api-v1/errors.mjs';
import {validateContract} from './contract-validate.mjs';

const id=/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u;
const project=/^[A-Za-z0-9_-]{1,80}$/u;
const invalid=()=>{throw new V1Error('invalid_field','invalid portfolio query');};
export function portfolioEvidenceRoutes({source,projectsDb,projectGrants,actorGrants,authorizeProject,requireTask}){
 const actors=parseActorGrants(actorGrants,projectGrants);
 return [{method:'GET',path:/^\/v1\/portfolio\/evidence$/u,scope:'portfolio:read',query:['projectId','actorRef','cursor','limit'],handler({principal,query}){
  if(principal.id!=='studio')throw new V1Error('forbidden','Studio principal required');
  const projectId=query.get('projectId'),actorRef=query.get('actorRef'),rawLimit=query.get('limit')??'50';
  if(!project.test(projectId??'')||!id.test(actorRef??'')||!/^(?:[1-9][0-9]?|100)$/.test(rawLimit))invalid();
  const workspace=authorizeProject(principal,projectId);
  if(!actors)throw new V1Error('unavailable','portfolio actor grants are not configured');
  if(!actors.has(JSON.stringify([principal.id,workspace,projectId,actorRef])))throw new V1Error('not_found','portfolio actor not found');
  const scope=bodyDigest([principal.id,workspace,projectId,actorRef]);let after=[Number.MIN_SAFE_INTEGER,''];
  const cursor=query.get('cursor');
  if(cursor!==null)try{
   if(!/^[A-Za-z0-9_-]{1,2048}$/.test(cursor)||Buffer.from(cursor,'base64url').toString('base64url')!==cursor)invalid();
   const v=JSON.parse(Buffer.from(cursor,'base64url').toString());if(!Array.isArray(v)||v.length!==4||v[0]!==1||v[1]!==scope||!Number.isSafeInteger(v[2])||!id.test(v[3]))invalid();after=v.slice(2);
  }catch{invalid();}
  const limit=Number(rawLimit),db=source.ledger.db;
  const sql=`FROM activity WHERE workspace=? AND project_id=? AND json_extract(body,'$.actorRef')=? AND (occurred_ms>? OR (occurred_ms=? AND activity_id>?)) ORDER BY occurred_ms,activity_id LIMIT ?`;
  const args=[workspace,projectId,actorRef,after[0],after[0],after[1],limit+1];let rows;
  db.exec('BEGIN');try{
   const budget=db.prepare('SELECT coalesce(sum(length(CAST(body AS BLOB))),0) AS bytes FROM (SELECT body '+sql+')').get(...args);
   if(budget.bytes>128*1024)throw new V1Error('unavailable','portfolio page input budget exceeded');
   rows=db.prepare('SELECT * '+sql).all(...args);db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  const counts={commitCount:0,designVersionCount:0};
  const items=rows.slice(0,limit).map(row=>{
   const item=readActivityRecord(row);requireTask(workspace,projectId,item.taskId);
   if(item.actorRef!==actorRef)throw new V1Error('contract_violation','portfolio actor mismatch');
   if(item.kind==='commit')counts.commitCount++;if(item.kind==='design_version')counts.designVersionCount++;
   let phase='unknown';
   if(item.taskId){const stage=projectsDb.prepare(`SELECT s.stage FROM contest_stage s JOIN project p ON p.workspace=s.workspace AND p.id=s.project_id AND p.version=s.project_version WHERE s.workspace=? AND s.project_id=? AND s.task_id=?`).get(workspace,projectId,item.taskId)?.stage;
    phase=['research','plan'].includes(stage)?'planning':stage==='audit'?'review':stage==='package'?'review':stage?.startsWith('output-')?'implementation':'unknown';}
   const out={schemaVersion:1,id:'PE-'+createHash('sha256').update(JSON.stringify([workspace,projectId,item.activityId])).digest('hex').slice(0,40),activityId:item.activityId,projectId,actorRef,sourceKind:({commit:'commit',pr:'pr',ci:'ci',comment:'doc',design_version:'doc'})[item.kind],url:item.url,revision:item.digest,digest:item.digest,aiAssisted:item.aiAssisted==='unknown'?null:item.aiAssisted,phase,verificationStatus:'unreviewed',visibility:'private'};
   if(!validateContract('portfolio-evidence',out))throw new V1Error('contract_violation','portfolio evidence projection invalid');return out;
  });
  const last=rows.slice(0,limit).at(-1);
  const resumeCursor=last?Buffer.from(JSON.stringify([1,scope,last.occurred_ms,last.activity_id])).toString('base64url'):cursor;
  const body={schemaVersion:1,projectId,actorRef,items,nextCursor:rows.length>limit?resumeCursor:null,resumeCursor,hasMore:rows.length>limit,counts,countBasis:'page_recorded_events',aiEvidence:{declarationBasis:'ingested_activity',declarationVerifiedBySystem:false,nativeArtifacts:'not_actor_attributed'},generatedWithAi:false};
  if(Buffer.byteLength(JSON.stringify(body))>64*1024)throw new V1Error('unavailable','portfolio page output budget exceeded');
  return {status:200,headers:{'Cache-Control':'no-store'},body};
 }}];
}
