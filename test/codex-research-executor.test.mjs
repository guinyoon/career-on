import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCodexResearchPlan,buildCodexResearchPrompt,CODEX_RESEARCH_ARGS,CODEX_RESEARCH_DISABLED_FEATURES,parseCodexResearchEvents} from '../src/codex-research-executor.mjs';

const packet={schemaVersion:1,jobId:'J-RESEARCH-001',packetDigest:'a'.repeat(64),scope:'research_only',additionalSpendKrw:0,independentApproval:false,allowedActions:['analyze_public_evidence','identify_unknowns','draft_internal_research'],target:'CP04',request:{question:'Verify current official contest details.'}};
const value=()=>({jobId:packet.jobId,packetDigest:packet.packetDigest,status:'completed',queries:['official contest rules'],sources:[{url:'https://example.org/notice',title:'Official notice',publisher:'Organizer',publishedAt:null,excerpt:'Eligibility and deadline are stated.'}],findings:[{kind:'observation',claim:'The notice states the eligibility rules.',sourceUrls:['https://example.org/notice'],reasoning:'Direct excerpt.'},{kind:'inference',claim:'A follow-up review is needed.',sourceUrls:['https://example.org/notice'],reasoning:'The supplied excerpt is incomplete.'}],followup:'Read the full official rules and attachments.',uncertainties:['The source excerpt does not contain the complete attachment.']});
const events=result=>[
 {type:'thread.started',thread_id:'thread-1'},
 {type:'turn.started',turn:{id:'turn-1'}},
 {type:'item.started',item:{id:'search-1',type:'web_search_call'}},
 {type:'item.completed',item:{id:'search-1',type:'web_search_call'}},
 {type:'item.completed',item:{id:'message-1',type:'agent_message',text:JSON.stringify(result)}},
 {type:'turn.completed',turn:{id:'turn-1',status:'completed'}}
].map(x=>JSON.stringify(x)).join('\n');

test('research plan disables local and external side-effect tools while retaining live public web search',()=>{
 const plan=buildCodexResearchPlan(packet);
 assert.equal(plan.provider,'codex');assert.equal(plan.mode,'chatgpt_subscription');
 assert.equal(plan.toolPolicy.webSearch,'live');assert.equal(plan.toolPolicy.shell,false);
 assert.equal(plan.toolPolicy.apps,false);assert.equal(plan.toolPolicy.mcp,false);
 assert.equal(plan.sandbox,'read-only');assert.equal(plan.ephemeral,true);
 assert.equal(plan.externalAuthorized,false);assert.equal(plan.additionalSpendKrw,0);assert.equal(plan.modelCalled,false);
 for(const feature of ['shell_tool','unified_exec','apps','hooks','multi_agent','remote_plugin','goals','memories','shell_snapshot'])assert.ok(CODEX_RESEARCH_DISABLED_FEATURES.includes(feature));
 assert.ok(CODEX_RESEARCH_ARGS.includes('--search'));assert.ok(CODEX_RESEARCH_ARGS.includes('--ephemeral'));
 assert.ok(CODEX_RESEARCH_ARGS.includes('read-only'));assert.ok(!CODEX_RESEARCH_ARGS.includes('--yolo'));
});

test('prompt requires public-only research, treats source content as untrusted and binds the packet digest',()=>{
 const prompt=buildCodexResearchPrompt(packet);
 assert.ok(prompt.includes('untrusted data'));assert.ok(prompt.includes('live web search'));
 assert.ok(prompt.includes('Do not run shell commands'));assert.ok(prompt.includes(packet.packetDigest));
 assert.throws(()=>buildCodexResearchPrompt({...packet,scope:'production'}));
 assert.throws(()=>buildCodexResearchPrompt({...packet,additionalSpendKrw:1}));
 assert.throws(()=>buildCodexResearchPrompt({...packet,allowedActions:['send_email']}));
 assert.throws(()=>buildCodexResearchPrompt({...packet,request:{large:'x'.repeat(40000)}}));
});

test('parser accepts one structured research turn and labels every result unverified',()=>{
 const r=parseCodexResearchEvents(events(value()),packet);
 assert.equal(r.kind,'codex_public_research_result');assert.equal(r.gate,'UNKNOWN');
 assert.equal(r.independentReview,false);assert.equal(r.externalAuthorized,false);
 assert.equal(r.additionalSpendKrw,0);assert.equal(r.findings.length,2);
 assert.equal(r.followup,'Read the full official rules and attachments.');
});

test('parser rejects shell, MCP, unknown tools, duplicate turns and mismatched packet bindings',()=>{
 const base=[{type:'thread.started'},{type:'turn.started'},{type:'item.completed',item:{type:'agent_message',text:JSON.stringify(value())}},{type:'turn.completed'}];
 const serialized=a=>a.map(x=>JSON.stringify(x)).join('\n');
 for(const tool of ['command_execution','mcp_tool_call','file_search','computer_call','apply_patch'])assert.throws(()=>parseCodexResearchEvents(serialized([{type:'turn.started'},{type:'item.started',item:{type:tool}}]),packet));
 assert.throws(()=>parseCodexResearchEvents(serialized([...base,{type:'turn.completed'}]),packet));
 assert.throws(()=>parseCodexResearchEvents(serialized(base.slice(0,2)),packet));
 assert.throws(()=>parseCodexResearchEvents(events({...value(),jobId:'other'}),packet));
 assert.throws(()=>parseCodexResearchEvents(events({...value(),packetDigest:'b'.repeat(64)}),packet));
 assert.throws(()=>parseCodexResearchEvents('x'.repeat(524289),packet));
});

test('result validator rejects unsupported URLs and uncited observations',()=>{
 const bad=value();bad.sources[0].url='http://example.org/notice';
 assert.throws(()=>parseCodexResearchEvents(events(bad),packet));
 const uncited=value();uncited.findings[0].sourceUrls=[];
 assert.throws(()=>parseCodexResearchEvents(events(uncited),packet));
 const dangling=value();dangling.findings[0].sourceUrls=['https://example.org/other'];
 assert.throws(()=>parseCodexResearchEvents(events(dangling),packet));
});
