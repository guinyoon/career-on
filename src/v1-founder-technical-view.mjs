// Founder-only operational projection. Excludes credentials, personal data and raw DB rows.
export function v1FounderTechnicalView(report){
 if(!report||report.release!=='V1'||report.executionAuthorized!==false||report.externalAuthorized!==false||report.productionAuthorized!==false||report.modelCalled!==false)throw Error('verified read-only V1 report required');
 if(!report.security||!report.operations||!Array.isArray(report.departments)||!Array.isArray(report.staff)||!report.staffing||!report.modelPlan||!report.delivery||!report.business)throw Error('incomplete founder report');
 return {
  observedAt:report.observedAt,
  security:report.security,
  operations:report.operations,
  departments:report.departments,
  staff:report.staff.map(s=>({roleSlot:s.roleSlot,state:s.state,recordedPassedStages:s.recordedPassedStages,validatedPassedStages:s.validatedPassedStages,invalidatedStages:s.invalidatedStages,nextStage:s.nextStage,nextAttempt:s.nextAttempt,action:s.action,actualCompetenceVerified:s.actualCompetenceVerified===true,executionAuthorized:s.executionAuthorized===true})),
  staffing:report.staffing,
  serviceWorkers:report.serviceWorkers??0,
  modelPlan:report.modelPlan,
  delivery:{projectCount:report.delivery.projectCount,truncated:report.delivery.truncated,intakeReview:report.delivery.intakeReview},
  business:report.business,
  modelCalled:false,
  externalAuthorized:false,
  productionAuthorized:false,
  additionalSpendAuthorizedKrw:0
 };
}
