import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {CompanyLoop} from './company-loop.mjs';
import {researchJobs} from './company-loop-jobs.mjs';

const assets=new Map([['/','company-loop.html'],['/app.js','company-loop-ui.js'],['/style.css','company-loop.css']]);
export function makeLoopServer(loop,{token=randomBytes(32).toString('hex')}={}){
 const authorized=req=>{
  const supplied=Buffer.from(String(req.headers.authorization??'')),expected=Buffer.from('Bearer '+token);
  return supplied.length===expected.length&&timingSafeEqual(supplied,expected);
 };
 const server=createServer((req,res)=>{
  const json=(status,value)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))};
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  const address=server.address();const host='127.0.0.1:'+address?.port,origin='http://'+host;
  if(req.headers.host!==host||req.socket.remoteAddress!=='127.0.0.1')return json(403,{error:'loopback only'});
  if(req.method==='GET'&&assets.has(req.url)){
   const file=assets.get(req.url);const type=file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html';
   res.writeHead(200,{'content-type':type+'; charset=utf-8'});res.end(readFileSync(new URL(file,import.meta.url)));return;
  }
  if(!authorized(req))return json(403,{error:'local session required'});
  if(req.method==='POST'&&(req.headers.origin!==origin||Number(req.headers['content-length']??0)!==0||req.headers['transfer-encoding']))return json(403,{error:'invalid request origin or body'});
  try{
   if(req.method==='GET'&&req.url==='/api/status')return json(200,loop.status());
   if(req.method==='POST'&&req.url==='/api/start')return json(200,loop.start());
   if(req.method==='POST'&&req.url==='/api/stop')return json(200,loop.stop());
   if(req.method==='GET'&&/^\/api\/result\/[1-9][0-9]{0,9}$/.test(req.url)){
    const seq=Number(req.url.split('/').at(-1));const row=loop.db.prepare('SELECT seq,job_key,kind,state,result FROM cycle_job WHERE seq=?').get(seq);
    if(!row)return json(404,{error:'not found'});
    const result=row.result?JSON.parse(row.result):null;
    if(result&&typeof result==='object')delete result.rawHtmlBase64;
    return json(200,{...row,result});
   }
   return json(404,{error:'not found'});
  }catch(error){return json(409,{error:String(error?.message??error).slice(0,180)})}
 });
 return {server,token};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const openBrowser=process.argv[2]==='--open';
 const port=openBrowser?5191:Number(process.argv[2]??5191);
 if(port!==5191)throw Error('isolated console uses fixed port 5191');
 const dir=new URL('../../.ceo-research-state/',import.meta.url);mkdirSync(dir,{recursive:true});
 // Open the DB only after claiming the local port, preventing two workers sharing this state.
 let loop;const proxy={status:()=>loop.status(),start:()=>loop.start(),stop:()=>loop.stop(),get db(){return loop.db}};
 const {server,token}=makeLoopServer(proxy);
 server.listen(port,'127.0.0.1',()=>{
  try{loop=new CompanyLoop({path:fileURLToPath(new URL('autonomous-loop.sqlite',dir)),buildJobs:researchJobs,limit:10});const url='http://127.0.0.1:'+port+'/#'+token;if(openBrowser){if(process.platform!=='win32')throw Error('automatic open requires Windows');execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Start-Process '"+url+"'"],{windowsHide:true},error=>{if(error)console.error('Browser could not be opened; restart without --open for the local connection URL.');else console.log('Research console opened. State: STOPPED. Port: '+port);});}else console.log('Research console (stopped): '+url);}
  catch(e){console.error(e.message);server.close();process.exitCode=1;}
 });
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{if(loop)await loop.close();server.close()});
}
