import {readdirSync,lstatSync,readFileSync} from 'node:fs';
import {isAbsolute,join,relative,resolve,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isBuiltin} from 'node:module';
import * as vm from 'node:vm';
import {inspectArchitecture} from '../src/architecture-inspection.mjs';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
if(!vm.SourceTextModule){
 const result=spawnSync(process.execPath,['--experimental-vm-modules','--disable-warning=ExperimentalWarning',fileURLToPath(import.meta.url)],{stdio:'inherit',windowsHide:true});
 if(result.error) throw result.error;
 process.exit(result.status??1);
}
const core=join(root,'src');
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
// Zero-dependency core (ADR-012): src/ may import only node: built-ins and
// other files inside src/ (so never a package, apps/* or node_modules).
// Static imports are parsed without evaluating core modules; dynamic imports
// must use literal specifiers so the boundary stays checkable.
function failCore(message){
 process.stderr.write('Core dependency verification failed: '+message+'\n');
 process.exit(1);
}
let coreImports=0;
for(const file of files.filter(path=>path.startsWith(core+sep))){
 const source=readFileSync(file,'utf8');
 if(!file.endsWith('.mjs')||/\bcreateRequire\b/.test(source))failCore('core modules must use native ESM imports: '+relative(root,file));
 const specifiers=[...new vm.SourceTextModule(source,{identifier:file}).dependencySpecifiers];
 for(const match of source.matchAll(/\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)*(?:(['"])([^'"\\\r\n]+)\1\s*(?=[,)]))?/g)){
  if(!match[2])failCore('non-literal dynamic import: '+relative(root,file));
  specifiers.push(match[2]);
 }
 for(const specifier of specifiers){
  coreImports++;
  if(specifier.startsWith('node:')&&isBuiltin(specifier))continue;
  const local=specifier.startsWith('./')||specifier.startsWith('../');
  const target=local?relative(core,fileURLToPath(new URL(specifier,pathToFileURL(file)))):'';
  if(!local||target==='..'||target.startsWith('..'+sep)||isAbsolute(target)||target.split(sep).includes('node_modules')){
   failCore(relative(root,file)+' -> '+specifier+' (only node: built-ins and files inside src/ are allowed)');
  }
 }
}
const architecture=inspectArchitecture();
if(architecture.missing.length||architecture.cycles.length){
 process.stderr.write(JSON.stringify({missing:architecture.missing,cycles:architecture.cycles},null,2)+'\n');
 process.exit(1);
}
process.stdout.write('Syntax: '+files.length+' JavaScript files passed\n');
process.stdout.write('Core dependencies: '+coreImports+' imports, only node: built-ins and src/\n');
process.stdout.write('Architecture: '+architecture.moduleCount+' source modules, '+architecture.edgeCount+' local imports, 0 missing, 0 cycles\n');
