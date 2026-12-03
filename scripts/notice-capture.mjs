import {initializeNoticeCaptureRoot,captureNoticeToFolder,verifyNoticeCapture,captureNoticeAttachmentToFolder,verifyNoticeAttachmentCapture} from '../src/notice-capture.mjs';
try{
 const [cmd,root,key,link,...rest]=process.argv.slice(2);
 if(rest.length||!root)throw Error('invalid arguments');
 if(cmd==='init'&&!key&&!link)console.log(JSON.stringify(initializeNoticeCaptureRoot(root)));
 else if(cmd==='capture'&&key&&!link)console.log(JSON.stringify(await captureNoticeToFolder(root,key)));
 else if(cmd==='verify'&&key&&!link)console.log(JSON.stringify(verifyNoticeCapture(root,key)));
 else if(cmd==='capture-attachment'&&key&&link)console.log(JSON.stringify(await captureNoticeAttachmentToFolder(root,key,link)));
 else if(cmd==='verify-attachment'&&key&&!link)console.log(JSON.stringify(verifyNoticeAttachmentCapture(root,key)));
 else throw Error('invalid command');
}catch{console.error('Notice capture rejected or unavailable. No automatic retry or approval.');process.exitCode=1;}
