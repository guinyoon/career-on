import {createSnapshot,restoreIsolated} from '../src/recovery.mjs';
try{
 const [mode,source,target,...extra]=process.argv.slice(2);
 if(extra.length||!source||!target||!['snapshot','restore-isolated'].includes(mode))throw Error('invalid arguments');
 const result=mode==='snapshot'?await createSnapshot(source,target):await restoreIsolated(source,target);
 console.log(JSON.stringify(result));
}catch{console.error('Recovery operation rejected or failed. Inspect local paths, manifest and integrity. No automatic retry.');process.exitCode=1;}
