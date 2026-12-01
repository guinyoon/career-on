import {initializeOpportunityRadar,runOpportunityRadar} from '../src/v1-opportunity-radar.mjs';
try{
 const [mode,root,...extra]=process.argv.slice(2);
 if(!root||extra.length)throw Error('explicit root required');
 const result=mode==='init'?initializeOpportunityRadar(root):mode==='run'?runOpportunityRadar(root):null;
 if(!result)throw Error('mode must be init or run');
 console.log(JSON.stringify(result));
}catch{
 console.error('Opportunity radar stopped safely; inspect the local evidence and audit.');
 process.exitCode=1;
}
