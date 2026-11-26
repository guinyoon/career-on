import {createHash} from 'node:crypto';
import {constants,openSync,closeSync,fstatSync,lstatSync,realpathSync,opendirSync,readSync} from 'node:fs';
import {resolve,join,extname} from 'node:path';
import {inspectZipPackage,isZipPackage} from './zip-package-inspection.mjs';
import {inspectPdfStructure} from './pdf-structure-preflight.mjs';
const MAX_TOTAL=64*1024*1024,MAX_FILES=20;
const formats=Object.freeze({pdf:['.pdf'],zip:['.zip'],docx:['.docx'],xlsx:['.xlsx'],pptx:['.pptx'],hwpx:['.hwpx'],hwp:['.hwp'],png:['.png'],jpeg:['.jpg','.jpeg'],mp4:['.mp4']});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const fold=s=>s.normalize('NFC').toLowerCase();
const validName=s=>typeof s==='string'&&s.length<=120&&s===s.normalize('NFC')&&/^[\p{L}\p{N}][\p{L}\p{N} ._()-]*\.[A-Za-z0-9]{1,5}$/u.test(s)&&!/[. ]$/.test(s)&&! /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s);
const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const stable=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs&&b.nlink===1;
export function normalizeDeliveryPlan(input){
 if(!exact(input,['files'])||!Array.isArray(input.files)||input.files.length<1||input.files.length>MAX_FILES)throw Error('1-20 required file rules');
 const files=input.files.map(f=>{
  if(!exact(f,['name','format','maxBytes','expectedSha256'])||!validName(f.name)||typeof f.format!=='string'||!Object.hasOwn(formats,f.format)||!formats[f.format].includes(extname(f.name).toLowerCase())||!Number.isSafeInteger(f.maxBytes)||f.maxBytes<1||f.maxBytes>MAX_TOTAL||!(f.expectedSha256===null||typeof f.expectedSha256==='string'&&/^[a-f0-9]{64}$/.test(f.expectedSha256)))throw Error('invalid file rule');
  return {name:f.name,format:f.format,maxBytes:f.maxBytes,expectedSha256:f.expectedSha256};
 });
 if(new Set(files.map(f=>fold(f.name))).size!==files.length||files.reduce((n,f)=>n+f.maxBytes,0)>MAX_TOTAL)throw Error('duplicate names or aggregate size limit');
 return {files:files.sort((a,b)=>a.name.localeCompare(b.name,'en'))};
}
function signature(format,head){
 const prefix=hex=>head.subarray(0,hex.length/2).equals(Buffer.from(hex,'hex'));
 if(format==='pdf')return head.subarray(0,5).toString('ascii')==='%PDF-';
 if(['zip','docx','xlsx','pptx','hwpx'].includes(format))return prefix('504b0304');
 if(format==='hwp')return prefix('d0cf11e0a1b11ae1');
 if(format==='png')return prefix('89504e470d0a1a0a');
 if(format==='jpeg')return prefix('ffd8ff');
 if(format==='mp4')return head.length>=12&&head.subarray(4,8).toString('ascii')==='ftyp';
 return false;
}
function inspectFile(root,f,budget){
 const p=join(root,f.name),errors=[];
 let fd;
 try{
  const pre=lstatSync(p);
  if(!pre.isFile()||pre.isSymbolicLink()||pre.nlink!==1||!samePath(realpathSync(p),p))return {name:f.name,errors:['non_regular_or_linked']};
  if(pre.size<1||pre.size>f.maxBytes)return {name:f.name,bytes:pre.size,errors:['size_limit']};
  fd=openSync(p,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const opened=fstatSync(fd);
  if(!opened.isFile()||!stable(pre,opened))return {name:f.name,errors:['file_changed']};
  const h=createHash('sha256'),buf=Buffer.alloc(65536);let total=0,head=Buffer.alloc(0);const chunks=isZipPackage(f.format)||f.format==='pdf'?[]:null;
  for(;;){
   const n=readSync(fd,buf,0,Math.min(buf.length,f.maxBytes-total+1),null);
   if(!n)break;
   total+=n;if(total>f.maxBytes)return {name:f.name,errors:['size_limit']};
   if(head.length<16)head=Buffer.concat([head,buf.subarray(0,Math.min(n,16-head.length))]);
   h.update(buf.subarray(0,n));if(chunks)chunks.push(Buffer.from(buf.subarray(0,n)));
  }
  if(total!==pre.size||!stable(pre,fstatSync(fd))||!stable(pre,lstatSync(p))||!samePath(realpathSync(p),p))return {name:f.name,errors:['file_changed']};
  const sha256=h.digest('hex'),signatureMatches=signature(f.format,head);
  if(!signatureMatches)errors.push('signature_mismatch');
  if(f.expectedSha256!==null&&f.expectedSha256!==sha256)errors.push('digest_mismatch');
  const bytes=chunks&&signatureMatches?Buffer.concat(chunks,total):null;
  const archive=bytes&&isZipPackage(f.format)?inspectZipPackage(bytes,f.format,{expandedBudget:budget.remaining}):null;
  const pdf=bytes&&f.format==='pdf'?inspectPdfStructure(bytes):null;
  if(pdf)errors.push(...pdf.errors);
  if(archive){budget.remaining=Math.max(0,budget.remaining-archive.expandedBytes);errors.push(...archive.errors);}
  return {name:f.name,bytes:total,sha256,signatureMatches,expectedDigestMatches:f.expectedSha256===null?null:f.expectedSha256===sha256,archive,pdf,errors};
 }catch(e){return {name:f.name,errors:[e.code==='ENOENT'?'missing':'unreadable_or_changed']};}
 finally{if(fd!==undefined)closeSync(fd);}
}
// Explicit isolated staging directory only. No unpack, render, execute, upload or content extraction.
export function preflightDelivery(rootInput,input){
 const plan=normalizeDeliveryPlan(input),root=resolve(rootInput),before=lstatSync(root);
 if(!before.isDirectory()||before.isSymbolicLink()||!samePath(realpathSync(root),root))throw Error('ordinary staging directory required');
 const expected=new Set(plan.files.map(f=>f.name)),dir=opendirSync(root);let extras=0,count=0;
 try{for(let e;(e=dir.readSync());){count++;if(count>MAX_FILES)throw Error('staging entry limit exceeded');if(!expected.has(e.name))extras++;}}finally{dir.closeSync();}
 const budget={remaining:128*1024*1024};const files=plan.files.map(f=>inspectFile(root,f,budget));
 const after=lstatSync(root);
 const directoryStable=before.dev===after.dev&&before.ino===after.ino&&before.mtimeMs===after.mtimeMs&&before.ctimeMs===after.ctimeMs&&samePath(realpathSync(root),root);
 return {version:'2',pass:extras===0&&directoryStable&&files.every(f=>f.errors.length===0),directoryStable,unexpectedEntryCount:extras,files,signatureScope:'header_and_restricted_zip_pdf_structure',pdfStructureVerified:plan.files.some(f=>f.format==='pdf')&&files.every((f,i)=>plan.files[i].format!=='pdf'||f.pdf?.pass===true),archiveIntegrityVerified:plan.files.some(f=>isZipPackage(f.format))&&files.every((f,i)=>!isZipPackage(plan.files[i].format)||f.archive?.pass===true),documentLayoutVerified:false,archiveContentsVerified:false,videoPlaybackVerified:false,officialRequirementsVerified:false,submissionAuthorized:false,externalAuthorized:false};
}
