import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {opendir,open,lstat,realpath} from 'node:fs/promises';
const MAX=65536,AGE=5000;
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const unknown=()=>({cpuTempC:null,cpuPackageC:null,coreMaxC:null,sensorAt:null,gpuTempC:null,gpuPercent:null});
function csv(line){
 if(line.length>MAX)throw Error('long row');
 const out=[];let i=0;
 while(i<=line.length){
  let s='';
  if(line[i]==='"'){
   i++;let closed=false;
   while(i<line.length){if(line[i]==='"'){if(line[i+1]==='"'){s+='"';i+=2;}else{i++;closed=true;break;}}else s+=line[i++];}
   if(!closed||i<line.length&&line[i]!==',')throw Error('invalid quote');
  }else{const end=line.indexOf(',',i);s=line.slice(i,end<0?line.length:end);if(s.includes('"'))throw Error('invalid quote');i=end<0?line.length:end;}
  out.push(s);if(out.length>1024)throw Error('wide row');if(i===line.length)break;i++;
 }
 return out;
}
const temperature=v=>typeof v==='string'&&/^\d{1,3}(?:\.\d+)?$/.test(v)&&Number(v)>0&&Number(v)<=150?Number(v):null;
function timestamp(s){
 const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(s);
 if(!m)return null;
 const [,mo,da,yr,h,mi,se]=m.map(Number),t=Date.UTC(yr,mo-1,da,h-9,mi,se);
 const local=new Date(t+9*3600000);
 return local.getUTCFullYear()===yr&&local.getUTCMonth()===mo-1&&local.getUTCDate()===da&&h<=23&&mi<=59&&se<=59?t:null;
}
export function parseSensorRows(header,names,row,now=Date.now()){
 try{
  const ids=csv(header.replace(/^\uFEFF/,'')),labels=csv(names),values=csv(row),at=timestamp(values[0]);
  if(ids[0]!==''||labels[0]!=='Time'||ids.length!==labels.length||ids.length!==values.length||at===null||at>now+1000||now-at>AGE)return unknown();
  const find=name=>{
   const idx=ids.map((id,i)=>/^\/intelcpu\/0\/temperature\/\d+$/.test(id)&&labels[i]===name?i:-1).filter(i=>i>=0);
   return idx.length===1?temperature(values[idx[0]]):null;
  };
  const cpuPackageC=find('CPU Package'),coreMaxC=find('Core Max');
  if(cpuPackageC===null||coreMaxC===null)return unknown();
  return {...unknown(),cpuTempC:Math.max(cpuPackageC,coreMaxC),cpuPackageC,coreMaxC,sensorAt:at};
 }catch{return unknown();}
}
export async function readLhmSensors({root=join(homedir(),'Desktop','LibreHardwareMonitor'),now=Date.now()}={}){
 try{
  root=resolve(root);const rs=await lstat(root);
  if(!rs.isDirectory()||rs.isSymbolicLink()||!same(await realpath(root),root))return unknown();
  const day=new Date(now+9*3600000).toISOString().slice(0,10);
  const re=new RegExp('^LibreHardwareMonitorLog-'+day+'(?:-(\\d{1,8}))?\\.csv$','i');
  let count=0,latest=null,index=-1;
  const dir=await opendir(root);
  for await(const e of dir){
   if(++count>4096)return unknown();
   const m=re.exec(e.name);if(!m)continue;
   const n=Number(m[1]??0);
   if(n>index){index=n;latest=e;}
  }
  if(!latest?.isFile()||latest.isSymbolicLink())return unknown();
  const p=join(root,latest.name),before=await lstat(p);
  if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||!same(await realpath(p),p)||now-before.mtimeMs>AGE||before.mtimeMs>now+1000||before.size<1)return unknown();
  const f=await open(p,'r');
  try{
   const s=await f.stat();
   if(s.ino!==before.ino||s.dev!==before.dev||s.nlink!==1||s.size<before.size)return unknown();
   const len=Math.min(s.size,MAX),a=Buffer.alloc(len),b=Buffer.alloc(len);
   if((await f.read(a,0,len,0)).bytesRead!==len||(await f.read(b,0,len,s.size-len)).bytesRead!==len)return unknown();
   const after=await lstat(p);
   if(after.ino!==s.ino||after.dev!==s.dev||after.size<s.size||after.isSymbolicLink()||after.nlink!==1)return unknown();
   const h=a.toString('utf8').split(/\r?\n/),tail=b.toString('utf8').split(/\r?\n/);
   if(h.length<3||tail.length<2)return unknown();
   // Discard trailing unfinished row, and first row if tail began partway through file.
   tail.pop();if(s.size>len)tail.shift();
   if(s.size<=len&&tail.length<3||!tail.length)return unknown();
   return parseSensorRows(h[0],h[1],tail.at(-1),now);
  }finally{await f.close();}
 }catch{return unknown();}
}
