import {spawnSync} from 'node:child_process';

import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync,existsSync} from 'node:fs';
export const STAGING_MARKER='GUINYOON-DEV-STAGING';
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(p,type)=>{try{const s=lstatSync(p);return !s.isSymbolicLink()&&(type==='dir'?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}};
const canonicalUrl=v=>{
 if(typeof v!=='string'||!/^https:\/\/github\.com\/[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(v))return null;
 const n=v.toLowerCase().replace(/\.git$/,'');
 return n==='https://github.com/sunwoo162/chwippo'?null:n;
};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const name=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/.test(v)&&! /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(v);
const hash=v=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v);
export function normalizeRepositoryPlan(input){
 if(!exact(input,['repositories'])||!Array.isArray(input.repositories)||input.repositories.length<1||input.repositories.length>6)throw Error('one to six explicit repositories required');
 const rows=input.repositories.map(r=>{
  if(!exact(r,['directory','url','baseCommit'])||!name(r.directory)||!canonicalUrl(r.url)||!hash(r.baseCommit))throw Error('invalid repository rule');
  return {directory:r.directory,url:canonicalUrl(r.url),baseCommit:r.baseCommit};
 });
 if(new Set(rows.map(r=>r.directory.toLowerCase())).size!==rows.length||new Set(rows.map(r=>r.url)).size!==rows.length)throw Error('duplicate repository rule');
 return {repositories:rows};
}
function git(cwd,args,{allowExit1=false}={}){
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
 Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0',GIT_NO_REPLACE_OBJECTS:'1',LC_ALL:'C'});
 const r=spawnSync('git',['--no-optional-locks','-c','core.fsmonitor=false','-c','core.untrackedCache=false','-c','submodule.recurse=false',...args],{cwd,env,windowsHide:true,shell:false,encoding:'utf8',maxBuffer:4*1024*1024,timeout:10000});
 if(r.error||r.status!==0&&!(allowExit1&&r.status===1))throw Error('local_git_probe_failed');
 return {output:r.stdout,status:r.status};
}
const allowedConfig=k=>/^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|autocrlf|longpaths|protectntfs|protecthfs)|remote\.origin\.(url|fetch)|branch\.[A-Za-z0-9_./-]+\.(remote|merge)|user\.(name|email))$/.test(k);
function inspect(root,r){
 const result={directory:r.directory,expectedBase:r.baseCommit,observedHead:null,originMatches:false,clean:null,branch:null,errors:[]};
 try{
  const repo=join(root,r.directory),meta=join(repo,'.git'),config=join(meta,'config');
  if(!ordinary(repo,'dir')||!ordinary(meta,'dir')||!ordinary(config,'file')||!ordinary(join(meta,'index'),'file')||lstatSync(config).size>65536)throw Error('ordinary_checkout_required');
  for(const p of ['commondir','gitdir','shallow','info/grafts','objects/info/alternates','objects/info/http-alternates'])if(existsSync(join(meta,p)))throw Error('unsupported_repository_layout');
  const entries=git(repo,['config','--file',config,'--no-includes','--null','--list']).output.split('\0').filter(Boolean).map(x=>{const i=x.indexOf('\n');return i<0?[x,'']:[x.slice(0,i),x.slice(i+1)];});
  if(entries.some(([k])=>!allowedConfig(k)))throw Error('unsupported_local_git_configuration');
  const origins=entries.filter(([k])=>k==='remote.origin.url').map(([,v])=>canonicalUrl(v));
  result.originMatches=origins.length===1&&origins[0]===r.url;
  if(!result.originMatches)throw Error('origin_mismatch');
  if(entries.some(([k,v])=>k==='core.bare'&&v!=='false'||k==='core.repositoryformatversion'&&v!=='0'))throw Error('unsupported_repository_layout');
  const top=git(repo,['rev-parse','--show-toplevel']).output.trim();
  if(!same(resolve(top),repo))throw Error('repository_root_mismatch');
  const head=git(repo,['rev-parse','--verify','HEAD^{commit}']).output.trim();
  if(!hash(head))throw Error('invalid_commit');
  result.observedHead=head;
  if(head!==r.baseCommit)result.errors.push('baseline_mismatch');
  const branch=git(repo,['symbolic-ref','--quiet','--short','HEAD'],{allowExit1:true});
  result.branch=branch.status===0?branch.output.trim():null;
  const staged=git(repo,['ls-files','--stage','-z']).output.split('\0').filter(Boolean);
  if(staged.some(x=>! /^(100644|100755|120000) [a-f0-9]{40} 0\t/.test(x)))throw Error('unsupported_index_entries');
  const flags=git(repo,['ls-files','-v','-z']).output.split('\0').filter(Boolean);
  if(flags.some(x=>!x.startsWith('H ')))throw Error('hidden_index_state');
  result.clean=git(repo,['status','--porcelain=v1','-z','--untracked-files=normal','--ignore-submodules=none']).output==='';
  if(!result.clean)result.errors.push('dirty_worktree');
  if(git(repo,['rev-parse','--verify','HEAD^{commit}']).output.trim()!==head)result.errors.push('baseline_changed_during_probe');
  if(!result.branch)result.errors.push('detached_head');
 }catch(e){result.errors.push(/^[a-z_]+$/.test(e.message)?e.message:'checkout_unavailable_or_changed');}
 return {...result,pass:result.errors.length===0&&result.originMatches&&result.clean===true&&result.observedHead===r.baseCommit};
}
// Explicit operator-created staging root only; no clones, fetches, remote calls, edits or credential output.
export function preflightRepositories(rootInput,input){
 const plan=normalizeRepositoryPlan(input),root=resolve(rootInput),marker=join(root,STAGING_MARKER);
 if(!ordinary(root,'dir')||!ordinary(marker,'file')||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-dev-staging-v1')throw Error('isolated staging marker required');
 const repositories=plan.repositories.map(r=>inspect(root,r));
 return {version:'1',pass:repositories.every(r=>r.pass),repositories,remoteContacted:false,ownershipVerified:false,ignoredFilesInspected:false,testCommandsExecuted:false,mergeAuthorized:false,deploymentAuthorized:false,externalAuthorized:false};
}
