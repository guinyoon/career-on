import {aiUsageEvidenceRoutes} from '../src/ai-usage-evidence.mjs';
// Construct route descriptors only; never invoke handlers or configure stores/providers.
import {defaultRoutes} from '../src/api-v1/routes.mjs';
import {preparationRoutes} from '../src/api-v1/preparation.mjs';
import {projectTaskRoutes} from '../src/api-v1/project-tasks.mjs';
import {devlogRoutes} from '../src/ext/devlog.mjs';
import {activityScrumDraftRoutes} from '../src/activity-scrum-draft.mjs';
export function registeredRoutes() {
  return [...aiUsageEvidenceRoutes({source:null,projectsDb:null}),...defaultRoutes({authState:()=> 'unconfigured'}),...preparationRoutes(null),
    ...projectTaskRoutes({db:null,principals:[]}),...devlogRoutes({activity:[],db:null,env:{}}),
    ...activityScrumDraftRoutes({source:null,projectGrants:null}),
    // Legacy server.mjs route; CompanyReadiness.report enforces work:read in behavior tests.
    {method:'GET',path:/^\/api\/company\/readiness$/u,scope:'work:read',authentication:'enterprise-token'}];
}
