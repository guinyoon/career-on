import {initializeNoticeCaptureRoot,captureNoticeToFolder,verifyNoticeCapture} from '../src/notice-capture.mjs';
try{
 const [cmd,root,key,...rest]=process.argv.slice(2);
 if(rest.length||!root)throw Error('invalid arguments');
 if(cmd==='init'&&!key)console.log(JSON.stringify(initializeNoticeCaptureRoot(root)));
 else if(cmd==='capture'&&key)console.log(JSON.stringify(await captureNoticeToFolder(root,key)));
 else if(cmd==='verify'&&key)console.log(JSON.stringify(verifyNoticeCapture(root,key)));
 else throw Error('invalid command');
}catch{console.error('Notice capture rejected or unavailable. No automatic retry or approval.');process.exitCode=1;}
