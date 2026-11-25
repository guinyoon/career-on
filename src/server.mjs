import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Store,DomainError } from './store.mjs';
const page=readFileSync(new URL('../web/index.html',import.meta.url));
const script=readFileSync(new URL('../web/calendar.js',import.meta.url));
const css=readFileSync(new URL('../web/style.css',import.meta.url));
const limit=16384;
async function json(req) {
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')) throw new DomainError(415,'JSON required');
  let size=0,parts=[];
  for await(const b of req){size+=b.length;if(size>limit) throw new DomainError(413,'request too large');parts.push(b);}
  try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw new DomainError(400,'invalid JSON');}
}
export function makeServer(store){
  return createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('Referrer-Policy','no-referrer');
    const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
    try{
      // Only loopback clients and matching Origin may use this pilot.
      if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host??'')) throw new DomainError(403,'local host required');
      if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host) throw new DomainError(403,'origin forbidden');
      const u=new URL(req.url,'http://'+req.headers.host);
      const staticAssets={'/':[page,'text/html; charset=utf-8'],'/calendar.js':[script,'text/javascript; charset=utf-8'],'/style.css':[css,'text/css; charset=utf-8']};
      if(req.method==='GET'&&Object.hasOwn(staticAssets,u.pathname)){
        const [body,type]=staticAssets[u.pathname];res.writeHead(200,{'Content-Type':type});res.end(body);return;
      }
      const token=/^Bearer ([A-Za-z0-9_-]+)$/.exec(req.headers.authorization??'')?.[1];
      const p=store.authenticate(token);
      if(req.method==='GET'&&u.pathname==='/api/calendar') return reply(200,{events:store.list(p,u.searchParams.get('month'))});
      if(req.method==='POST'&&u.pathname==='/api/calendar') return reply(201,store.create(p,await json(req)));
      const match=/^\/api\/calendar\/([0-9a-f-]{36})(\/history)?$/.exec(u.pathname);
      if(match&&req.method==='GET'&&match[2]) return reply(200,{history:store.history(p,match[1])});
      if(match&&req.method==='PUT'&&!match[2]){
        const body=await json(req);if(!body||typeof body!=='object'||Array.isArray(body)) throw new DomainError(400,'object required');
        return reply(200,store.update(p,match[1],body.expectedVersion,body.event));
      }
      reply(404,{error:'not found'});
    }catch(e){if(!res.headersSent) reply(e instanceof DomainError?e.status:500,{error:e instanceof DomainError?e.message:'internal error'});}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const store=new Store(resolve('.enterprise-data'));const server=makeServer(store);
  server.listen(5186,'127.0.0.1',()=>console.log('Enterprise calendar: http://127.0.0.1:5186'));
  const stop=()=>server.close(()=>{store.close();process.exit(0);});
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
}
