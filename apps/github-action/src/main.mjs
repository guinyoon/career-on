import {appendFileSync} from 'node:fs';
import {executeAction} from './run.mjs';
try{
 const result=await executeAction();
 if(process.env.GITHUB_OUTPUT){if(/[\r\n]/u.test(result.reportPath))throw Error();appendFileSync(process.env.GITHUB_OUTPUT,`status=${result.report.status}\nreport-path=${result.reportPath}\nrecording=${result.recording.state}\n`);}
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,`Submission machine checks: ${result.report.status}. Human rules review required. Compliance/submission authorization: false.\n`);
 console.log('Submission checks: '+result.report.status+'; human review required; recording '+result.recording.state);
 if(result.report.status==='failed')process.exitCode=1;
}catch{console.error('Submission check refused or backend outcome unknown. Preserve the local receipt; do not retry automatically.');process.exitCode=1;}
