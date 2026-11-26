import {initializeIntakeMonitor,runIntakeMonitor} from '../src/v1-intake-monitor.mjs';
try{
 const [cmd,root,ageBand,...extra]=process.argv.slice(2);
 if(extra.length||!root)throw Error('invalid arguments');
 if(cmd==='init'&&!ageBand)console.log(JSON.stringify(initializeIntakeMonitor(root)));
 else if(cmd==='run'&&ageBand)console.log(JSON.stringify(await runIntakeMonitor(root,{ageBand})));
 else throw Error('invalid arguments');
}catch{console.error('Intake monitor stopped; check local report or interrupted day. No automatic replay.');process.exitCode=1;}
