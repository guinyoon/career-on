// Pure, non-executing protocol contract. No spawn, credentials or network.
import { createHash } from 'node:crypto';
export const CLI_CONTRACTS=Object.freeze({
 codex:Object.freeze({version:'0.172.0',protocol:'jsonl',status:'contract_ready'}),
 claude:Object.freeze({version:'2.1.332',protocol:'json',status:'contract_ready'}),
 opencode:Object.freeze({version:'2.0.18',protocol:'unverified',status:'blocked_config_unverified'}),
 orca:Object.freeze({version:null,protocol:'unverified',status:'blocked_cli_unverified'})
});
const schema={type:'object',additionalProperties:false,required:['draft','uncertainties'],properties:{draft:{type:'string',minLength:1,maxLength:5000},uncertainties:{type:'array',maxItems:10,items:{type:'string',minLength:1,maxLength:200}}}};
export const OUTPUT_SCHEMA=JSON.stringify(schema);
const hash=v=>createHash('sha256').update(v).digest('hex');
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
// The first future external pilot must contain only fixed synthetic data.
const pilotPrompt='Return a JSON object with draft and uncertainties. Draft must state exactly: GUINYOON_PILOT_OK. Uncertainties must be an empty array. Do not use tools, inspect files, or make external changes.';
export function planPilot(provider,{runId,generation}){
 if(!id(runId)||!Number.isSafeInteger(generation)||generation<1)throw Error('invalid run binding');
 if(!['codex','claude'].includes(provider))throw Error('provider protocol unverified');
 const args=provider==='codex'
 ?['--ask-for-approval','never','exec','--sandbox','read-only','--ephemeral','--ignore-user-config','--ignore-rules','--skip-git-repo-check','--color','never','--json','--output-schema','output-schema.json','-']
 :['--print','--output-format','json','--input-format','text','--json-schema',OUTPUT_SCHEMA,'--tools','','--restricted','--safe-mode','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--no-chrome','--no-session-persistence','--permission-mode','dontAsk','--permission-prompts','none'];
 const plan={provider,runId,generation,version:CLI_CONTRACTS[provider].version,args,stdin:pilotPrompt,files:provider==='codex'?{'output-schema.json':OUTPUT_SCHEMA}:{},timeoutMs:35000,externalAuthorized:false,paidBudget:0};
 return {...plan,digest:hash(JSON.stringify(plan))};
}
function strictDraft(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='draft,uncertainties'||!text(value.draft,5000)||!Array.isArray(value.uncertainties)||value.uncertainties.length>10||value.uncertainties.some(v=>!text(v,200)))throw Error('invalid structured output');
 return value;
}
function parseText(value){if(typeof value!=='string')throw Error('missing structured result');return strictDraft(JSON.parse(value));}
export function parsePilotOutput(provider,stdout){
 if(typeof stdout!=='string'||Buffer.byteLength(stdout)>131072)throw Error('output limit');
 let value;
 if(provider==='codex'){
  const lines=stdout.trim().split(/\r?\n/);
  if(lines.length>256)throw Error('event limit');
  let completed=0,message=null;
  for(const line of lines){
   const e=JSON.parse(line);
   if(['thread.started','turn.started'].includes(e.type))continue;
   if(e.type==='turn.completed'){completed++;continue;}
   if(e.type==='item.completed'&&e.item?.type==='agent_message'&&message===null){message=e.item.text;continue;}
   // Reasoning, tool calls, errors and unknown events must not be silently accepted.
   throw Error('unexpected Codex event');
  }
  if(completed!==1)throw Error('incomplete Codex output');
  value=parseText(message);
 }else if(provider==='claude'){
  const e=JSON.parse(stdout);
  if(e.type!=='result'||e.subtype!=='success'||e.is_error!==false||e.num_turns!==1)throw Error('Claude unsuccessful or multi-turn');
  value=e.structured_output!==undefined?strictDraft(e.structured_output):parseText(e.result);
 }else throw Error('provider protocol unverified');
 if(value.draft!=='GUINYOON_PILOT_OK'||value.uncertainties.length!==0)throw Error('pilot expectation not met');
 return {kind:'provider_contract_fixture',provider,draft:value.draft,uncertainties:[],externalAuthorized:false};
}
