import {readFileSync,writeFileSync,realpathSync,lstatSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,relative,join,isAbsolute} from 'node:path';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {checkSubmission} from './check.mjs';
import {readEvidence,recordActivity} from './api.mjs';
const require=(ok,code)=>{if(!ok)throw Error(code);};
const input=(env,name)=>env['INPUT_'+name.toUpperCase()]??'';
function bool(env,name){const value=input(env,name)||'false';require(['true','false'].includes(value),'invalid_boolean_input');return value==='true';}
function json(file,maximum){const info=lstatSync(file);require(info.isFile()&&!info.isSymbolicLink()&&info.size<=maximum,'invalid_json_input');const raw=readFileSync(file);require(raw.length<=maximum,'json_input_limit');return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(raw));}
function local(root,path){require(typeof path==='string'&&path&&!isAbsolute(path)&&!path.includes('\\')&&!path.split('/').some(x=>!x||x==='..'||x==='.'),'invalid_local_input');const full=resolve(root,path),rel=relative(root,realpathSync(full));require(rel&&!rel.startsWith('..')&&!isAbsolute(rel),'input_outside_workspace');return full;}
function withoutTimestamp(report){const copy=structuredClone(report);delete copy.activity?.items?.[0]?.occurredAt;return JSON.stringify(copy);}
export async function executeAction({env=process.env,fetchImpl=fetch,clock=Date.now,verifyHead=root=>execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()}={}){
 const root=realpathSync(env.GITHUB_WORKSPACE??process.cwd()),event=env.GITHUB_EVENT_NAME;
 require(['push','workflow_dispatch','pull_request'].includes(event),'unsafe_event');
 const source=input(env,'evidence-source')||'snapshot',record=bool(env,'record-activity');require(['snapshot','api'].includes(source),'invalid_evidence_source');
 require(!record||(['push','workflow_dispatch'].includes(event)&&env.GITHUB_REF_PROTECTED==='true'),'record_requires_protected_trusted_ref');
 require(event!=='pull_request'||(source==='snapshot'&&!record),'PR_credentials_forbidden');
 const payload=env.GITHUB_EVENT_PATH?json(env.GITHUB_EVENT_PATH,65536):{};
 const head=event==='pull_request'?payload.pull_request?.head?.sha:env.GITHUB_SHA;require(typeof head==='string'&&/^[a-f0-9]{40}$/u.test(head)&&verifyHead(root)===head,'checkout_head_mismatch');
 const policy=json(local(root,input(env,'policy-path')),65536);
 const evidence=source==='api'?await readEvidence({base:input(env,'api-url'),token:input(env,'backend-token'),projectId:policy.projectId,submissionId:policy.submissionId,fetchImpl}):json(local(root,input(env,'evidence-path')),65536);
 const context={repo:env.GITHUB_REPOSITORY,actorRef:input(env,'actor-ref'),runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,occurredAt:new Date(clock()).toISOString()};
 let report=checkSubmission({root,policy,evidence,headSha:head,testHeadSha:input(env,'test-head-sha'),testResult:input(env,'test-result'),context,evidenceSource:source});
 require(verifyHead(root)===head,'checkout_changed_during_check');
 const directory=resolve(env.RUNNER_TEMP??tmpdir(),'careeron-x4');mkdirSync(directory,{recursive:true});
 const reportPath=join(directory,`${context.runId}-${context.attempt}-${report.policyDigest.slice(-16)}-${head}.json`);
 if(existsSync(reportPath)){const previous=json(reportPath,65536);require(withoutTimestamp(previous)===withoutTimestamp(report),'existing_report_conflict');report=previous;}
 else writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 let recording={state:'disabled'};
 if(record)recording=await recordActivity({base:input(env,'api-url'),token:input(env,'backend-token'),activity:report.activity,fetchImpl});
 return {report,reportPath,recording};
}
