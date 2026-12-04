import {bodyDigest} from './api-v1/idempotency.mjs';
import {assertNoPersonalData} from './api-v1/personal-data.mjs';
import {validateContract} from './contract-validate.mjs';

// JSON Schema cannot express these equality/provenance invariants. Consumers use this too.
export function validateProjectProvisionRequest(event) {
  try {
    if(!validateContract('project-provision-request',event)||!validateContract('event',event)
        ||event.subjectRef.id!==event.payload.taskId||event.occurredAt!==event.payload.consent.approvedAt)return false;
    const stages=new Set(),checks=new Set();
    for(const component of event.payload.components){
      if(component.sourceUrl!=='https://github.com/'+component.repository||new URL(component.sourceUrl).href!==component.sourceUrl)return false;
    }
    for(const stage of event.payload.curriculum){
      if(stages.has(stage.id))return false;stages.add(stage.id);
      for(const check of stage.checklist){if(checks.has(check.id))return false;checks.add(check.id);}
    }
    assertNoPersonalData(event);
    return true;
  } catch {return false;}
}

// Pure, scoped-queue contract builder. It never creates resources, enqueues, or activates a worker.
// Consumers must independently verify this task against the approved decision and workspace.
export function buildProjectProvisionRequest({workspace,task,sequence=1}) {
  const approval=task?.planningApproval;
  if(typeof workspace!=='string'||!workspace||!approval||approval.policy!=='D26'
      || !Array.isArray(task.developmentCurriculum))throw Error('approved D26 task snapshot required');
  if(approval.curriculumDigest!==undefined&&approval.curriculumDigest!==bodyDigest(task.developmentCurriculum))throw Error('approved curriculum digest mismatch');
  const payload={schemaVersion:1,taskId:task.id,decisionId:approval.decisionId,proposalId:approval.proposalId,
    proposalVersion:approval.proposalVersion,proposalDigest:approval.proposalDigest,
    projectName:approval.projectName,components:approval.components,curriculum:task.developmentCurriculum,
    consent:{policy:'D26',grantedByApproval:true,approvedAt:approval.approvedAt},activationPolicy:'go-live-required'};
  const event={schemaVersion:1,eventId:'EVT-PROVISION-'+bodyDigest([workspace,task.id,approval.proposalDigest]).slice(7,47),
    sequence,type:'project.provision_requested',subjectRef:{kind:'task',id:task.id},occurredAt:approval.approvedAt,payload};
  if(!validateProjectProvisionRequest(event))throw Error('invalid provision request');
  return JSON.parse(JSON.stringify(event));
}
