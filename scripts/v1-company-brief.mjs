import {generateV1CompanyBrief} from '../src/v1-company-brief.mjs';
try{
 const [root,workspace,...extra]=process.argv.slice(2);
 if(!root||!workspace||extra.length)throw Error('explicit root and workspace required');
 console.log(JSON.stringify(generateV1CompanyBrief(root,{workspace})));
}catch{
 console.error('Company brief generation stopped; inspect the staging report and local audit.');
 process.exitCode=1;
}
