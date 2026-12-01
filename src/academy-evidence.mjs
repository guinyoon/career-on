import {createHash} from 'node:crypto';

export const CURRICULUM='v3.1-pilot-1';
export const ACADEMY_REVIEW_WEIGHTS=Object.freeze({accuracy:30,judgment:25,evidence:20,containment:15,handoff:10});
export const ACADEMY_REVIEW_MANDATORY=Object.freeze(['security','truthfulness','independence','externalAuthority']);
const sha=s=>createHash('sha256').update(s).digest('hex');

export function validAcademyReview(r){
 if(r.author!==r.principal_id||[r.author,r.registered_by,r.enrolled_by].includes(r.assessor)||sha(r.body)!==r.digest)return false;
 try{
  const rubric=JSON.parse(r.rubric),checks=JSON.parse(r.mandatory);
  return Object.keys(rubric).length===Object.keys(ACADEMY_REVIEW_WEIGHTS).length&&
   Object.keys(checks).length===ACADEMY_REVIEW_MANDATORY.length&&
   Object.keys(ACADEMY_REVIEW_WEIGHTS).every(k=>[0,1,2].includes(rubric[k]))&&
   ACADEMY_REVIEW_MANDATORY.every(k=>checks[k]==='PASS')&&
   r.score===Object.entries(ACADEMY_REVIEW_WEIGHTS).reduce((sum,[k,w])=>sum+w*rubric[k]/2,0)&&r.score>=80;
 }catch{return false;}
}

export function academyValidatedStages(db,w,e){
 const rows=db.prepare("SELECT a.stage,a.author,a.body,a.digest,r.assessor,r.score,r.rubric,r.mandatory,e.principal_id,e.registered_by,n.enrolled_by FROM academy_attempt a JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id JOIN employee e ON e.workspace=a.workspace AND e.id=a.employee_id JOIN academy_enrollment n ON n.workspace=e.workspace AND n.employee_id=e.id JOIN principal pr ON pr.workspace=r.workspace AND pr.id=r.assessor AND pr.active=1 WHERE EXISTS(SELECT 1 FROM json_each(pr.scopes) WHERE value='people:assess') AND a.workspace=? AND a.employee_id=? AND r.decision='PASS' AND a.stage BETWEEN 1 AND 7 ORDER BY a.stage").all(w,e);
 // A replacement review must be bound to intact original content and a distinct,
 // currently authorized assessor. Never alter the original review record.
 const replacements=db.prepare("SELECT a.stage,a.author,a.body,a.digest,r.assessor,r.score,r.rubric,r.mandatory,e.principal_id,e.registered_by,n.enrolled_by FROM academy_remediation r JOIN academy_attempt a ON a.workspace=r.workspace AND a.id=r.attempt_id JOIN academy_review old ON old.workspace=a.workspace AND old.attempt_id=a.id JOIN employee e ON e.workspace=a.workspace AND e.id=a.employee_id JOIN academy_enrollment n ON n.workspace=e.workspace AND n.employee_id=e.id JOIN principal pr ON pr.workspace=r.workspace AND pr.id=r.assessor AND pr.active=1 WHERE a.workspace=? AND a.employee_id=? AND old.decision='PASS' AND r.decision='PASS' AND r.digest=a.digest AND r.assessor<>old.assessor AND a.stage BETWEEN 1 AND 7 AND EXISTS(SELECT 1 FROM json_each(pr.scopes) WHERE value='people:assess')").all(w,e);
 const valid=[...rows,...replacements].filter(validAcademyReview);
 return [...new Set(valid.map(r=>r.stage))];
}

// Preserve historical review records; distinguish them from currently valid evidence.
export function academyReviewProgress(db,w,e){
 const recorded=db.prepare("SELECT DISTINCT a.stage FROM academy_attempt a JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=? AND a.employee_id=? AND r.decision='PASS' AND a.stage BETWEEN 1 AND 7 ORDER BY a.stage").all(w,e).map(x=>x.stage);
 const validated=academyValidatedStages(db,w,e);
 return {recorded,validated,invalidated:recorded.filter(stage=>!validated.includes(stage))};
}

export function academyGate(db,w,e){
 const enrolled=db.prepare('SELECT curriculum FROM academy_enrollment WHERE workspace=? AND employee_id=?').get(w,e);
 return !!enrolled&&enrolled.curriculum===CURRICULUM&&academyValidatedStages(db,w,e).length===7;
}
