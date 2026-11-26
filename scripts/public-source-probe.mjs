import {collectPublicSource} from '../src/public-research.mjs';
try{
 const [key,...rest]=process.argv.slice(2);if(rest.length||!key)throw Error('select exactly one catalog key');
 const result=await collectPublicSource(key);console.log(JSON.stringify(result));
}catch{console.error('Public source probe unavailable or rejected; no data recorded, no fallback or retry.');process.exitCode=1;}
