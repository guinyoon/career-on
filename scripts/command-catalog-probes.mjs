// Synthetic compatibility probes. fetchImpl returns in-memory Responses; no socket or file export.
import {main} from '../apps/cli/src/cli.mjs';
import {TOOLS} from '../apps/mcp/src/tools.mjs';
const sample = {schemaVersion:1,status:'ok',principal:{id:'fixture'},opportunityId:'OPP-fixture',revision:1,state:'open',
  items:[],tasks:[],deadlines:[],eligibility:[],sourceRefs:[],nextCursor:null,hasMore:false};
const cases=[
 ['system.health',['health','--json'],{}],['system.principal',['whoami','--json'],{}],
 ['opportunity.search',['opportunities','--limit','1','--json'],{limit:1}],
 ['opportunity.get',['opportunity','OPP-fixture','--revision','2'],{opportunityId:'OPP-fixture',revision:2}],
 ['opportunity.deadlines',['deadlines','OPP-fixture','--json'],{opportunityId:'OPP-fixture'}],
 ['team.tasks',['tasks','project-fixture','--status','open','--limit','1','--json'],{projectId:'project-fixture',status:'open',limit:1}],
 ['event.list',['events','--types','opportunity.created','--all','--max-pages','1','--json'],{types:'opportunity.created',all:true,'max-pages':1}],
 ['candidate.list',['candidates','--limit','1','--json'],{limit:1}],
 ['events.export',['export','events','--types','opportunity.created','--max-pages','1'],{types:'opportunity.created','max-pages':1}],
 ['deadlines.export',['export','deadlines','OPP-fixture'],{opportunityId:'OPP-fixture'}],
 ['opportunity.export',['export','opportunity','OPP-fixture','--revision','2'],{opportunityId:'OPP-fixture',revision:2}],
 ['candidates.export',['export','candidates','--max-pages','1'],{'max-pages':1}],
];
export async function probeAdapters(catalog) {
 const errors=[];
 for(const [name,argv,input] of cases) {
  const c=catalog.commands.find(c=>c.name===name),binding=c?.bindings.cli;
  if(!binding?.inputSchema||!binding.output){errors.push(name+': CLI projection missing');continue;}
  for(const key of Object.keys(input))if(!binding.inputSchema.properties[key])errors.push(name+': CLI input missing '+key);
  let out='',err='',calls=0;
  const code=await main(argv,{env:{CAREERON_API:'http://127.0.0.1',CAREERON_API_TOKEN:'synthetic_fixture_'.repeat(3)},
   stdout:s=>{out+=s;},stderr:s=>{err+=s;},fetchImpl:async(url,options)=>{
    calls++;
    const expected=c.transport.path.replace('{opportunityId}','OPP-fixture').replace('{projectId}','project-fixture');
    if(new URL(url).pathname!==expected||options.method!=='GET')errors.push(name+': CLI transport differs');
    return new Response(JSON.stringify(sample),{headers:{'content-type':'application/json'}});
   }});
  if(code!==0||err||calls!==1){errors.push(name+': CLI synthetic execution failed');continue;}
  let parsed;try{parsed=JSON.parse(out);}catch{errors.push(name+': CLI JSON output differs');continue;}
  const data=binding.output.unwrap===null?parsed:parsed[binding.output.unwrap];
  if(!data||!c.resultSchema.required.every(key=>Object.hasOwn(data,key)))errors.push(name+': CLI canonical result differs');
  if(binding.output.formats.includes('csv')) {
    let csv='';const csvCode=await main([...argv.filter(x=>x!=='--json'),'--format','csv'],{
     env:{CAREERON_API:'http://127.0.0.1',CAREERON_API_TOKEN:'synthetic_fixture_'.repeat(3)},stdout:s=>{csv+=s;},stderr:()=>{},
     fetchImpl:async()=>new Response(JSON.stringify(sample),{headers:{'content-type':'application/json'}})});
    if(csvCode!==0||!csv.includes(','))errors.push(name+': CSV output differs');
  }
 }
 for(const c of catalog.commands.filter(c=>c.bindings.mcp?.available)) {
  const tool=TOOLS.find(t=>t.name===c.bindings.mcp.name);let calls=0;
  const args={};for(const key of tool.inputSchema.required??[])args[key]=key==='projectId'?'project-fixture':'OPP-fixture';
  const data=await tool.run({get:async(path)=>{calls++;const expected=c.transport.path.replace('{opportunityId}','OPP-fixture').replace('{projectId}','project-fixture');
   if(path!==expected)errors.push(c.name+': MCP transport differs');return{body:sample};}},args);
  if(calls!==1||!data||!c.resultSchema.required.every(key=>Object.hasOwn(data,key)))errors.push(c.name+': MCP canonical result differs');
 }
 return errors;
}
