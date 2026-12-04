// Construct route descriptors only; never invoke handlers or configure stores/providers.
import {defaultRoutes} from '../src/api-v1/routes.mjs';
import {preparationRoutes} from '../src/api-v1/preparation.mjs';
import {projectTaskRoutes} from '../src/api-v1/project-tasks.mjs';
import {devlogRoutes} from '../src/ext/devlog.mjs';
export function registeredRoutes() {
  return [...defaultRoutes({authState:()=> 'unconfigured'}),...preparationRoutes(null),
    ...projectTaskRoutes({db:null,principals:[]}),...devlogRoutes({activity:[],db:null,env:{}})];
}
