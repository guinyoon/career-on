// Isolated Chromium test profile; no connection to a user's browser or saved credentials.
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
export async function chromiumFixture(t,url){
 const exe=process.env.GUINYOON_BROWSER_EXE;if(!exe||!existsSync(exe))throw Error('configured Chromium executable required');
 const root=mkdtempSync(join(tmpdir(),'workspace-browser-')),profile=join(root,'profile');
 const child=spawn(exe,['--headless','--window-size=1440,1100','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--no-proxy-server','--remote-debugging-port=0','--user-data-dir='+profile,url],{stdio:'ignore',windowsHide:true});
 let socket;const pending=new Map();
 t.after(async()=>{socket?.close();for(const p of pending.values())p.reject(Error('browser closed'));if(child.exitCode===null){child.kill();await Promise.race([new Promise(r=>child.once('exit',r)),sleep(2000)]);}rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});});
 const until=async fn=>{for(let i=0;i<150;i++){const value=await fn();if(value)return value;await sleep(100);}throw Error('browser condition timeout');};
 const port=await until(()=>{try{return Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);}catch{return null;}});
 const page=await until(async()=>{try{return(await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json()).find(x=>x.type==='page'&&x.url===url);}catch{return null;}});
 const ws=new URL(page.webSocketDebuggerUrl);if(ws.hostname!=='127.0.0.1'||ws.port!==String(port))throw Error('unexpected browser debug target');
 socket=new WebSocket(ws);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let id=0;
 socket.addEventListener('message',e=>{const result=JSON.parse(e.data),p=pending.get(result.id);if(p){pending.delete(result.id);result.error?p.reject(Error('browser command failed')):p.resolve(result.result);}});
 const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});socket.send(JSON.stringify({id:key,method,params}));});
 const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('browser evaluation failed');return r.result.value;};
 const wait=expression=>until(()=>evaluate(expression));await wait("document.readyState==='complete' && !!document.getElementById('login-open')");
 return{call,evaluate,wait};
}
