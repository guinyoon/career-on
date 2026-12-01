import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {captureEvidence,buildResearchBatch,buildRequest} from './research-packets-v5.mjs';
const raw=Buffer.from('<html>fixture notice</html>'),hash=createHash('sha256').update(raw).digest('hex'),url='https://example.org/notice';
const capture={requestedUrl:url,contentDigest:hash,rawHtmlBase64:raw.toString('base64'),title:'Fixture',bodyText:'Untrusted text',observedAt:123};
const ev=captureEvidence({state:'result_received',result:JSON.stringify(capture)});
const job={id:'J-1',target:url,mode:'gpt',state:'waiting_model',dependenciesReady:true,kind:'verify_notice_and_rules',priority:90,evidence:{digest:hash},deps:[]};
const base={jobs:[job],projects:[],tasks:[],sources:{},captures:[ev]};
test('captured bytes must match claimed digest; invalid data is not a source',()=>{
 assert.equal(ev.rawDigestMatched,true);assert.equal(ev.officialFactsVerified,false);
 assert.equal(captureEvidence({state:'failed',result:capture}),null);
 assert.equal(captureEvidence({state:'result_received',result:{...capture,rawHtmlBase64:Buffer.from('changed').toString('base64')}}),null);
 assert.equal(captureEvidence({state:'result_received',result:{...capture,requestedUrl:'http://example.org'}}),null);
});
test('bound packet includes evidence; stale capture and tampering fail',()=>{
 const b=buildResearchBatch(base);assert.equal(b.packets.length,1);assert.equal(b.packets[0].capturedEvidence[0].digest,hash);
 const req=buildRequest(b.packets[0]);assert.equal(req.store,false);assert.equal(req.stream,true);assert.ok(req.input[0].content.includes('Untrusted text'));assert.throws(()=>buildRequest({...b.packets[0],priority:1}),/digest/);
 assert.equal(buildResearchBatch({...base,captures:[]}).skipped[0].reason,'source_version_not_available');
});
test('cap at ten and do not schedule competing host or expired project',()=>{
 const jobs=Array.from({length:12},(_,i)=>({...job,id:'J'+i,target:'https://host'+i+'.example.org/',kind:'advance_project_research'}));
 assert.equal(buildResearchBatch({...base,jobs}).packets.length,10);
 assert.throws(()=>buildResearchBatch(base,{limit:11}));
 const a={...job,id:'A',kind:'advance_project_research'},b={...a,id:'B',target:'https://example.org/other'};
 assert.equal(buildResearchBatch({...base,jobs:[a,b]}).packets.length,1);
 const project={id:'CP01',name:'Expired',deadline:'2025-01-01',officialDeadlineReverified:true,track:'submission_candidate'};
 assert.equal(buildResearchBatch({...base,projects:[project],jobs:[{...a,target:'CP01'}]},{asOf:'2026-12-01T06:00:00Z'}).packets.length,0);
});

test('event host and project share one slot; ended event sites cannot become new active projects',()=>{
 const active={id:'CP06',name:'AI contest',deadline:'2026-12-14',officialDeadlineReverified:true,track:'submission_candidate'};
 const ended={id:'CP10',name:'Ended event',deadline:'2026-11-29',officialDeadlineReverified:true,track:'retrospective'};
 const make=(id,target,priority)=>({...job,id,target,kind:'advance_project_research',priority});
 const r=buildResearchBatch({...base,projects:[active,ended],jobs:[make('A','https://smartcity-ai.kr/',100),make('B','CP06',90),make('C','https://prompt2026.sto.or.kr/',95)]},{asOf:'2026-12-01T06:00:00Z'});
 assert.equal(r.packets.length,1);
 assert.equal(r.packets[0].project.id,'CP06');
 assert.ok(r.skipped.some(x=>x.jobId==='C'&&x.reason==='expired_or_retrospective'));
 assert.ok(r.skipped.some(x=>x.jobId==='B'&&x.reason==='same_project_or_host_in_batch'));
});
