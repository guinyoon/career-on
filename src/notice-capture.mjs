import {createHash,randomUUID} from 'node:crypto';
import {resolve,join,dirname} from 'node:path';
import {lstatSync,realpathSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {OFFICIAL_PDF_MAX_BYTES,requestOfficialPdf} from './official-opportunity-discovery.mjs';
// Fixed public GET endpoints verified in dated initial intake review; no caller-supplied URL.
// Catalog is a retrieval allowlist, not a rights or fact certification.
export const NOTICE_CATALOG=Object.freeze({
 finance:'https://www.mpb.go.kr/web/main/bbs/b_0001/3125',
 seoul:'https://prompt2026.sto.or.kr/',
 sports:'https://www.ksponco.or.kr/contestParticipation/62?mid=a10201030000',
 fipa:'https://www.fipa.or.kr/fipa/bbs/i-326/detail.do?ntt_sn=9444',
 chungnam:'https://tour.chungnam.go.kr/bbs/BBSMSTR_000000000197/view.do?nttId=B000000151645Ut7uF0',
 smartcity:'https://smartcity-ai.kr/notice',
 chest:'https://www.chest-contest.co.kr/'
});
const MAX_BYTES=1048576,MARKER='GUINYOON-NOTICE-CAPTURE',VALUE='guinyoon-notice-capture-v1';
const sha=b=>createHash('sha256').update(b).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ordinary=(p,dir)=>{try{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(p),p);}catch{return false;}};
const must=(ok,msg)=>{if(!ok)throw Error(msg);};
function endpoint(key){must(typeof key==='string'&&Object.hasOwn(NOTICE_CATALOG,key),'unapproved notice source');return NOTICE_CATALOG[key];}
function rootPath(input){
 must(typeof input==='string'&&input.trim()&&input.length<=500,'explicit capture root required');
 return resolve(input);
}
function captureRoot(input){
 const root=rootPath(input),marker=join(root,MARKER);
 must(ordinary(root,true)&&ordinary(marker,false)&&lstatSync(marker).size<=64&&readFileSync(marker,'utf8').trim()===VALUE,'isolated notice capture root required');
 return root;
}
export function initializeNoticeCaptureRoot(input){
 const root=rootPath(input);must(ordinary(dirname(root),true),'ordinary parent required');mkdirSync(root,{mode:0o700});writeFileSync(join(root,MARKER),VALUE+'\n',{flag:'wx',mode:0o600});return {initialized:true,externalAuthorized:false};
}
export async function collectNotice(key,{fetcher=fetch,clock=Date.now}={}){
 const url=endpoint(key);
 const r=await fetcher(url,{method:'GET',headers:{Accept:'text/html, application/xhtml+xml'},redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000)});
 try{
  const contentType=r.headers.get('content-type')??'';
  must(r.ok&&r.url===url&&!r.redirected&&/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(contentType)&&contentType.length<=200,'notice response rejected');
  const length=r.headers.get('content-length');
  must(length===null||/^[0-9]+$/.test(length)&&Number(length)<=MAX_BYTES,'notice response too large');
  must(r.body,'empty notice response');
  const reader=r.body.getReader();let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;must(size<=MAX_BYTES,'notice response too large');chunks.push(Buffer.from(value));}}finally{try{await reader.cancel();}catch{}reader.releaseLock();}
  must(size>0,'empty notice response');
  const raw=Buffer.concat(chunks),observedAt=clock();must(Number.isSafeInteger(observedAt)&&observedAt>=0,'invalid capture clock');
  return {raw,metadata:{version:1,kind:'official_notice_candidate',sourceKey:key,sourceUrl:url,observedAt,bytes:raw.length,rawDigest:sha(raw),contentType,sourceIdentityReviewed:false,rightsReviewed:false,officialFactsVerifiedBySystem:false,contentParsed:false,untrustedData:true,submissionAuthorized:false,externalAuthorized:false}};
 }finally{if(r.body&&!r.body.locked)try{await r.body.cancel();}catch{}}
}
// Explicit one-shot; success marker written last. Never overwrite, render, extract scripts, or auto-adopt.
export async function captureNoticeToFolder(input,key,options){
 const root=captureRoot(input),identity=lstatSync(root,{bigint:true});
 const {raw,metadata}=await collectNotice(key,options);
 return writeCapture(root,identity,'NOTICE',raw,metadata);
}
function writeCapture(root,identity,prefix,raw,metadata){
 const current=lstatSync(captureRoot(root),{bigint:true});
 must(current.dev===identity.dev&&current.ino===identity.ino,'capture root changed during retrieval');
 const id=prefix+'-'+randomUUID(),folder=join(root,id);mkdirSync(folder,{mode:0o700});
 const body=JSON.stringify(metadata);
 writeFileSync(join(folder,'source.bin'),raw,{flag:'wx',mode:0o600});
 writeFileSync(join(folder,'metadata.json'),body,{flag:'wx',mode:0o600});
 writeFileSync(join(folder,'COMPLETE'),sha(body)+'\n',{flag:'wx',mode:0o600});
 return {captureId:id,...metadata};
}
export function readVerifiedNoticeCapture(input,id){
 const root=captureRoot(input);
 must(typeof id==='string'&&/^NOTICE-[a-f0-9-]{36}$/.test(id),'invalid capture ID');
 const folder=join(root,id),files=['source.bin','metadata.json','COMPLETE'].map(n=>join(folder,n));
 must(ordinary(folder,true)&&files.every(p=>ordinary(p,false))&&lstatSync(files[0]).size<=MAX_BYTES&&lstatSync(files[1]).size<=4096&&lstatSync(files[2]).size<=65,'capture incomplete');
 const body=readFileSync(files[1],'utf8'),raw=readFileSync(files[0]),m=JSON.parse(body);
 must(readFileSync(files[2],'utf8').trim()===sha(body)&&m.version===1&&m.kind==='official_notice_candidate'&&endpoint(m.sourceKey)===m.sourceUrl&&m.bytes===raw.length&&m.rawDigest===sha(raw)&&m.untrustedData===true&&m.sourceIdentityReviewed===false&&m.rightsReviewed===false&&m.officialFactsVerifiedBySystem===false&&m.contentParsed===false&&m.externalAuthorized===false&&m.submissionAuthorized===false,'capture integrity rejected');
 return {raw,metadata:{captureId:id,...m,localIntegrityVerified:true,metadataAuthenticated:false}};
}

export function verifyNoticeCapture(input,id){return readVerifiedNoticeCapture(input,id).metadata;}

function officialAttachmentUrl(key,link){
 const source=new URL(endpoint(key));
 must(typeof link==='string'&&link.length>0&&link.length<=2048&&link.trim()===link&&!/[\u0000-\u0020\u007f\\#]/u.test(link),'invalid attachment link');
 const url=new URL(link,source);
 must(url.protocol==='https:'&&url.origin===source.origin&&!url.username&&!url.password,'attachment must use the registered notice origin');
 return url;
}

function isPdfCandidate(raw){
 return Buffer.isBuffer(raw)&&raw.length<=OFFICIAL_PDF_MAX_BYTES
  && /^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/u.test(raw.subarray(0,12).toString('latin1'))
  && /%%EOF[\t\r\n ]*$/u.test(raw.subarray(-128).toString('latin1'));
}

export async function captureNoticeAttachmentToFolder(input,key,link,{lookup,request,signal,clock=Date.now}={}){
 const root=captureRoot(input),identity=lstatSync(root,{bigint:true}),url=officialAttachmentUrl(key,link);
 const {body}=await requestOfficialPdf(url,{lookup,request,signal});
 must(isPdfCandidate(body),'PDF attachment signature rejected');
 const observedAt=clock();
 must(Number.isSafeInteger(observedAt)&&observedAt>=0,'invalid capture clock');
 return writeCapture(root,identity,'ATTACHMENT',body,{version:1,kind:'official_attachment_candidate',
  sourceKey:key,sourceUrl:endpoint(key),attachmentUrl:url.href,observedAt,bytes:body.length,
  rawDigest:sha(body),contentType:'application/pdf',untrustedData:true,contentParsed:false,externalAuthorized:false});
}

export function verifyNoticeAttachmentCapture(input,id){
 const root=captureRoot(input);
 must(typeof id==='string'&&/^ATTACHMENT-[a-f0-9-]{36}$/u.test(id),'invalid attachment capture ID');
 const folder=join(root,id),[rawPath,metadataPath,markerPath]=['source.bin','metadata.json','COMPLETE'].map(name=>join(folder,name));
 must(ordinary(folder,true)&&[rawPath,metadataPath,markerPath].every(path=>ordinary(path,false))
  &&lstatSync(rawPath).size<=OFFICIAL_PDF_MAX_BYTES&&lstatSync(metadataPath).size<=8192&&lstatSync(markerPath).size<=65,'attachment capture incomplete');
 const body=readFileSync(metadataPath,'utf8'),raw=readFileSync(rawPath),m=JSON.parse(body);
 must(readFileSync(markerPath,'utf8').trim()===sha(body)&&m.version===1&&m.kind==='official_attachment_candidate'
  &&endpoint(m.sourceKey)===m.sourceUrl&&officialAttachmentUrl(m.sourceKey,m.attachmentUrl).href===m.attachmentUrl
  &&m.bytes===raw.length&&m.rawDigest===sha(raw)&&m.contentType==='application/pdf'&&isPdfCandidate(raw)
  &&Number.isSafeInteger(m.observedAt)&&m.observedAt>=0
  &&m.untrustedData===true&&m.contentParsed===false&&m.externalAuthorized===false,'attachment capture integrity rejected');
 return {...m,captureId:id,localIntegrityVerified:true,metadataAuthenticated:false};
}
