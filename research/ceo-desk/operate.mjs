// Local CEO planning console. No model calls, network, product writes, or submission.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {planBatch,intake,checkResult,hash,boundary} from './planning.mjs';
import {verifyJournal,loadJournal,persistEvent} from './research-journal.mjs';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const require=(v,m)=>{if(!v)throw Error(m)};
const projects=read('portfolio.json').projects,tasks=read('work.json').tasks,workflow=read('workflow.json');
const journalPath=fileURLToPath(new URL('ceo-research-journal.json',import.meta.url));
const [command='help',...args]=process.argv.slice(2);
const verify=spawnSync(process.execPath,[fileURLToPath(new URL('desk.mjs',import.meta.url)),'verify'],{encoding:'utf8',timeout:10000});
require(verify.status===0,'desk verification failed');
const validProject=id=>id===null||projects.some(p=>p.id===id);
function objectArg(){
 require(args.length===1&&args[0].length<=200000,'one bounded JSON object required');
 const body=JSON.parse(args[0]);require(body&&typeof body==='object'&&!Array.isArray(body),'object required');return body;
}
let result;
switch(command){
 case 'batch':{
  const body=args.length?objectArg():{};
  require(Object.keys(body).every(k=>['asOf','limit','includeRetrospective','projectId','taskId'].includes(k)),'unexpected batch field');
  result=planBatch({projects,tasks,workflow},body);break;
 }
 case 'intake':{
  const body=objectArg();require(Object.keys(body).every(k=>['requestId','category','instruction','projectId'].includes(k)),'unexpected intake field');
  result=intake(body,projects);break;
 }
 case 'record':{
  const body=objectArg();require(Object.keys(body).every(k=>['requestId','kind','projectId','reason','evidenceRefs'].includes(k)),'unexpected decision field');
  require(validProject(body.projectId??null),'unknown project');
  result=persistEvent(journalPath,body);break;
 }
 case 'history':{
  require(args.length<=1&&(!args.length||validProject(args[0])),'unknown project');
  const events=loadJournal(journalPath);result={...verifyJournal(events),events:events.filter(e=>!args.length||e.projectId===args[0])};break;
 }
 case 'check-result':{
  const body=objectArg();require(Object.keys(body).sort().join(',')==='packet,result','packet and result required');
  const current=tasks.find(t=>t.id===body.packet?.taskId);
  require(current&&hash(current)===body.packet.taskDigest,'current task version differs');
  result=checkResult(body.packet,body.result);break;
 }
 case 'verify':{
  require(!args.length,'unexpected arguments');result={desk:JSON.parse(verify.stdout),journal:verifyJournal(loadJournal(journalPath)),...boundary};break;
 }
 case 'help':{
  require(!args.length,'unexpected arguments');
  result={commands:['batch [JSON options]','intake JSON','record JSON','history [CP01]','check-result JSON','verify'],...boundary};break;
 }
 default:throw Error('unknown command');
}
console.log(JSON.stringify(result,null,2));
