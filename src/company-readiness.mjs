import {Professional} from './professional.mjs';
import {ROLE_CAPACITY} from './staff.mjs';
import {CURRICULUM,academyGate} from './academy-evidence.mjs';
import {ProviderReadiness} from './provider-readiness.mjs';
import {Resources} from './resources.mjs';
import {GPT_FIRST_POLICY} from './model-routing.mjs';
import {PRODUCTION_TOOLS} from './production-tools.mjs';
import {RESOURCE_OPTIMIZATION_TEAM} from './resource-optimization.mjs';
import {MODEL_PILOT} from './offline-model.mjs';
import {expertiseIndex} from './department-expertise.mjs';
import {SpecialistPractice} from './specialist-practice.mjs';
import {Improvement} from './improvement.mjs';
import {unknownCounts} from './reconciliation.mjs';
import {v1Readiness} from './v1-readiness.mjs';
export class CompanyReadiness{
 constructor(store,{clock=()=>Date.now()}={}){this.store=store;this.db=store.db;this.clock=clock;}
 report(p){
  p=this.store.require(p,'work:read');const now=this.clock(),w=p.workspace;
  const count=(sql,...args)=>this.db.prepare(sql).get(w,...args).n;
  const catalog=new Professional(this.store).index(p);
  const employees=this.db.prepare("SELECT e.id,e.role_slot,e.state,pr.active AS identity_active,n.curriculum,EXISTS(SELECT 1 FROM revalidation_case c WHERE c.workspace=e.workspace AND c.employee_id=e.id AND c.state='open') AS blocked,(SELECT count(DISTINCT a.stage) FROM academy_attempt a JOIN academy_review r ON r.workspace=a.workspace AND r.attempt_id=a.id WHERE a.workspace=e.workspace AND a.employee_id=e.id AND r.decision='PASS' AND a.stage BETWEEN 1 AND 7) AS passed FROM employee e JOIN principal pr ON pr.workspace=e.workspace AND pr.id=e.principal_id LEFT JOIN academy_enrollment n ON n.workspace=e.workspace AND n.employee_id=e.id WHERE e.workspace=?").all(w);
  const active=employees.filter(e=>e.state==='active'&&e.identity_active===1);
  const trained=active.filter(e=>e.curriculum===CURRICULUM&&e.passed===7&&!e.blocked&&academyGate(this.db,w,e.id));
  const departments=Object.entries(ROLE_CAPACITY).map(([department,slots])=>({department,slots,registered:employees.filter(e=>e.role_slot[0]===department).length,active:active.filter(e=>e.role_slot[0]===department).length,recordedTrainingComplete:trained.filter(e=>e.role_slot[0]===department).length}));
  const cycle=this.db.prepare('SELECT at FROM management_cycle WHERE workspace=? ORDER BY at DESC LIMIT 1').get(w);
  const recent=!!cycle&&cycle.at<=now&&now-cycle.at<=600000;
  const providers=new ProviderReadiness(this.store,{clock:this.clock}).list(p),devices=new Resources(this.store,{clock:this.clock}).list(p);
  const liveModelsEnabled=false,externalAuthorized=false;
  return {observedAt:now,v1:v1Readiness(this.db,w,now),organization:{roles:catalog.roles.length,manuals:catalog.manuals.length,departments,registered:employees.length,active:active.length,recordedTrainingComplete:trained.length,actualModelCompetenceVerified:null},
   operations:{lastManagementCycleAt:cycle?.at??null,recentCycleObserved:recent,queued:count("SELECT count(*) AS n FROM run WHERE workspace=? AND status IN ('queued','retry_wait')"),running:count("SELECT count(*) AS n FROM run WHERE workspace=? AND status='running'"),unresolvedUnknown:unknownCounts(this.db,w,'run').unresolved,unknownHistory:unknownCounts(this.db,w,'run'),openIssues:count("SELECT count(*) AS n FROM management_issue WHERE workspace=? AND state='open'"),acceptedArtifacts:count("SELECT count(*) AS n FROM artifact_decision WHERE workspace=? AND decision='accept'"),acceptedEvidenceRecords:count("SELECT count(*) AS n FROM knowledge_record k LEFT JOIN knowledge_quarantine q ON q.workspace=k.workspace AND q.artifact_id=k.artifact_id WHERE k.workspace=? AND k.final_outcome='accept' AND q.artifact_id IS NULL"),approvedSourceReviews:count("SELECT count(*) AS n FROM evidence_review r LEFT JOIN evidence_quarantine q ON q.workspace=r.workspace AND q.source_id=r.source_id WHERE r.workspace=? AND r.decision='PASS' AND q.source_id IS NULL")},
   growth:{studyUnits:expertiseIndex().departments.reduce((n,d)=>n+d.unitCount,0),practice:new SpecialistPractice(this.store,{clock:this.clock}).report(p),consultationRequests:count('SELECT count(*) AS n FROM consultation_request WHERE workspace=?'),consultationApprovals:count('SELECT count(*) AS n FROM consultation_approval WHERE workspace=?'),consultationDeliveries:count('SELECT count(*) AS n FROM consultation_delivery WHERE workspace=?'),improvement:new Improvement(this.store,{clock:this.clock}).report(p),actualImprovementVerified:null},
   modelRouting:GPT_FIRST_POLICY,productionTools:Object.entries(PRODUCTION_TOOLS).map(([id,v])=>({id,...v,executionVerified:false,executionAuthorized:false})),providers:providers.map(x=>({provider:x.provider,assessment:x.assessment,version:x.version,liveEnabled:false})),
   offlineModelCandidate:{id:MODEL_PILOT.id,license:MODEL_PILOT.license,inferenceVerified:false,enabled:false},
   research:{recordedJobs:count('SELECT count(*) AS n FROM research_job WHERE workspace=?'),capturedSources:count('SELECT count(*) AS n FROM research_capture WHERE workspace=?'),adoptedSources:count('SELECT count(*) AS n FROM research_adoption WHERE workspace=?'),unknown:unknownCounts(this.db,w,'research').unresolved,unknownHistory:unknownCounts(this.db,w,'research'),marketValidated:false},
   resources:{optimizationTeam:RESOURCE_OPTIMIZATION_TEAM,reportingDevices:devices.length,freshDevices:devices.filter(x=>!x.stale).length,heavyWorkAuthorized:false},
   gates:[{id:'organization_contracts',state:'IMPLEMENTED',reason:'163 source-linked role contracts; 42 manuals'},
    {id:'employee_training',state:trained.length?'RECORDED_ONLY':'BLOCKED',reason:'Recorded assessments are not actual model competence evidence'},
    {id:'management_cycle',state:recent?'OBSERVED':'UNVERIFIED',reason:'A recent recorded cycle is not proof of continuous operation'},
    {id:'provider_execution',state:'BLOCKED',reason:'Live external model transport disabled'},
    {id:'resource_enforcement',state:'BLOCKED',reason:'No verified workload enforcement or thermal controls'},
    {id:'v1_delivery',state:'RECORDED_ONLY',reason:'V1 development and contest stage records; actual model-driven delivery not verified'},
    {id:'market_and_sales',state:'DEFERRED',reason:'V2 business expansion is not a V1 launch requirement'},
    {id:'independent_release',state:'BLOCKED',reason:'Integrated production review and authorized deployment not recorded by this report'}],
   productionReady:false,liveModelsEnabled,externalAuthorized,additionalSpendAuthorizedKrw:0,companyHealthIndex:null};
 }
}
