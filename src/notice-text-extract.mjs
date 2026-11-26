import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readVerifiedNoticeCapture} from './notice-capture.mjs';
const script=fileURLToPath(new URL('../scripts/notice-text-extract.py',import.meta.url));
export function extractNoticeExcerpts(root,id,queries){
 if(!Array.isArray(queries)||queries.length<1||queries.length>8||new Set(queries).size!==queries.length||queries.some(q=>typeof q!=='string'||!q.trim()||q.length>80))throw Error('bounded literal queries required');
 const {raw,metadata}=readVerifiedNoticeCapture(root,id);
 // No credentials, paths from HTML, imports from working directory, arbitrary commands, or network use by parser.
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|systemroot|windir|comspec|temp|tmp|home|userprofile|pathext|localappdata|appdata)$/i.test(k)));
 const r=spawnSync('python',['-I','-B',script],{input:JSON.stringify({raw:raw.toString('base64'),queries}),env,encoding:'utf8',windowsHide:true,shell:false,timeout:10000,maxBuffer:131072});
 if(r.status!==0||r.error)throw Error('notice extraction unavailable');
 const output=JSON.parse(r.stdout);
 if(!/^[a-f0-9]{64}$/.test(output.textDigest)||!Number.isSafeInteger(output.textLength)||output.textLength<0||output.textLength>1048576||output.officialFactsVerifiedBySystem!==false||output.visualOrderVerified!==false||output.contentParsed!==true||!Array.isArray(output.results)||output.results.length!==queries.length||output.results.some((row,i)=>row.query!==queries[i]||!Array.isArray(row.matches)||row.matches.length>3||row.matches.some(m=>typeof m.excerpt!=='string'||m.excerpt.length>1200||!m.excerpt.includes(row.query)||m.untrustedData!==true||m.verifiedClaim!==false)))throw Error('invalid extraction response');
 return {...metadata,captureId:id,...output,parser:'python-html-parser-v1',sourceIdentityReviewed:false,rightsReviewed:false,submissionAuthorized:false,externalAuthorized:false};
}
