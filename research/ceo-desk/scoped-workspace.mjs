import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {safePath} from './development-desk.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const sha=b=>createHash('sha256').update(b).digest('hex');
export function exportScopedWorkspace({repo,root,packet}){
 const spec=packet?.spec;
 check(packet?.executionAuthorized===false&&packet?.mode==='manual_handoff'&&/^[a-f0-9]{64}$/.test(packet.id)&&Number.isInteger(packet.attempt)&&packet.attempt>=1&&packet.attempt<=3,'valid handoff required');
 check(/^[a-f0-9]{40}$/.test(spec?.baseCommit)&&Array.isArray(spec.scope)&&spec.scope.length>=1&&spec.scope.length<=20&&spec.scope.every(safePath),'invalid scope');
 const scopes=spec.scope.map(x=>x.toLowerCase());check(new Set(scopes).size===scopes.length&&!scopes.some((a,i)=>scopes.some((b,j)=>i!==j&&a.startsWith(b+'/'))),'conflicting paths');
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.toUpperCase().startsWith('GIT_')));
 const git=(...args)=>execFileSync('git',['--no-replace-objects','--literal-pathspecs','-C',repo,...args],{timeout:10000,maxBuffer:1048576,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...env,GIT_OPTIONAL_LOCKS:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'}});
 check(git('cat-file','-t',spec.baseCommit).toString().trim()==='commit','unknown commit');
 const files=[];let total=0;
 for(const path of spec.scope){
  const entries=git('ls-tree','--full-tree','-z',spec.baseCommit,'--',path).toString('utf8').split('\0').filter(Boolean);
  if(!entries.length){files.push({path,state:'new_file',content:null});continue;}
  check(entries.length===1,'ambiguous tree entry');
  const m=/^100644 blob ([a-f0-9]{40})\t(.+)$/.exec(entries[0]);check(m&&m[2]===path,'regular nonexecutable file required');
  check(Number(git('cat-file','-s',m[1]).toString())<=262144,'source file too large');
  const content=git('cat-file','blob',m[1]);total+=content.length;check(total<=2097152&&!content.includes(0),'invalid source content');
  files.push({path,state:'existing',content,digest:sha(content)});
 }
 mkdirSync(root,{recursive:true});const workspace=mkdtempSync(join(resolve(root),'task-'));
 try{
  const sourceDir=join(workspace,'source');mkdirSync(sourceDir);
  for(const f of files){const target=join(sourceDir,...f.path.split('/'));mkdirSync(dirname(target),{recursive:true});if(f.content!==null)writeFileSync(target,f.content,{flag:'wx'});}
  const manifest={taskId:packet.id,attempt:packet.attempt,baseCommit:spec.baseCommit,scope:spec.scope,files:files.map(({content,...f})=>f),sourceBytes:total,workspaceKind:'scoped_committed_files_only',osSandbox:false,executionAuthorized:false,productionAuthorized:false};
  writeFileSync(join(workspace,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return {...manifest,workspace};
 }catch(e){rmSync(workspace,{recursive:true,force:true});throw e;}
}
