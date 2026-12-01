export function routeWork(kind){
 const local=['schedule','quality_audit','official_source_capture','opportunity_discovery','project_evidence_audit',
  'opportunity_intake','opportunity_deduplication','eligibility_rule_check','deadline_comparison',
  'opportunity_notification','proposal_decision','run_existing_tests','model_output_validation'];
 const chat=['strategy','planning','idea','research_analysis','proposal','review',
  'extract_unstructured_requirements','synthesize_conflicting_sources','proposal_options','user_scenario_draft'];
 const code=['implementation','code_fix','code_test'];
 if(local.includes(kind))return {channel:'local_engine',automatic:true,modelRequired:false};
 if(chat.includes(kind))return {channel:'chatgpt_interactive',automatic:false,modelRequired:true,preferredEffort:'instant'};
 if(code.includes(kind))return {channel:'codex',automatic:false,modelRequired:true,requiresExecutionApproval:true};
 throw Error('unknown work kind');
}
