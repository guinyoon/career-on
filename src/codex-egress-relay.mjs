// Fixed CONNECT relay for synthetic egress test. No credentials, no TLS interception, no HTTP forwarding.
import http from 'node:http';
import net from 'node:net';
import {lookup} from 'node:dns/promises';
export const ALLOWED=Object.freeze(['auth.openai.com:443','chatgpt.com:443']);
const blocked=new net.BlockList();
for(const [ip,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]])blocked.addSubnet(ip,prefix,'ipv4');
export const publicV4=ip=>net.isIPv4(ip)&&!blocked.check(ip,'ipv4');
export const targetHost=authority=>ALLOWED.includes(authority)?authority.slice(0,-4):null;
export function makeRelay(){
 const server=http.createServer({maxHeaderSize:8192,requestTimeout:5000,headersTimeout:5000},(_,res)=>{res.writeHead(405,{'Connection':'close'});res.end();});
 const sockets=new Set();let active=0;
 server.on('connection',s=>{sockets.add(s);s.setTimeout(12000,()=>s.destroy());s.once('close',()=>sockets.delete(s));if(sockets.size>8)s.destroy();});
 server.on('connect',async(req,client,head)=>{
  const host=targetHost(req.url);if(!host||head.length||active>=4){client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
  active++;let upstream;client.once('close',()=>{active--;upstream?.destroy();});
  try{
   const addresses=await lookup(host,{family:4,all:true});
   if(client.destroyed)return;
   if(!addresses.length||!addresses.every(a=>publicV4(a.address)))throw Error('nonpublic resolution');
   upstream=net.connect({host:addresses[0].address,port:443});
   upstream.setTimeout(12000,()=>upstream.destroy());
   upstream.once('error',()=>client.destroy());upstream.once('close',()=>client.destroy());
   upstream.once('connect',()=>{if(client.destroyed){upstream.destroy();return;}client.write('HTTP/1.1 200 Connection Established\r\n\r\n');client.pipe(upstream);upstream.pipe(client);});
  }catch{client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');}
 });
 return {server,stop:()=>{for(const s of sockets)s.destroy();server.close();}};
}
