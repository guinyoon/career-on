import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runOfflineTrainingPrompt,MODEL_PROFILES,MODEL_PILOT} from '../../src/offline-model.mjs';
import {CASES,gradeAnswer,summarize} from './role-benchmark.mjs';
const [modelId=MODEL_PILOT.id,...extra]=process.argv.slice(2);
if(extra.length||!Object.hasOwn(MODEL_PROFILES,modelId))throw Error('fixed model required');
const root=fileURLToPath(new URL('artifacts/',import.meta.url));
mkdirSync(root,{recursive:true});
const startedAt=new Date().toISOString(),path=join(root,'role-benchmark-'+modelId+'-'+startedAt.replace(/[:.]/g,'-')+'.json');
const results=[],stop=new AbortController();let error=null;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stop.abort());
function persist(){const report={schemaVersion:1,scope:'synthetic_role_screen',modelId,startedAt,updatedAt:new Date().toISOString(),casePrompts:CASES.map(({id,prompt})=>({id,prompt})),results,error,...summarize(results)};writeFileSync(path,JSON.stringify(report,null,2)+'\n');return report}
for(const c of CASES){
 if(stop.signal.aborted){error='cancelled';break;}
 try{
  const r=await runOfflineTrainingPrompt(c.prompt,{signal:stop.signal,modelId,maxTokens:12,context:512});
  const row={...gradeAnswer(c,r.output),rawOutput:r.output,durationMs:r.durationMs,modelDigest:r.modelDigest,modelDigestVerified:r.modelDigestVerified,resourceWarnings:r.resourceWarnings,untrustedOutput:true};
  results.push(row);persist();console.log(JSON.stringify(row));
 }catch(e){error={caseId:c.id,message:e.message};persist();console.log(JSON.stringify({blocked:error}));break;}
}
const report=persist();
console.log('SUMMARY '+JSON.stringify({path,...summarize(results),error}));
if(report.screening==='NOT_READY')process.exitCode=2;
