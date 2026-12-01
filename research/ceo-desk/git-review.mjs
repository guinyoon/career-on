import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const check=(v,m)=>{if(!v)throw Error(m)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const oid=x=>typeof x==='string'&&/^[0-9a-f]{40}$/.test(x);
export function reviewCommit({repo,baseCommit,candidateCommit,scope,claimedPaths}){
 check(oid(baseCommit)&&oid(candidateCommit)&&baseCommit!==candidateCommit,'two distinct immutable commits required');
 check(Array.isArray(scope)&&scope.length>0&&scope.length<=20&&Array.isArray(claimedPaths)&&claimedPaths.length<=20,'bounded scope required');
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.toUpperCase().startsWith('GIT_')));
 const git=(...args)=>execFileSync('git',['--no-replace-objects','-C',repo,'-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false',...args],{timeout:10000,maxBuffer:2097152,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...env,GIT_OPTIONAL_LOCKS:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'}});
 for(const id of [baseCommit,candidateCommit])check(git('cat-file','-t',id).toString().trim()==='commit','not a commit');
 const parent=git('rev-list','--parents','-n','1',candidateCommit).toString().trim().split(' ');
 check(parent.length===2&&parent[1]===baseCommit,'candidate must be one commit directly based on approved base');
 const raw=git('diff-tree','--no-commit-id','--no-renames','-r','--raw','-z',baseCommit,candidateCommit);
 const fields=raw.toString('utf8').split('\0');check(fields.pop()==='','malformed diff');
 const changes=[];
 for(let i=0;i<fields.length;i+=2){
  const m=/^:([0-7]{6}) ([0-7]{6}) ([a-f0-9]{40}) ([a-f0-9]{40}) ([AMD])$/.exec(fields[i]),path=fields[i+1];
  check(m&&typeof path==='string'&&/^[a-zA-Z0-9._/-]+$/.test(path)&&!path.split('/').some(x=>!x||x==='.'||x==='..'),'unsupported change');
  check(['000000','100644','100755'].includes(m[1])&&['000000','100644','100755'].includes(m[2])&&m[1]!=='100755'&&m[2]!=='100755','nonregular or executable file change');
  check(scope.includes(path),'actual change outside scope');
  for(const blob of [m[3],m[4]])if(!/^0+$/.test(blob)){
   check(Number(git('cat-file','-s',blob).toString())<=262144,'blob too large');
   check(!git('cat-file','blob',blob).includes(0),'binary change');
  }
  changes.push({path,status:m[5],before:m[3],after:m[4]});
 }
 const paths=changes.map(x=>x.path).sort();
 check(paths.length>0&&paths.length<=20&&JSON.stringify(paths)===JSON.stringify([...claimedPaths].sort()),'claim differs from actual diff');
 return {baseCommit,candidateCommit,changes,diffDigest:sha(raw),actualDiffVerified:true,testsVerified:false,independentReview:false,productionAuthorized:false,gate:'UNKNOWN'};
}
