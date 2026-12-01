import {parentPort,workerData,threadId} from 'node:worker_threads';
import {executeLocalTool} from './tool-catalog.mjs';
const {tool,version,input,digest}=workerData;
const value=executeLocalTool(tool,version,JSON.parse(input));
parentPort.postMessage({body:JSON.stringify({...value,inputDigest:digest}),threadId});
