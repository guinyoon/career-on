// Explicit local research storage; never connects to model providers.
import {readFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {ResearchHandoffs} from './handoff-store.mjs';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const [cmd='help',...args]=process.argv.slice(2);
const req=(v,m)=>{if(!v)throw Error(m)};
const verified=spawnSync(process.execPath,[fileURLToPath(new URL('desk.mjs',import.meta.url)),'verify'],{encoding:'utf8',timeout:10000});
req(verified.status===0,'research desk validation failed');
const data={projects:read('portfolio.json').projects,tasks:read('work.json').tasks,workflow:read('workflow.json')};
const root=new URL('../../.ceo-research-state/',import.meta.url);
mkdirSync(root,{recursive:true});
const db=new ResearchHandoffs(fileURLToPath(new URL('handoffs.sqlite',root)));
try{
 let result;
 if(cmd==='prepare'){
  req(args.length<=1,'one options object required');const options=args.length?JSON.parse(args[0]):{};
  req(options&&typeof options==='object'&&!Array.isArray(options)&&Object.keys(options).every(k=>['limit','asOf','projectId','taskId'].includes(k)),'invalid options');
  result=db.prepare(data,options);
 }else if(cmd==='list'||cmd==='verify'){req(!args.length,'unexpected argument');result=db[cmd]()}
 else if(cmd==='prompt'){req(args.length===1,'one ID required');result=db.prompt(args[0],data.tasks)}
 else if(cmd==='cancel'){req(args.length===1,'one ID required');result=db.cancel(args[0])}
 else if(cmd==='receive'){
  req(args.length===2&&args[1].length<=200000,'ID and bounded result JSON required');result=db.receive(args[0],JSON.parse(args[1]),data.tasks);
 }else if(cmd==='help'){result={commands:['prepare [JSON options]','list','verify','prompt ID','receive ID JSON','cancel ID'],executionAuthorized:false}}
 else throw Error('unknown command');
 console.log(JSON.stringify(result,null,2));
}finally{db.close()}
