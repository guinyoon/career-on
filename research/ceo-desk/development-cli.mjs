import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {exportScopedWorkspace} from './scoped-workspace.mjs';
import {DevelopmentDesk} from './development-desk.mjs';
const dir=new URL('../../.ceo-research-state/',import.meta.url);
const [command,idOrFile,file,sourceFile]=process.argv.slice(2);
const read=p=>{if(!p)throw Error('JSON file required');const raw=readFileSync(p);if(raw.length>1500000)throw Error('input too large');return JSON.parse(raw.toString('utf8'));};
mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(fileURLToPath(new URL('development-desk.sqlite',dir)));
db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL');
try{
 const d=new DevelopmentDesk(db);
 let out;
 switch(command){
  case 'plan':out=d.plan(read(idOrFile));break;
  case 'workspace':{const task=d.inspect(idOrFile);if(task.state!=='handed_off')throw Error('existing handoff required');out=exportScopedWorkspace({repo:fileURLToPath(new URL('../../',import.meta.url)),root:fileURLToPath(new URL('dev-workspaces/',dir)),packet:d.handoff(idOrFile)});break;}
  case 'handoff':out=d.handoff(idOrFile);break;
  case 'receive':out=d.receive(idOrFile,read(file),sourceFile?read(sourceFile):[]);break;
  case 'abandon':out=d.abandon(idOrFile,file);break;
  case 'rework':out=d.rework(idOrFile,file);break;
  case 'verify-diff':out=d.verifyDiff(idOrFile,{repo:fileURLToPath(new URL('../../',import.meta.url)),candidateCommit:file});break;
  case 'list':out=d.list();break;
  case 'inspect':out=d.inspect(idOrFile);break;
  default:out={commands:['plan <spec.json>','handoff <id>','workspace <id>','receive <id> <result.json> [sources.json]','rework <id> <reason>','abandon <id> <reason>','list','inspect <id>','verify-diff <id> <candidateCommit>'],executionAuthorized:false};
 }
 console.log(JSON.stringify(out,null,2));
}catch(e){console.error(String(e.message).slice(0,300));process.exitCode=1;}finally{db.close();}
