import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {WorkStore} from '../src/work.mjs';
import {prepareV1HumanAuthority,activateV1HumanAuthority,abortV1HumanAuthority} from '../src/v1-review-authority.mjs';

function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guinyoon-human-authority-'));
 const store=new Store(join(root,'db'),{initialize:true});
 const token=store.provision({workspace:'v1-rehearsal',id:'seed-founder',scopes:['work:read','work:write']});
 const founder=store.authenticate(token);
 new WorkStore(store).createProject(founder,{requestKey:'authority-seed',project:{title:'Authority onboarding fixture',kind:'internal',department:'D',sourceUrl:null,notes:'Synthetic test only',duplicateCandidate:null,status:'active'}});
 t.after(()=>{try{store.close();}finally{rmSync(root,{recursive:true,force:true});}});
 return {root,store};
}

test('V1 human assessor and approver are prepared inactive, separately attested and least-scoped',t=>{
 const {root,store}=fixture(t);
 const assessor=prepareV1HumanAuthority(store,{root,workspace:'v1-rehearsal',role:'assessor',displayName:'실제 평가자 A',affiliation:'검증 기관 A',identityRef:'identity-proof-A',competenceRef:'competence-proof-A',independenceRef:'conflict-check-A'});
 assert.equal(assessor.status,'prepared_inactive');assert.equal(assessor.scope,'people:assess');assert.deepEqual(assessor.scopes,['people:assess','work:review']);
 assert.throws(()=>store.authenticate(assessor.token),{status:401});
 assert.throws(()=>activateV1HumanAuthority(store,{root,workspace:'v1-rehearsal',principalId:assessor.principalId,token:assessor.token,identityVerified:true,independenceVerified:true,competenceVerified:true,adminAttestationVerified:false}),/founder administrator attestation/);
 const activatedAssessor=activateV1HumanAuthority(store,{root,workspace:'v1-rehearsal',principalId:assessor.principalId,token:assessor.token,identityVerified:true,independenceVerified:true,competenceVerified:true,adminAttestationVerified:true});
 assert.equal(activatedAssessor.status,'active_attested');
 assert.deepEqual(JSON.parse(store.authenticate(assessor.token).scopes),['people:assess','work:review']);
 assert.throws(()=>prepareV1HumanAuthority(store,{root,workspace:'v1-rehearsal',role:'approver',displayName:'실제 평가자 A',affiliation:'검증 기관 A',identityRef:'identity-proof-A',authorityRef:'authority-proof-A',independenceRef:'conflict-check-A'}),/separate human assessor/);
 const approver=prepareV1HumanAuthority(store,{root,workspace:'v1-rehearsal',role:'approver',displayName:'실제 승인자 B',affiliation:'승인 기관 B',identityRef:'identity-proof-B',authorityRef:'authority-proof-B',independenceRef:'conflict-check-B'});
 assert.equal(approver.status,'prepared_inactive');assert.equal(approver.scope,'people:activate');assert.deepEqual(approver.scopes,['people:activate','work:approve']);
 assert.throws(()=>store.authenticate(approver.token),{status:401});
 const activatedApprover=activateV1HumanAuthority(store,{root,workspace:'v1-rehearsal',principalId:approver.principalId,token:approver.token,identityVerified:true,independenceVerified:true,authorityVerified:true,adminAttestationVerified:true});
 assert.equal(activatedApprover.status,'active_attested');
 assert.deepEqual(JSON.parse(store.authenticate(approver.token).scopes),['people:activate','work:approve']);
 assert.notEqual(store.authenticate(assessor.token).id,store.authenticate(approver.token).id);
 assert.throws(()=>prepareV1HumanAuthority(store,{root,workspace:'v1-rehearsal',role:'assessor',displayName:'다른 평가자',affiliation:'기관 C',identityRef:'identity-proof-C',competenceRef:'competence-proof-C',independenceRef:'conflict-check-C'}),/already prepared or active/);
});

test('V1 prepared authority can be safely aborted before activation',t=>{
 const {root,store}=fixture(t);
 const prepared=prepareV1HumanAuthority(store,{root,workspace:'v1-rehearsal',role:'assessor',displayName:'폐기 대상 평가자',affiliation:'기관',identityRef:'identity-proof',competenceRef:'competence-proof',independenceRef:'conflict-proof'});
 const result=abortV1HumanAuthority(store,{root,workspace:'v1-rehearsal',principalId:prepared.principalId});
 assert.equal(result.aborted,true);
 assert.throws(()=>store.authenticate(prepared.token),{status:401});
 assert.equal(existsSync(prepared.metadataPath),false);
 assert.throws(()=>activateV1HumanAuthority(store,{root,workspace:'v1-rehearsal',principalId:prepared.principalId,token:prepared.token,identityVerified:true,independenceVerified:true,competenceVerified:true,adminAttestationVerified:true}),/authority metadata not found/);
});
