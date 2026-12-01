import {businessProjectGate} from './business.mjs';
const count=(db,q,...a)=>db.prepare(q).get(...a)?.n??0;
export function readV1FounderReadiness(db,workspace,{now=Date.now()}={}){
 if(!db||typeof workspace!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(workspace)||!Number.isSafeInteger(now)||now<0)throw Error('explicit readiness scope required');
 const scope=s=>count(db,"SELECT count(*) AS n FROM principal p WHERE workspace=? AND active=1 AND EXISTS(SELECT 1 FROM json_each(p.scopes) WHERE value=?)",workspace,s);
 const authority={assessors:scope('people:assess'),activators:scope('people:activate'),reviewers:scope('work:review'),approvers:scope('work:approve')};
 const training={submitted:count(db,'SELECT count(*) AS n FROM academy_attempt WHERE workspace=?',workspace),pending:count(db,'SELECT count(*) AS n FROM academy_attempt a LEFT JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND r.attempt_id IS NULL',workspace)};
 const business={hypotheses:count(db,'SELECT count(*) AS n FROM business_hypothesis WHERE workspace=?',workspace),awaitingReview:count(db,'SELECT count(*) AS n FROM business_hypothesis h LEFT JOIN business_review r ON r.workspace=h.workspace AND r.hypothesis_id=h.id WHERE h.workspace=? AND r.hypothesis_id IS NULL',workspace),awaitingApproval:count(db,"SELECT count(*) AS n FROM business_review r LEFT JOIN business_approval a ON a.workspace=r.workspace AND a.hypothesis_id=r.hypothesis_id WHERE r.workspace=? AND r.decision='PASS' AND a.hypothesis_id IS NULL",workspace),projects:0,intake:0,active:0,completed:0,evidenceBlocked:0,unlinked:0};
 for(const p of db.prepare("SELECT id,json_extract(data,'$.status') AS status FROM project WHERE workspace=? AND json_extract(data,'$.kind')='business'").all(workspace)){
  business.projects++;if(['intake','active','completed'].includes(p.status))business[p.status]++;
  const gate=businessProjectGate(db,workspace,p.id,now);if(gate===null)business.unlinked++;else if(!gate)business.evidenceBlocked++;
 }
 const blockers=[];
 if(!authority.assessors)blockers.push({key:'assessor_missing',area:'academy',count:training.pending});
 if(!authority.activators)blockers.push({key:'activator_missing',area:'academy',count:0});
 if(!authority.approvers)blockers.push({key:'approver_missing',area:'review',count:0});
 if(business.evidenceBlocked||business.unlinked)blockers.push({key:'business_evidence',area:'business',count:business.evidenceBlocked+business.unlinked});
 blockers.push({key:'gpt_transport_disabled',area:'provider',count:0},{key:'business_runtime_deferred',area:'business',count:0});
 return {authority,training,business,blockers,observedAt:now,provider:{mode:'manual_handoff',liveEnabled:false,additionalSpendAuthorizedKrw:0},businessRuntimeEnabled:false,executionAuthorized:false,marketValidated:false};
}
