import {readFileSync} from 'node:fs';
import {INITIAL_INTAKE} from './intake.mjs';
const snap=JSON.parse(readFileSync(new URL('../docs/intake/2026-11-26-v1-source-review.json',import.meta.url),'utf8'));
const expected=new Map(INITIAL_INTAKE.items.filter(i=>i.project.kind==='contest').map(i=>[i.id,i.project.sourceUrl]));
const validUrl=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash;}catch{return false;}};
const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function validateIntakeSnapshot(input){
 if(!input||!validDay(input.observedDay)||!Array.isArray(input.entries)||input.entries.length>50)throw Error('invalid source review snapshot');
 const seen=new Set();
 for(const e of input.entries){
  if(!Array.isArray(e.projectIds)||!e.projectIds.length||!Array.isArray(e.portalUrls)||e.projectIds.length!==e.portalUrls.length||!Array.isArray(e.officialUrls)||!Array.isArray(e.otherUrls)||![...e.portalUrls,...e.officialUrls,...e.otherUrls].every(validUrl)||!validDay(e.deadlineDay)||!Array.isArray(e.missing)||!e.missing.length||typeof e.notes!=='string'||e.notes.length>2000||!Array.isArray(e.deferredOutputs)||typeof e.title!=='string'||typeof e.organizer!=='string')throw Error('invalid candidate');
  if(e.deadlineKst!==null&&(!e.officialUrls.length||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d\+09:00$/.test(e.deadlineKst)||e.deadlineKst.slice(0,10)!==e.deadlineDay))throw Error('unverified exact deadline');
  for(let i=0;i<e.projectIds.length;i++){const id=e.projectIds[i];if(seen.has(id)||expected.get(id)!==e.portalUrls[i])throw Error('candidate mismatch');seen.add(id);}
 }
 if(seen.size!==expected.size)throw Error('initial contest review incomplete');
 return input;
}
validateIntakeSnapshot(snap);
// Only attach candidates to exact matching existing workspace project ID and source URL.
// No approval, no scheduling mutation, no automatic source adoption.
export function intakeCandidate(projectId,sourceUrl){
 const row=snap.entries.find(e=>e.projectIds.some((id,i)=>id===projectId&&e.portalUrls[i]===sourceUrl));
 return row?structuredClone({observedDay:snap.observedDay,...row,reviewStatus:'PENDING_INDEPENDENT_REVIEW',officialFactsVerifiedBySystem:false,productionAuthorized:false,submissionAuthorized:false}):null;
}
export function intakeSnapshot(){return structuredClone(snap);}
