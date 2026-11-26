import {resolve,join} from 'node:path';
import {lstatSync,realpathSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {freemem} from 'node:os';
import {OptimizationWatch,detailProbe} from '../src/optimization-watch.mjs';
import {readLhmSensors} from '../src/lhm-sensors.mjs';
const root=resolve('.enterprise-staging'),marker=join(root,'GUINYOON-V1-STAGING');
const ordinary=(p,dir)=>{const s=lstatSync(p);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&realpathSync(p).toLowerCase()===p.toLowerCase();};
if(process.platform!=='win32'||process.argv.length!==2||!ordinary(root,true)||!ordinary(marker,false)||lstatSync(marker).size>64||readFileSync(marker,'utf8').trim()!=='guinyoon-v1-staging-v1')throw Error('dedicated staging required');
const target=join(root,'resource-watch-status.json'),watch=new OptimizationWatch({detail:async()=>{
 const s=await readLhmSensors();
 if(s.cpuTempC===null||s.cpuTempC>=75||freemem()<2048*1048576)throw Error('detail deferred under pressure');
 return detailProbe();
}});
let timer;
function publish(){
 try{
  try{if(!ordinary(target,false))throw Error('invalid snapshot target');}catch(e){if(e.code!=='ENOENT')throw e;}
  const tmp=join(root,'resource-watch-'+randomUUID()+'.tmp');
  writeFileSync(tmp,JSON.stringify({...watch.snapshot(),snapshotIntervalMs:15000}),{flag:'wx',mode:0o600});
  renameSync(tmp,target);
 }catch{watch.stop();clearInterval(timer);process.exitCode=1;}
}
watch.start();publish();
if(watch.running)timer=setInterval(publish,15000);
function stop(){clearInterval(timer);watch.stop();publish();}
process.once('SIGINT',stop);process.once('SIGTERM',stop);
