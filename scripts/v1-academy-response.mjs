import {submitQueuedAcademyResponse} from '../src/v1-academy-queue.mjs';
try{
 const [root,workspace,...extra]=process.argv.slice(2);
 if(!root||!workspace||extra.length)throw Error('explicit scope required');
 let raw='';for await(const b of process.stdin){raw+=b;if(raw.length>32768)throw Error('input limit');}
 const {token,id,body,provider,...rest}=JSON.parse(raw);
 if(Object.keys(rest).length)throw Error('unexpected fields');
 console.log(JSON.stringify(submitQueuedAcademyResponse(root,{workspace,token,id,body,provider})));
}catch{console.error('Manual academy response rejected; inspect request and candidate scope.');process.exitCode=1;}
