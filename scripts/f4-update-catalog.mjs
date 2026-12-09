import {readFileSync,writeFileSync} from 'node:fs';
import {buildSurfaces} from '../contracts/v1/commands/catalog.mjs';
const file=new URL('../contracts/v1/commands/catalog.json',import.meta.url),catalog=JSON.parse(readFileSync(file,'utf8'));
const id={type:'string',pattern:'^[A-Za-z0-9_-]{1,80}$'},sha={type:'string',pattern:'^sha256:[a-f0-9]{64}$'};
const reference={type:'object',properties:{artifactId:{type:'string',pattern:'^ART-[A-Za-z0-9_-]{1,76}$'},digest:sha},required:['artifactId','digest'],additionalProperties:false};
const files={type:'array',minItems:1,maxItems:20,items:{type:'object',properties:{fileId:{type:'string',pattern:'^FILE-[A-Za-z0-9_-]{1,75}$'},digest:sha,artifacts:{type:'array',maxItems:20,items:reference},activityIds:{type:'array',maxItems:100,uniqueItems:true,items:{type:'string',maxLength:160}}},required:['fileId','digest','artifacts','activityIds'],additionalProperties:false}};
const project={projectId:id},version={schemaVersion:{const:1}};
const result={type:'object',required:['schemaVersion','projectId','recordId','digest','submissionAuthorized','declarationVerifiedBySystem']};
const entries=[
 {name:'evidence.ai_usage',inputSchema:{type:'object',$ref:'../command-io.schema.json#/$defs/aiUsageEvidenceInput'},scopes:['activity:read'],confirmation:'none',effect:'read',resultSchema:{type:'object',$ref:'../command-io.schema.json#/$defs/aiUsageEvidenceResult'},availability:'backend_only',transport:{service:'careeron',authentication:'v1-service-token',method:'GET',path:'/v1/projects/{projectId}/ai-usage-evidence'},bindings:{}},
 {name:'evidence.declare_artifact',inputSchema:{type:'object',properties:{...project,...version,...reference.properties,aiAssisted:{enum:[true,false,'unknown']}},required:['projectId','schemaVersion','artifactId','digest','aiAssisted'],additionalProperties:false},scopes:['activity:ingest'],confirmation:'required',effect:'write',resultSchema:result,availability:'backend_only',transport:{service:'careeron',authentication:'v1-service-token',method:'POST',path:'/v1/projects/{projectId}/ai-usage-evidence/artifacts'},bindings:{}},
 {name:'evidence.bind_submission',inputSchema:{type:'object',properties:{...project,...version,submissionId:{type:'string',pattern:'^SUB-[A-Za-z0-9_-]{4,76}$'},projectVersion:{type:'integer',minimum:1,maximum:9007199254740991},files},required:['projectId','schemaVersion','submissionId','projectVersion','files'],additionalProperties:false},scopes:['activity:ingest'],confirmation:'required',effect:'write',resultSchema:result,availability:'backend_only',transport:{service:'careeron',authentication:'v1-service-token',method:'POST',path:'/v1/projects/{projectId}/ai-usage-evidence/submissions'},bindings:{}},
];
for(const entry of entries){catalog.commands=catalog.commands.filter(c=>c.name!==entry.name);catalog.commands.push(entry);}
writeFileSync(file,JSON.stringify(catalog,null,2)+'\n');
writeFileSync(new URL('../contracts/v1/commands/surfaces.json',import.meta.url),JSON.stringify(buildSurfaces(catalog),null,2)+'\n');
