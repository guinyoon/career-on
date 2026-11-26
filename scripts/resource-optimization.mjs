import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {optimizeReport,renderOptimizationReport} from '../src/resource-optimization.mjs';
try{
 if(process.platform!=='win32'||process.argv.length!==2)throw Error('Windows one-shot report only');
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./resource-optimization.ps1',import.meta.url))],{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:65536});
 if(r.error||r.status!==0)throw Error('read-only observation unavailable');
 console.log(renderOptimizationReport(optimizeReport(JSON.parse(r.stdout.replace(/^\uFEFF/,'')))));
}catch{console.error('Resource report unavailable. No changes made.');process.exitCode=1;}
