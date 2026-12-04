import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const args=process.argv.slice(2), options={};
for(let i=0;i<args.length;i+=2){const key=args[i];if(!['--out','--id'].includes(key)||!args[i+1]||options[key])throw Error('Usage: build.mjs [--out directory] [--id Figma-assigned-numeric-id]');options[key]=args[i+1];}
if(options['--id']&&!/^[0-9]{10,30}$/.test(options['--id']))throw Error('Figma-assigned plugin ID required');
const out=resolve(options['--out']??resolve(root,'dist'));
if(out===root||!relative(out,root).startsWith('..')||out===resolve(root,'src')||out===resolve(root,'test'))throw Error('Unsafe build output directory');
const core=readFileSync(resolve(root,'src/core.mjs'),'utf8').replaceAll('export function ','function ');
const runtime=readFileSync(resolve(root,'src/runtime.mjs'),'utf8').replace(/^import[^\n]+\n/,'').replaceAll('export function ','function ');
const code='(function(){\n"use strict";\n'+core+'\n'+runtime+'\nstartPlugin(figma,__html__);\n})();\n';
const manifest={name:'Career On · 규격과 버전 기록',api:'1.0.0',main:'code.js',ui:'ui.html',editorType:['figma'],
  documentAccess:'dynamic-page',enablePrivatePluginApi:true,networkAccess:{allowedDomains:['none']}};
mkdirSync(out,{recursive:true});
writeFileSync(resolve(out,'code.js'),code);
writeFileSync(resolve(out,'ui.html'),readFileSync(resolve(root,'src/ui.html')));
writeFileSync(resolve(out,'manifest.template.json'),JSON.stringify(manifest,null,2)+'\n');
if(options['--id'])writeFileSync(resolve(out,'manifest.json'),JSON.stringify({...manifest,id:options['--id']},null,2)+'\n');
console.log('Built offline plugin '+(options['--id']?'with supplied assigned ID':'template only; Figma-assigned ID required'));
