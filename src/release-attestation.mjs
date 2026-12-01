// Verification-only contract. No private key, trusted-key provisioning, release consumption or execution.
import {createPublicKey,createHash,verify} from 'node:crypto';
const fields=['schema','workspace','provider','artifactSha256','environmentSha256','evidenceSha256','requestId','reviewerId','scope','issuedAt','expiresAt','decision'];
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
export function attestationBytes(a){
 if(!exact(a,fields)||a.schema!=='guinyoon-review-v1'||!['codex','claude','gpt'].includes(a.provider)||!['workspace','requestId','reviewerId'].every(k=>id(a[k]))||!['artifactSha256','environmentSha256','evidenceSha256'].every(k=>digest(a[k]))||a.scope!=='one_synthetic_turn'||a.decision!=='PASS'||!Number.isSafeInteger(a.issuedAt)||!Number.isSafeInteger(a.expiresAt)||a.issuedAt<0||a.expiresAt<=a.issuedAt||a.expiresAt-a.issuedAt>900000)throw Error('invalid attestation');
 return Buffer.from(JSON.stringify(fields.map(k=>a[k])),'utf8');
}
export function verifyReviewAttestation({attestation,signature,expected,trust,now=Date.now()}={}){
 const result=(reason,signatureVerified=false)=>({reason,signatureVerified,independentHumanReviewVerified:false,releaseConsumed:false,executionAuthorized:false,additionalSpendKrw:0,noGo:true});
 try{
  const bytes=attestationBytes(attestation);
  if(!Number.isSafeInteger(now)||now<attestation.issuedAt||now>=attestation.expiresAt)return result('stale_attestation');
  const bindings=['workspace','provider','artifactSha256','environmentSha256','evidenceSha256','requestId','scope'];
  if(!exact(expected,bindings)||bindings.some(k=>expected[k]!==attestation[k]))return result('binding_mismatch');
  if(!exact(trust,['reviewerId','publicKeyPem','keySha256','excludedReviewerIds'])||trust.reviewerId!==attestation.reviewerId||!Array.isArray(trust.excludedReviewerIds)||!trust.excludedReviewerIds.every(id)||trust.excludedReviewerIds.includes(attestation.reviewerId)||!digest(trust.keySha256)||typeof trust.publicKeyPem!=='string'||trust.publicKeyPem.length>4096)return result('reviewer_not_trusted');
  const key=createPublicKey(trust.publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519'||createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex')!==trust.keySha256)return result('key_mismatch');
  if(typeof signature!=='string'||! /^[A-Za-z0-9_-]{86}$/.test(signature))return result('invalid_signature');
  const sig=Buffer.from(signature,'base64url');
  if(sig.length!==64||sig.toString('base64url')!==signature||!verify(null,bytes,key,sig))return result('invalid_signature');
  return result('signature_valid_review_only',true);
 }catch{return result('invalid_attestation');}
}

