import {initializeTrendMonitor,runTrendMonitor} from '../src/v1-trend-monitor.mjs';
try{
 const [mode,root,...extra]=process.argv.slice(2);
 if(!root||extra.length)throw Error('explicit root required');
 const result=mode==='init'?initializeTrendMonitor(root):mode==='run'?await runTrendMonitor(root):null;
 if(!result)throw Error('mode must be init or run');
 console.log(JSON.stringify(result));
}catch{
 console.error('Trend monitor stopped safely; inspect its local run folder.');
 process.exitCode=1;
}
