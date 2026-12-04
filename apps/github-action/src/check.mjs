import {createHash} from 'node:crypto';
import {lstatSync,readdirSync,readFileSync,realpathSync,openSync,fstatSync,closeSync,constants} from 'node:fs';
import {resolve,relative,extname,sep} from 'node:path';
import {validateActivityBody} from '../../../src/activity-ledger.mjs';
import {assertNoPersonalData} from '../../../src/api-v1/personal-data.mjs';

export const hash = value => createHash('sha256').update(value).digest('hex');
const require = (ok,code) => {if(!ok)throw Error(code);};
const object = value => value!==null&&typeof value==='object'&&!Array.isArray(value);
const id = value => typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/u.test(value);
const digest = value => typeof value==='string'&&/^sha256:[a-f0-9]{64}$/u.test(value);
function path(value){require(typeof value==='string'&&value.length<=240&&/^[A-Za-z0-9_. /-]+$/u.test(value)&&!value.startsWith('/')&&value.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!p.endsWith(' ')),'invalid_submission_path');return value;}
function below(root,value){const rel=relative(root,value);return rel!==''&&!rel.startsWith('..'+sep)&&rel!=='..'&&!rel.startsWith(sep)&&!rel.includes(':');}
function array(value,max){require(Array.isArray(value)&&value.length<=max,'invalid_evidence_array');return value;}
function unique(rows,key){const result=new Map();for(const row of rows){require(object(row)&&id(row[key])&&!result.has(row[key]),'duplicate_or_invalid_evidence_id');result.set(row[key],row);}return result;}
function state(value){require(value===true||value===false||value==='unknown','invalid_ai_declaration');return value;}
function counts(rows){return {records:rows.length,assisted:rows.filter(x=>x===true).length,unassisted:rows.filter(x=>x===false).length,unknown:rows.filter(x=>x==='unknown').length};}
function matchCounts(raw,states){const expected=counts(states);require(object(raw)&&Object.entries(expected).every(([k,v])=>raw[k]===v),'evidence_count_mismatch');}

function policyConfig(policy){
 require(object(policy)&&Object.keys(policy).sort().join(',')===['schemaVersion','projectId','submissionId','submissionDir','allowedExtensions','forbiddenPaths','forbiddenExtensions','maxFileBytes','aiPolicy','files'].sort().join(','),'invalid_policy');
 require(policy.schemaVersion===1&&typeof policy.projectId==='string'&&/^[A-Za-z0-9_-]{1,80}$/u.test(policy.projectId)&&typeof policy.submissionId==='string'&&/^SUB-[A-Za-z0-9_-]{4,76}$/u.test(policy.submissionId),'invalid_policy_identity');
 path(policy.submissionDir);require(!policy.submissionDir.split('/').some(p=>p.toLowerCase()==='.git'),'invalid_submission_directory');
 for(const key of ['allowedExtensions','forbiddenExtensions'])require(Array.isArray(policy[key])&&policy[key].length<=32&&policy[key].every(x=>typeof x==='string'&&/^\.[a-z0-9]{1,12}$/u.test(x)),'invalid_extensions');
 require(policy.allowedExtensions.length>0&&Array.isArray(policy.forbiddenPaths)&&policy.forbiddenPaths.length<=64,'invalid_file_policy');policy.forbiddenPaths.forEach(path);
 require(Number.isSafeInteger(policy.maxFileBytes)&&policy.maxFileBytes>0&&policy.maxFileBytes<=10*1024*1024&&['prohibited','disclose','manual_review'].includes(policy.aiPolicy),'invalid_policy_limits');
 require(Array.isArray(policy.files)&&policy.files.length>0&&policy.files.length<=20,'invalid_policy_files');const paths=new Set(),ids=new Set();
 for(const file of policy.files){require(object(file)&&Object.keys(file).sort().join(',')==='fileId,path'&&/^FILE-[A-Za-z0-9_-]{1,75}$/u.test(file.fileId),'invalid_file_binding');path(file.path);require(file.path.startsWith(policy.submissionDir+'/')&&!paths.has(file.path.toLowerCase())&&!ids.has(file.fileId),'duplicate_or_foreign_file');paths.add(file.path.toLowerCase());ids.add(file.fileId);}
 assertNoPersonalData(policy);
}
function scan(root,policy){
 const base=realpathSync(root),found=[],hashes=new Map();let total=0;
 function walk(rel,depth){
  require(depth<=16&&found.length<=100,'file_inventory_limit');const full=resolve(base,rel);require(below(base,full),'file_outside_workspace');const info=lstatSync(full);require(!info.isSymbolicLink(),'symlink_forbidden');require(below(base,realpathSync(full)),'file_outside_workspace');
  if(info.isDirectory()){for(const entry of readdirSync(full).sort())walk(rel+'/'+entry,depth+1);return;}
  require(info.isFile(),'non_regular_file');found.push(rel);require(found.length<=100,'file_inventory_limit');
  if(info.size>policy.maxFileBytes){hashes.set(rel,null);return;}total+=info.size;require(total<=20*1024*1024,'submission_byte_budget');
  const fd=openSync(full,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{const before=fstatSync(fd);require(before.isFile()&&before.size<=policy.maxFileBytes,'file_changed_during_check');const bytes=readFileSync(fd),after=fstatSync(fd);require(before.ino===after.ino&&before.size===after.size&&before.mtimeMs===after.mtimeMs&&before.ctimeMs===after.ctimeMs&&bytes.length===after.size,'file_changed_during_check');hashes.set(rel,'sha256:'+hash(bytes));}finally{closeSync(fd);}
 }
 // Check every parent component before recursing; a linked ancestor cannot escape the workspace.
 let prefix='';for(const part of policy.submissionDir.split('/')){prefix=prefix?prefix+'/'+part:part;const full=resolve(base,prefix);require(below(base,full)&&!lstatSync(full).isSymbolicLink()&&below(base,realpathSync(full)),'linked_submission_directory');}
 walk(policy.submissionDir,0);return {found,hashes};
}
function evidenceBinding(policy,body){
 require(object(body)&&Buffer.byteLength(JSON.stringify(body))<=65536&&body.schemaVersion===1&&body.projectId===policy.projectId&&body.generatedWithAi===false&&body.submissionAuthorized===false&&body.declarationVerifiedBySystem===false,'invalid_F4_response');
 require(body.comparison?.status==='needs_review'&&body.comparison.complianceVerified===false&&body.comparison.outputPermissionVerified===false,'invalid_F4_review_state');
 const submission=body.submission;require(object(submission)&&submission.submissionId===policy.submissionId&&Number.isSafeInteger(submission.projectVersion)&&submission.projectVersion>0&&submission.submissionAuthorized===false&&submission.fileDigestVerifiedBySystem===false,'invalid_F4_submission');
 require(body.rules?.state==='current_approved'&&body.rules.scope==='application_assistance'&&body.rules.projectVersion===submission.projectVersion&&typeof body.rules.deadlineElapsed==='boolean','current_F4_rules_unavailable');
 const activities=unique(array(body.items,1000),'activityId'),artifacts=unique(array(body.nativeArtifacts,1000),'artifactId');
 const files=unique(array(submission.files,20),'fileId');require(files.size===policy.files.length,'submission_file_set_mismatch');const states=new Map();
 for(const mapping of policy.files){const file=files.get(mapping.fileId);require(file&&digest(file.digest),'missing_declared_file');const selected=new Map();
  for(const ref of array(file.artifacts,20)){const item=artifacts.get(ref?.artifactId);require(item&&digest(ref.digest)&&ref.digest===item.digest&&item.currentContext===true&&item.projectVersion===submission.projectVersion&&!selected.has('artifact:'+ref.artifactId),'stale_or_duplicate_artifact_reference');selected.set('artifact:'+ref.artifactId,state(item.aiAssisted));}
  for(const ref of array(file.activityIds,100)){const item=activities.get(ref);require(item&&digest(item.digest)&&['commit','design_version'].includes(item.kind)&&!selected.has('activity:'+ref),'invalid_activity_reference');selected.set('activity:'+ref,state(item.aiAssisted));}
  require(selected.size>0,'uncited_submission_file');matchCounts(file.totals,[...selected.values()]);for(const [id,value] of selected)states.set(id,value);
 }
 return {files,states:[...states.values()]};
}
export function checkSubmission({root,policy,evidence,headSha,testHeadSha,testResult,context,evidenceSource='snapshot'}){
 require(['snapshot','api'].includes(evidenceSource),'invalid_evidence_source');
 policyConfig(policy);require(typeof headSha==='string'&&/^[a-f0-9]{40}$/u.test(headSha),'invalid_head');
 require(object(context)&&typeof context.repo==='string'&&/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(context.repo)&&id(context.actorRef)&&/^[0-9]{1,20}$/u.test(context.runId)&&/^[1-9][0-9]{0,5}$/u.test(context.attempt),'invalid_ci_context');
 assertNoPersonalData(context);const bound=evidenceBinding(policy,evidence),inventory=scan(root,policy),expected=new Set(policy.files.map(f=>f.path));
 const checks=[
  {id:'file_set',passed:inventory.found.length===expected.size&&inventory.found.every(p=>expected.has(p))},
  {id:'forbidden_files',passed:inventory.found.every(p=>!policy.forbiddenPaths.some(f=>p.toLowerCase()===f.toLowerCase()||p.toLowerCase().startsWith(f.toLowerCase()+'/'))&&!policy.forbiddenExtensions.includes(extname(p).toLowerCase())&&!/(^|\/)\.env(?:\.|$)/iu.test(p))},
  {id:'format',passed:inventory.found.every(p=>policy.allowedExtensions.includes(extname(p).toLowerCase()))},
  {id:'file_hashes',passed:policy.files.every(f=>inventory.hashes.get(f.path)===bound.files.get(f.fileId).digest)},
  {id:'tests_for_head',passed:testResult==='success'&&testHeadSha===headSha},
  {id:'declared_ai_policy',passed:policy.aiPolicy==='prohibited'?bound.states.every(x=>x===false):policy.aiPolicy==='disclose'?bound.states.every(x=>x!=='unknown'):true},
  {id:'declared_rule_deadline',passed:evidence.rules.deadlineElapsed===false},
 ];
 const report={schemaVersion:1,status:checks.every(x=>x.passed)?'needs_review':'failed',headSha,policyDigest:'sha256:'+hash(JSON.stringify(policy)),evidenceDigest:'sha256:'+hash(JSON.stringify(evidence)),evidenceSource,freshnessVerifiedBySystem:false,ruleDeadlineBasis:'F4_snapshot_flag_not_independent_current_time_check',checks,generatedWithAi:false,complianceVerified:false,submissionAuthorized:false,declarationVerifiedBySystem:false,testResultBasis:'caller_workflow_result_not_independent_attestation',rulesScope:'application_assistance',humanReviewRequired:true};
 const reportDigest=hash(JSON.stringify(report));
 const activity={schemaVersion:1,items:[{activityId:`github:ci:${context.runId}:${context.attempt}:${reportDigest.slice(0,24)}`,actorRef:context.actorRef,occurredAt:context.occurredAt,url:`https://github.com/${context.repo}/actions/runs/${context.runId}`,projectId:policy.projectId,taskId:null,aiAssisted:false,source:'github',repo:context.repo,kind:'ci'}]};
 validateActivityBody(activity);return {...report,activity};
}
