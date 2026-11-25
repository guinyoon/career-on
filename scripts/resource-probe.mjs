import {collect} from '../src/resource-monitor.mjs';
try{console.log(JSON.stringify(await collect(),null,2));}catch{console.error('Resource sample unavailable');process.exitCode=1;}
