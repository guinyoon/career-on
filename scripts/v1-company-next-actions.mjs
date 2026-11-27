import {readV1CompanyNextActions} from '../src/v1-staging.mjs';
try{
 const [root,workspace,...extra]=process.argv.slice(2);
 if(!root||!workspace||extra.length)throw Error('explicit scope required');
 console.log(JSON.stringify(readV1CompanyNextActions(root,workspace),null,2));
}catch{console.error('V1 next actions unavailable; check staging and workspace. No actions executed.');process.exitCode=1;}
