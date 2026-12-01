import {readdirSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inspectArchitecture} from '../src/architecture-inspection.mjs';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const directories=['src','scripts','web','test','test-support'];
const files=[];
function walk(directory){
 for(const entry of readdirSync(directory,{withFileTypes:true})){
  const path=join(directory,entry.name),stat=lstatSync(path);
  if(stat.isSymbolicLink())throw Error('symbolic link in verification scope: '+path);
  if(entry.isDirectory())walk(path);
  else if(entry.isFile()&&/\.(?:mjs|js|cjs)$/.test(entry.name))files.push(path);
 }
}
for(const name of directories)walk(join(root,name));
files.sort();
for(const file of files){
 const result=spawnSync(process.execPath,['--check',file],{cwd:root,encoding:'utf8',windowsHide:true});
 if(result.error||result.status!==0){
  process.stderr.write('Syntax verification failed: '+file+'\n'+(result.stderr??result.error?.message??'')+'\n');
  process.exit(1);
 }
}
const architecture=inspectArchitecture();
if(architecture.missing.length||architecture.cycles.length){
 process.stderr.write(JSON.stringify({missing:architecture.missing,cycles:architecture.cycles},null,2)+'\n');
 process.exit(1);
}
process.stdout.write('Syntax: '+files.length+' JavaScript files passed\n');
process.stdout.write('Architecture: '+architecture.moduleCount+' source modules, '+architecture.edgeCount+' local imports, 0 missing, 0 cycles\n');
