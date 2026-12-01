// Provider-specific descriptors only. No external invocation is implemented or enabled.
export const ADAPTER_CATALOG=Object.freeze({
 chatgpt_manual:Object.freeze({id:'chatgpt_manual',transport:'manual_handoff',enabled:true,external:false}),
 openai_api:Object.freeze({id:'openai_api',transport:'openai_responses_api',enabled:false,external:true,reason:'separate API billing; budget is locked at 0 KRW'}),
 synthetic:Object.freeze({id:'synthetic',transport:'offline_container',enabled:true,external:false}),
 codex:Object.freeze({id:'codex',transport:'official_cli',command:'codex',enabled:false,external:true}),
 claude:Object.freeze({id:'claude',transport:'official_cli',command:'claude',enabled:false,external:true}),
 opencode:Object.freeze({id:'opencode',transport:'official_cli',command:'opencode',enabled:false,external:true}),
 orca:Object.freeze({id:'orca',transport:'unverified',enabled:false,external:true})
});
export function selectAdapter(id){
 if(typeof id!=='string'||!Object.hasOwn(ADAPTER_CATALOG,id)||!ADAPTER_CATALOG[id].enabled)throw Error('adapter disabled pending verification');
 return ADAPTER_CATALOG[id];
}
