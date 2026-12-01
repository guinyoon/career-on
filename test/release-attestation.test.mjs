import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {attestationBytes,verifyReviewAttestation} from '../src/release-attestation.mjs';
test('signed review evidence is bound to exact artifact, environment, evidence, scope and time; never releases execution',()=>{
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const now=1700000000000;
 const expected={workspace:'fixture',provider:'codex',artifactSha256:'a'.repeat(64),environmentSha256:'b'.repeat(64),evidenceSha256:'c'.repeat(64),requestId:'request1',scope:'one_synthetic_turn'};
 const attestation={schema:'guinyoon-review-v1',...expected,reviewerId:'reviewer',issuedAt:now,expiresAt:now+60000,decision:'PASS'};
 const trust={reviewerId:'reviewer',publicKeyPem:publicKey.export({format:'pem',type:'spki'}),keySha256:createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex'),excludedReviewerIds:['author']};
 const signature=sign(null,attestationBytes(attestation),privateKey).toString('base64url');
 const input={attestation,signature,expected,trust,now};
 const good=verifyReviewAttestation(input);
 assert.equal(good.signatureVerified,true);assert.equal(good.noGo,true);assert.equal(good.executionAuthorized,false);assert.equal(good.releaseConsumed,false);assert.equal(good.independentHumanReviewVerified,false);
 for(const patch of [{now:now+60000},{now:now-1},{expected:{...expected,provider:'claude'}},{expected:{...expected,evidenceSha256:'d'.repeat(64)}},{trust:{...trust,excludedReviewerIds:['reviewer']}},{trust:{...trust,keySha256:'0'.repeat(64)}},{attestation:{...attestation,expiresAt:now+60001}},{attestation:{...attestation,extra:true}},{signature:'x'.repeat(86)},{signature:undefined}]){
  const r=verifyReviewAttestation({...input,...patch});assert.equal(r.signatureVerified,false);assert.equal(r.executionAuthorized,false);
 }
});

