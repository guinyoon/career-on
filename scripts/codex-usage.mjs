import {readCodexUsage} from '../src/codex-usage.mjs';
try{if(process.argv.length!==2)throw Error('no arguments');console.log(JSON.stringify(await readCodexUsage()));}catch{console.error('Codex usage not verified; no model called.');process.exitCode=1;}
