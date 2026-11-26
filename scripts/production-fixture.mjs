import {runProductionFixture} from '../src/production-fixture.mjs';
try{const args=process.argv.slice(2);if(args.length>1||args.length===1&&args[0]!=='--execute-synthetic')throw Error('invalid command');console.log(JSON.stringify(await runProductionFixture({execute:args.length===1})));}catch{console.error('Fixture blocked or failed; no production approval.');process.exitCode=1;}
