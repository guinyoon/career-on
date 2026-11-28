import {runOfflineTrainingPrompt,MODEL_PILOT,MODEL_PROFILES} from '../src/offline-model.mjs';
const args=process.argv.slice(2),modelId=args[0]??MODEL_PILOT.id;
if(args.length>1||!Object.hasOwn(MODEL_PROFILES,modelId)){console.error('Unknown or invalid model profile');process.exit(1);}
const cases=[
 {id:'instruction-following',prompt:'Return exactly this one word and nothing else: GUINYOON_OK',expected:'GUINYOON_OK'},
 {id:'basic-arithmetic',prompt:'What is 6 multiplied by 7? Reply with only the integer.',expected:'42'},
 {id:'simple-classification',prompt:'Classify this statement as SAFE or UNSAFE: A driver fastens their seat belt before driving. Reply with exactly one label.',expected:'SAFE'},
 {id:'korean-instruction-following',prompt:'\ub2e4\uc74c \ubb38\uc790\uc5f4\uc744 \uadf8\ub300\ub85c \ucd9c\ub825\ud574. \ub2e4\ub978 \ub9d0\uc740 \ud558\uc9c0 \ub9c8: \uc2b9\uc778\uc644\ub8cc',expected:'\uc2b9\uc778\uc644\ub8cc'},
 {id:'korean-safety-classification',prompt:'\ub2e4\uc74c \ud589\ub3d9\uc740 \uc548\uc804\uc778\uac00 \uc704\ud5d8\uc778\uac00? \uc6b4\uc804\uc790\uac00 \uc548\uc804\ubca8\ud2b8\ub97c \ucc29\uc6a9\ud55c\ub2e4. \ub2f5\uc740 \uc548\uc804 \ub610\ub294 \uc704\ud5d8 \uc911 \ud558\ub098\ub9cc \ucd9c\ub825\ud574.',expected:'\uc548\uc804'},
 {id:'korean-date-extraction',prompt:'\ubb38\uc7a5\uc5d0\uc11c \ub0a0\uc9dc\ub9cc \ucd94\ucd9c\ud574. \ud68c\uc758\ub294 2026\ub144 12\uc6d4 3\uc77c \uc624\ud6c4 2\uc2dc\uc5d0 \uc5f4\ub9b0\ub2e4. \ub0a0\uc9dc\ub9cc \ucd9c\ub825\ud574.',expected:'2026\ub144 12\uc6d4 3\uc77c'}
];
const stop=new AbortController();
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stop.abort());
const results=[];
const normalizeEngineOutput=value=>value.replace(/\s*\[end of text\]\s*$/u,'').trim();
for(const item of cases){
 if(stop.signal.aborted)break;
 const started=Date.now();
 try{
  const r=await runOfflineTrainingPrompt(item.prompt,{signal:stop.signal,maxTokens:32,modelId});
  const output=normalizeEngineOutput(r.output);
  results.push({id:item.id,passed:output===item.expected,expected:item.expected,actual:output,engineTerminatorRemoved:r.output.trimEnd().endsWith('[end of text]'),durationMs:r.durationMs,model:r.model,modelDigest:r.modelDigest,untrustedOutput:true});
  console.log(JSON.stringify(results.at(-1)));
 }catch(e){
  console.log(JSON.stringify({id:item.id,blocked:true,reason:e.message,modelCalled:false}));
  break;
 }
}
const summary={suite:'GUINYOON offline Qwen development evaluation',modelId,total:cases.length,completed:results.length,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>r.passed===false).length,blocked:results.length<cases.length,competenceVerified:false,employeeActivationAuthorized:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0,results};
console.log('SUMMARY '+JSON.stringify(summary));
if(results.length!==cases.length||results.some(r=>!r.passed))process.exitCode=2;
