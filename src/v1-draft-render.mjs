import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const names=Object.freeze({document:'draft.docx',presentation:'draft.pptx',data:'draft.xlsx',design:'draft.png',video:'draft.mp4'});
const sha=x=>createHash('sha256').update(x).digest('hex');
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k;
const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\u0000-\u0008\u000B-\u001F\u007F]/.test(v);
export function normalizeDraft(input){
 if(!exact(input,'kind,sections,title')||typeof input.kind!=='string'||!Object.hasOwn(names,input.kind)||!text(input.title,80)||!Array.isArray(input.sections)||!input.sections.length||input.sections.length>8)throw Error('bounded draft required');
 const limit=['video','design'].includes(input.kind)?200:input.kind==='presentation'?400:1500;
 const sections=input.sections.map(s=>{if(!exact(s,'body,heading')||!text(s.heading,80)||!text(s.body,limit))throw Error('invalid section');return {heading:s.heading,body:s.body};});
 if(Buffer.byteLength(JSON.stringify({kind:input.kind,title:input.title,sections}))>32768)throw Error('draft limit');
 return {kind:input.kind,title:input.title,sections};
}
const plain=(p,dir)=>{try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&realpathSync(p).toLowerCase()===p.toLowerCase();}catch{return false;}};
export function renderDraftPreview(input){
 const plan=normalizeDraft(input),root=resolve('.enterprise-staging'),marker=join(root,'GUINYOON-V1-STAGING'),py=join(root,'tools-venv','Scripts','python.exe'),script=resolve('scripts/render-v1-draft.py');
 if(process.platform!=='win32'||!plain(root,true)||!plain(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-v1-staging-v1'||!plain(py,false)||!plain(script,false))throw Error('dedicated staging required');
 const out=mkdtempSync(join(root,'draft-preview-')),env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(systemroot|windir|temp|tmp|userprofile|localappdata|appdata|path)$/i.test(k)));
 try{
  const r=spawnSync(py,['-I','-B',script,out],{input:JSON.stringify(plan),cwd:out,env,encoding:'utf8',timeout:35000,maxBuffer:16384,windowsHide:true});
  if(r.status!==0||r.error)throw Error('draft generation failed');
  const v=JSON.parse(r.stdout),path=join(out,names[plan.kind]);
  if(v.kind!==plan.kind||v.name!==names[plan.kind]||v.basicCheckPassed!==true||v.officialFormatVerified!==false||v.visualReviewPassed!==false||v.submissionAuthorized!==false||!plain(path,false)||lstatSync(path).size!==v.bytes||v.bytes<1||v.bytes>8388608||sha(readFileSync(path))!==v.sha256)throw Error('draft receipt mismatch');
  return {kind:v.kind,name:v.name,bytes:v.bytes,sha256:v.sha256,draftDigest:sha(JSON.stringify(plan)),directory:out.split(/[\\/]/).at(-1),basicCheckPassed:true,officialFormatVerified:false,visualReviewPassed:false,submissionAuthorized:false,modelCalled:false};
 }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
}
