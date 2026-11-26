import {checkIsolatedDataPlane} from '../src/isolated-data-plane.mjs';
try{if(process.argv.length!==2)throw Error('no arguments');console.log(JSON.stringify(await checkIsolatedDataPlane()));}catch{console.error('Offline isolation not verified; external model remains disabled.');process.exitCode=1;}
