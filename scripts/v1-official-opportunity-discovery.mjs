import {OFFICIAL_OPPORTUNITY_SOURCES,buildOfficialDiscoveryPlan,captureOfficialPageToStaging,captureOfficialSourcesToStaging,initializeOfficialDiscovery,readOfficialDiscoveryState} from '../src/official-opportunity-discovery.mjs';

try{
 const [mode,root,sourceId,url,...extra]=process.argv.slice(2);
 if(!root||extra.length)throw Error('explicit staging root required');
 let result;
 if(mode==='init')result=initializeOfficialDiscovery(root);
 else if(mode==='plan')result=buildOfficialDiscoveryPlan({audience:'high_school',maxQueries:32});
 else if(mode==='list')result={sources:OFFICIAL_OPPORTUNITY_SOURCES,networkUsed:false};
 else if(mode==='status')result=readOfficialDiscoveryState(root);
 else if(mode==='capture-all')result=await captureOfficialSourcesToStaging(root);
 else if(mode==='capture'&&sourceId)result=await captureOfficialPageToStaging(root,sourceId,url??null);
 else throw Error('mode must be init, plan, list, status, capture-all or capture <sourceId> [same-host-https-url]');
 console.log(JSON.stringify(result,null,2));
}catch(error){
 console.error('Official opportunity discovery stopped safely: '+String(error?.message??'invalid request'));
 process.exitCode=1;
}
