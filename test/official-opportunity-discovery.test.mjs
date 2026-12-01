import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {basename,join} from 'node:path';
import {tmpdir} from 'node:os';
import {OFFICIAL_OPPORTUNITY_SOURCES,buildOfficialDiscoveryPlan,captureOfficialPage,captureOfficialSourcesToStaging,initializeOfficialDiscovery,isPublicResearchAddress,persistOfficialCapture,readOfficialDiscoveryState,resolveOfficialSourceUrl} from '../src/official-opportunity-discovery.mjs';

const html=Buffer.from('<!doctype html><html><head><title>2026 아이디어 공모 안내</title><meta name="description" content="참가 자격과 접수 안내"><link rel="canonical" href="https://www.mpb.go.kr/web/main/bbs/b_0001/3125"></head><body><p>접수기간 2026.11.16.(월) ~ 2026.12.14.(월) 18:00 접수방법 온라인 접수 참가자격 Track 01 국민 누구나 공모 분야 AI 제안 고등학생 참가 자격, 제출 방법, 생성형 AI 사용, 저작권, 상금, 예선과 본선 안내</p><a href="/files/guide.pdf">공고문</a><a title="신청서.hwpx" href="/download/uuid">다운로드</a><a href="https://evil.example/steal.pdf">외부 링크</a><a href="javascript:alert(1)">bad</a><a href="/notice/faq">FAQ</a></body></html>');
const transport=async url=>({status:200,finalUrl:url.href,headers:{'content-type':'text/html; charset=utf-8'},body:html});
function setup(){const root=mkdtempSync(join(tmpdir(),'guinyoon-official-discovery-'));writeFileSync(join(root,'GUINYOON-V1-STAGING'),'guinyoon-v1-staging-v1',{flag:'wx'});return root;}
function seedLegacySnapshot(root,{capture,rawHtml}){
 const {sourceId,contentDigest}=capture;
 const sourceDir=join(root,'official-source-discovery',sourceId);
 mkdirSync(sourceDir);
 const metadata={...capture,rawFile:contentDigest+'.html',previousDigest:null,changeDetection:'first_capture'};
 const path=join(sourceDir,contentDigest+'.json');
 writeFileSync(join(sourceDir,metadata.rawFile),rawHtml);
 writeFileSync(path,JSON.stringify(metadata));
 return {metadata,path};
}

test('official registry is explicit, bounded and keeps historical source leads unverified',()=>{
 assert.equal(OFFICIAL_OPPORTUNITY_SOURCES.length,14);
 assert.equal(new Set(OFFICIAL_OPPORTUNITY_SOURCES.map(x=>x.id)).size,14);
 assert.ok(OFFICIAL_OPPORTUNITY_SOURCES.every(x=>x.registryStatus.includes('revalidation')||x.registryStatus.includes('resolution')));
 assert.ok(OFFICIAL_OPPORTUNITY_SOURCES.every(x=>x.defaultUrl.startsWith('https://')&&!/allforyoung|linkareer|wevity|allcon|thinkgood|dacon/i.test(x.host)));
});

test('discovery plan creates bounded organizer-site queries and never claims searches were executed',()=>{
 const plan=buildOfficialDiscoveryPlan({audience:'high_school',maxQueries:20});
 assert.equal(plan.queryCount,20);assert.equal(plan.execution,'NOT_EXECUTED_SEARCH_PLAN_ONLY');
 assert.equal(plan.aggregatorSourcesIncluded,false);assert.equal(plan.coverageExhaustive,false);
 assert.ok(plan.queries.some(x=>x.query.includes('site:prompt2026.sto.or.kr')));
 assert.ok(plan.queries.some(x=>x.term==='마이스터고 특성화고'));
 assert.equal(plan.modelCalled,false);assert.equal(plan.externalAuthorized,false);
 assert.throws(()=>buildOfficialDiscoveryPlan({audience:'minor'}));
 assert.throws(()=>buildOfficialDiscoveryPlan({categories:['unknown']}));
});

test('registered official URL resolver rejects unregistered hosts, credentials, ports, fragments and HTTP',()=>{
 assert.equal(resolveOfficialSourceUrl('mpb-budget-ideas-2026'),'https://www.mpb.go.kr/web/main/bbs/b_0001/3125');
 assert.equal(resolveOfficialSourceUrl('smartcity-ai-2026','https://smartcity-ai.kr/guideline'),'https://smartcity-ai.kr/guideline');
 for(const url of ['http://www.mpb.go.kr/','https://evil.example/','https://user:pass@www.mpb.go.kr/','https://www.mpb.go.kr:8443/','https://www.mpb.go.kr/#notice','https://127.0.0.1/'])assert.throws(()=>resolveOfficialSourceUrl('mpb-budget-ideas-2026',url));
});

test('public address guard rejects private, loopback, link-local, documentation and reserved addresses',()=>{
 for(const ip of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.1.1','169.254.1.1','100.64.0.1','198.18.0.1','203.0.113.1','224.0.0.1','::1','fc00::1','fe80::1','2001:db8::1'])assert.equal(isPublicResearchAddress(ip),false,ip);
 for(const ip of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111'])assert.equal(isPublicResearchAddress(ip),true,ip);
});

test('HTML capture extracts same-host links and keeps every mandatory rule unknown until review',async()=>{
 const now=Date.parse('2026-11-30T07:00:00Z');
 const result=await captureOfficialPage('mpb-budget-ideas-2026',null,{transport,clock:()=>now});
 const c=result.capture;
 assert.equal(c.title,'2026 아이디어 공모 안내');assert.equal(c.description,'참가 자격과 접수 안내');
 assert.match(c.bodyText,/고등학생 참가 자격/);assert.ok(c.keywordSignals.some(x=>x.term==='고등학생'&&x.present));
 assert.equal(c.candidateFacts.deadline.status,'candidate_unverified');assert.match(c.candidateFacts.deadline.value,/2026.12.14/);
 assert.equal(c.candidateFacts.eligibility.status,'candidate_unverified');assert.match(c.candidateFacts.eligibility.value,/국민 누구나/);
 assert.equal(c.candidateFacts.deadline.verified,false);
 assert.equal(c.observedAt,now);assert.equal(c.captureStatus,'captured_unreviewed');
 assert.equal(c.canonicalUrl,'https://www.mpb.go.kr/web/main/bbs/b_0001/3125');
 assert.equal(c.attachmentCandidates.length,2);assert.equal(c.attachmentCandidates[0].url,'https://www.mpb.go.kr/files/guide.pdf');assert.match(c.attachmentCandidates[1].label,/신청서.hwpx/);
 assert.ok(c.relatedLinks.every(x=>new URL(x.url).hostname==='www.mpb.go.kr'));
 assert.ok(Object.values(c.fieldLedger).every(x=>x.status==='unknown'&&x.value===null));
 assert.equal(c.claims.noticeCurrentVerified,false);assert.equal(c.claims.eligibilityVerified,false);
 assert.equal(c.claims.submissionAuthorized,false);assert.equal(c.claims.modelCalled,false);
});

test('capture rejects redirects, mismatched final URLs, wrong content types and oversized bodies',async()=>{
 const now=Date.parse('2026-11-30T07:00:00Z');
 await assert.rejects(()=>captureOfficialPage('mpb-budget-ideas-2026',null,{clock:()=>now,transport:async url=>({status:302,finalUrl:url.href,headers:{'content-type':'text/html'},body:html})}));
 await assert.rejects(()=>captureOfficialPage('mpb-budget-ideas-2026',null,{clock:()=>now,transport:async url=>({status:200,finalUrl:'https://evil.example/',headers:{'content-type':'text/html'},body:html})}));
 await assert.rejects(()=>captureOfficialPage('mpb-budget-ideas-2026',null,{clock:()=>now,transport:async url=>({status:200,finalUrl:url.href,headers:{'content-type':'application/pdf'},body:html})}));
 await assert.rejects(()=>captureOfficialPage('mpb-budget-ideas-2026',null,{clock:()=>now,transport:async url=>({status:200,finalUrl:url.href,headers:{'content-type':'text/html'},body:Buffer.alloc(1024*1024+1)})}));
});

test('staging capture requires explicit root marker, stores immutable digest-addressed bytes and detects source changes',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 initializeOfficialDiscovery(root);
 const now=Date.parse('2026-11-30T07:00:00Z');
 const first=await captureOfficialPage('mpb-budget-ideas-2026',null,{transport,clock:()=>now});
 const saved=persistOfficialCapture(root,first.capture,first.rawHtml);
 assert.equal(saved.changeDetection,'first_capture');assert.equal(saved.affectedFieldsInvalidated,false);
 assert.equal(readFileSync(saved.rawPath).equals(html),true);
 const secondHtml=Buffer.from(html.toString('utf8').replace('참가 자격과 접수 안내','마감 변경 공지'));
 const second=await captureOfficialPage('mpb-budget-ideas-2026',null,{clock:()=>now+60000,transport:async url=>({status:200,finalUrl:url.href,headers:{'content-type':'text/html'},body:secondHtml})});
 const updated=persistOfficialCapture(root,second.capture,second.rawHtml);
 assert.equal(updated.changeDetection,'content_changed');assert.equal(updated.affectedFieldsInvalidated,true);
 assert.notEqual(updated.contentDigest,saved.contentDigest);
 assert.throws(()=>persistOfficialCapture(join(root,'missing'),second.capture,second.rawHtml));
});

test('registry does not accept arbitrary network URLs and capture is non-authorizing by construction',async()=>{
 const now=Date.parse('2026-11-30T07:00:00Z');
 const result=await captureOfficialPage('fipa-3s-2026',null,{transport:async url=>({status:200,finalUrl:url.href,headers:{'content-type':'text/html'},body:html}),clock:()=>now});
 assert.equal(result.capture.registryStatus,'organizer_notice_resolution_required');
 assert.equal(result.capture.captureStatus,'captured_unreviewed');
 assert.equal(result.capture.claims.applicationReady,false);
 assert.equal(result.capture.claims.externalAuthorized,false);
 assert.equal(result.capture.claims.additionalSpendAuthorizedKrw,0);
});


test('discovery state verifies snapshot hashes and rejects path traversal in metadata',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 initializeOfficialDiscovery(root);
 const now=Date.parse('2026-11-30T07:00:00Z');
 const first=await captureOfficialPage('mpb-budget-ideas-2026',null,{transport,clock:()=>now});
 const saved=persistOfficialCapture(root,first.capture,first.rawHtml);
 let state=readOfficialDiscoveryState(root);
 assert.equal(state.capturedCount,1);
 assert.equal(state.captures[0].contentDigest,saved.contentDigest);
 assert.equal(state.allCurrentNoticesVerified,false);
 assert.equal(state.plan.queryCount,32);
 const {writeFileSync}=await import('node:fs');
 writeFileSync(saved.metadataPath,JSON.stringify({...first.capture,rawFile:'../../GUINYOON-V1-STAGING'}));
 state=readOfficialDiscoveryState(root);
 assert.equal(state.capturedCount,0);
});

test('official source batch capture initializes staging before bounded concurrent requests and preserves failures',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 let active=0,maxActive=0;
 const batchTransport=async url=>{
  active++;maxActive=Math.max(maxActive,active);
  try{
   await new Promise(resolve=>setTimeout(resolve,10));
   if(url.hostname==='fipa.or.kr')throw Error('temporary source failure');
   return {status:200,finalUrl:url.href,headers:{'content-type':'text/html'},body:html};
  }finally{active--;}
 };
 const result=await captureOfficialSourcesToStaging(root,['mpb-budget-ideas-2026','smartcity-ai-2026','seoul-tourism-prompt-2026','fipa-3s-2026'],{transport:batchTransport,clock:()=>Date.parse('2026-11-30T07:00:00Z')});
 assert.equal(result.requested,4);assert.equal(result.succeeded,3);assert.equal(result.failed,1);
 assert.equal(maxActive,4);
 assert.deepEqual(result.results.map(x=>x.status),['captured_unreviewed','captured_unreviewed','captured_unreviewed','capture_failed']);
 assert.equal(result.modelCalled,false);assert.equal(result.externalAuthorized,false);assert.equal(result.submissionAuthorized,false);
 assert.equal(readOfficialDiscoveryState(root).capturedCount,3);
 await assert.rejects(()=>captureOfficialSourcesToStaging(root,['mpb-budget-ideas-2026','mpb-budget-ideas-2026']));
 await assert.rejects(()=>captureOfficialSourcesToStaging(root,['unregistered-source']));
});

test('official capture forwards cancellation and rejects work already cancelled',async()=>{
 const controller=new AbortController();let observed=null,called=false;
 const result=await captureOfficialPage('mpb-budget-ideas-2026',null,{signal:controller.signal,transport:async(url,options)=>{called=true;observed=options.signal;return transport(url)}});
 assert.equal(called,true);assert.equal(observed,controller.signal);assert.equal(result.capture.captureStatus,'captured_unreviewed');
 controller.abort();called=false;
 await assert.rejects(()=>captureOfficialPage('mpb-budget-ideas-2026',null,{signal:controller.signal,transport:async()=>{called=true;return null}}),/cancelled/);
 assert.equal(called,false);
});

test('snapshot comparison is keyed by source and requested document URL, not by source alone',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 initializeOfficialDiscovery(root);
 const now=Date.parse('2026-11-30T07:00:00Z');
 const urlA='https://www.mpb.go.kr/web/main/bbs/b_0001/3125',urlB='https://www.mpb.go.kr/web/main/bbs/b_0001/3126';
 // Both pages declare the same canonical URL, so canonical alone must not decide document identity.
 const bodyB=Buffer.from(html.toString('utf8').replace('참가 자격과 접수 안내','다른 공고 본문'));
 const bodyA2=Buffer.from(html.toString('utf8').replace('참가 자격과 접수 안내','마감 변경 공지'));
 const serve=body=>async url=>({status:200,finalUrl:url.href,headers:{'content-type':'text/html'},body});
 const capture=async(url,body,at)=>{const r=await captureOfficialPage('mpb-budget-ideas-2026',url,{transport:serve(body),clock:()=>at});return persistOfficialCapture(root,r.capture,r.rawHtml);};
 const a1=await capture(urlA,html,now);
 assert.equal(a1.changeDetection,'first_capture');
 const b1=await capture(urlB,bodyB,now+60000);
 assert.equal(b1.changeDetection,'first_capture');assert.equal(b1.affectedFieldsInvalidated,false);
 assert.equal(JSON.parse(readFileSync(b1.metadataPath,'utf8')).previousDigest,null);
 const a2=await capture(urlA,html,now+120000);
 assert.equal(a2.changeDetection,'unchanged');assert.equal(a2.affectedFieldsInvalidated,false);
 const a3=await capture('https://WWW.MPB.GO.KR/web/main/bbs/b_0001/3125',bodyA2,now+180000);
 assert.equal(a3.changeDetection,'content_changed');assert.equal(a3.affectedFieldsInvalidated,true);
 assert.equal(JSON.parse(readFileSync(a3.metadataPath,'utf8')).previousDigest,a1.contentDigest);
 const b2=await capture(urlB,bodyB,now+240000);
 assert.equal(b2.changeDetection,'unchanged');
 const state=readOfficialDiscoveryState(root);
 assert.equal(state.capturedCount,3);
 assert.deepEqual(new Set(state.captures.map(x=>x.documentUrl)),new Set([urlA,urlB]));
});

test('distinct requested URLs preserve separate snapshots when their bytes match',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 initializeOfficialDiscovery(root);
 const now=Date.parse('2026-11-30T07:00:00Z');
 const sourceId='mpb-budget-ideas-2026';
 const urlA='https://www.mpb.go.kr/web/main/bbs/b_0001/3125',urlB=urlA+'?notice=2';
 const a1=await captureOfficialPage(sourceId,urlA,{transport,clock:()=>now});
 const b1=await captureOfficialPage(sourceId,urlB,{transport,clock:()=>now+60000});
 const savedA=persistOfficialCapture(root,a1.capture,a1.rawHtml);
 const savedB=persistOfficialCapture(root,b1.capture,b1.rawHtml);
 assert.equal(savedA.contentDigest,savedB.contentDigest);
 assert.equal(savedB.changeDetection,'first_capture');
 assert.notEqual(savedA.metadataPath,savedB.metadataPath);
 assert.notEqual(savedA.rawPath,savedB.rawPath);
 assert.equal(JSON.parse(readFileSync(savedA.metadataPath,'utf8')).requestedUrl,urlA);
 assert.deepEqual(readOfficialDiscoveryState(root).captures.map(item=>item.documentUrl),[urlB,urlA]);

 const repeat=await captureOfficialPage(sourceId,urlA,{transport,clock:()=>now+120000});
 const again=persistOfficialCapture(root,repeat.capture,repeat.rawHtml);
 assert.equal(again.metadataPath,savedA.metadataPath);
 assert.equal(again.changeDetection,'unchanged');
 assert.equal(again.affectedFieldsInvalidated,false);
 assert.equal(readOfficialDiscoveryState(root).capturedCount,2);

 const changedHtml=Buffer.from(html.toString('utf8').replace('참가 자격과 접수 안내','변경된 두 번째 공고'));
 const b2=await captureOfficialPage(sourceId,urlB,{transport:async url=>({...await transport(url),body:changedHtml}),clock:()=>now+180000});
 const changed=persistOfficialCapture(root,b2.capture,b2.rawHtml);
 assert.equal(changed.changeDetection,'content_changed');
 assert.equal(JSON.parse(readFileSync(changed.metadataPath,'utf8')).previousDigest,savedB.contentDigest);

 const retried=persistOfficialCapture(root,b1.capture,b1.rawHtml);
 assert.equal(retried.changeDetection,'unchanged');
 assert.equal(retried.affectedFieldsInvalidated,false);
 const state=readOfficialDiscoveryState(root);
 assert.deepEqual(state.captures.map(item=>[item.documentUrl,item.contentDigest]),[
  [urlB,changed.contentDigest],[urlA,savedA.contentDigest],[urlB,savedB.contentDigest]
 ]);
 const b3=await captureOfficialPage(sourceId,urlB,{transport,clock:()=>now+240000});
 const reverted=persistOfficialCapture(root,b3.capture,b3.rawHtml);
 assert.equal(reverted.metadataPath,savedB.metadataPath);
 assert.equal(reverted.changeDetection,'content_changed');
 assert.equal(JSON.parse(readFileSync(reverted.metadataPath,'utf8')).previousDigest,changed.contentDigest);
});

test('legacy snapshot filenames and metadata without a document identity are read safely',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 initializeOfficialDiscovery(root);
 const now=Date.parse('2026-11-30T07:00:00Z');
 const urlB='https://www.mpb.go.kr/web/main/bbs/b_0001/3126';
 const first=await captureOfficialPage('mpb-budget-ideas-2026',null,{transport,clock:()=>now});
 const {metadata:legacy,path:legacyMetadataPath}=seedLegacySnapshot(root,first);
 const state=readOfficialDiscoveryState(root);
 assert.equal(state.capturedCount,1);assert.equal(state.captures[0].documentUrl,legacy.requestedUrl);
 const other=await captureOfficialPage('mpb-budget-ideas-2026',urlB,{transport,clock:()=>now+60000});
 assert.equal(persistOfficialCapture(root,other.capture,other.rawHtml).changeDetection,'first_capture');
 assert.equal(JSON.parse(readFileSync(legacyMetadataPath,'utf8')).requestedUrl,legacy.requestedUrl);
 const again=await captureOfficialPage('mpb-budget-ideas-2026',null,{transport,clock:()=>now+120000});
 const refreshed=persistOfficialCapture(root,again.capture,again.rawHtml);
 assert.equal(refreshed.changeDetection,'unchanged');
 assert.notEqual(basename(refreshed.metadataPath),legacy.contentDigest+'.json');
 assert.notEqual(basename(refreshed.rawPath),legacy.rawFile);
 assert.deepEqual(readOfficialDiscoveryState(root).captures.map(item=>item.documentUrl),[legacy.requestedUrl,urlB]);
});

test('legacy snapshots without a valid requested URL are excluded from document comparisons',async t=>{
 const now=Date.parse('2026-11-30T07:00:00Z');
 const sourceId='mpb-budget-ideas-2026';
 const first=await captureOfficialPage(sourceId,null,{transport,clock:()=>now});
 const changedHtml=Buffer.from(html.toString('utf8').replace('참가 자격과 접수 안내','변경 공지'));
 const second=await captureOfficialPage(sourceId,null,{transport:async url=>({...await transport(url),body:changedHtml}),clock:()=>now+60000});
 for(const requestedUrl of [undefined,'https://evil.example/web/main/bbs/b_0001/3125']){
  const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
  initializeOfficialDiscovery(root);
  seedLegacySnapshot(root,{...first,capture:{...first.capture,requestedUrl}});
  assert.equal(readOfficialDiscoveryState(root).captures[0].documentUrl,null);
  assert.equal(persistOfficialCapture(root,second.capture,second.rawHtml).changeDetection,'first_capture');
 }
});

test('a snapshot whose metadata URL disagrees with its filename cannot become a baseline',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 initializeOfficialDiscovery(root);
 const now=Date.parse('2026-11-30T07:00:00Z');
 const sourceId='mpb-budget-ideas-2026';
 const first=await captureOfficialPage(sourceId,null,{transport,clock:()=>now});
 const saved=persistOfficialCapture(root,first.capture,first.rawHtml);
 const urlB=first.capture.requestedUrl+'?notice=2';
 const metadata=JSON.parse(readFileSync(saved.metadataPath,'utf8'));
 writeFileSync(saved.metadataPath,JSON.stringify({...metadata,requestedUrl:urlB,documentUrl:urlB}));
 assert.equal(readOfficialDiscoveryState(root).capturedCount,0);
 const second=await captureOfficialPage(sourceId,urlB,{transport,clock:()=>now+60000});
 assert.equal(persistOfficialCapture(root,second.capture,second.rawHtml).changeDetection,'first_capture');
});

test('persist rejects a capture whose requested URL is outside the registered official host',async t=>{
 const root=setup();t.after(()=>rmSync(root,{recursive:true,force:true}));
 initializeOfficialDiscovery(root);
 const first=await captureOfficialPage('mpb-budget-ideas-2026',null,{transport,clock:()=>Date.parse('2026-11-30T07:00:00Z')});
 for(const requestedUrl of ['https://evil.example/web/main/bbs/b_0001/3125','http://www.mpb.go.kr/web/main/bbs/b_0001/3125',null])
  assert.throws(()=>persistOfficialCapture(root,{...first.capture,requestedUrl},first.rawHtml));
});
