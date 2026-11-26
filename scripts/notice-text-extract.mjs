import {extractNoticeExcerpts} from '../src/notice-text-extract.mjs';
try{
 const [root,id,...extra]=process.argv.slice(2);if(!root||!id||extra.length)throw Error('root and capture ID required');
 const chunks=[];let size=0;for await(const b of process.stdin){size+=b.length;if(size>4096)throw Error('query limit');chunks.push(b);}
 console.log(JSON.stringify(extractNoticeExcerpts(root,id,JSON.parse(Buffer.concat(chunks).toString('utf8')))));
}catch{console.error('Notice excerpt extraction rejected or unavailable. No automatic adoption.');process.exitCode=1;}
