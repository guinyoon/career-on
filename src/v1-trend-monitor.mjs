import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,renameSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const ROOT_MARKER='GUINYOON-V1-STAGING',ROOT_VALUE='guinyoon-v1-staging-v1';
const MARKER='GUINYOON-TREND-MONITOR',VALUE='guinyoon-trend-monitor-v1';
const SOURCE='https://trends.google.com/trending/rss?geo=KR';
const check=(ok,message)=>{if(!ok)throw Error(message);};
const sha=value=>createHash('sha256').update(value).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const plain=(path,dir)=>{
 try{const s=lstatSync(path);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(path),path);}catch{return false;}
};
const kstDate=now=>new Date(now+9*3600000);
const kstDay=now=>kstDate(now).toISOString().slice(0,10);
const kstBucket=now=>{
 const hour=kstDate(now).getUTCHours(),start=Math.floor(hour/6)*6;
 return String(start).padStart(2,'0')+'-'+String(start+6).padStart(2,'0');
};
const normalize=value=>String(value??'').normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/\s+/g,' ').trim();
const decodeXml=value=>String(value??'')
 .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')
 .replace(/<[^>]*>/g,' ')
 .replace(/&#x([0-9a-f]+);/gi,(_,hex)=>String.fromCodePoint(parseInt(hex,16)))
 .replace(/&#(\d+);/g,(_,num)=>String.fromCodePoint(parseInt(num,10)))
 .replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
 .replace(/&quot;/g,'"').replace(/&apos;/g,"'")
 .replace(/\s+/g,' ').trim();
const tag=(block,name)=>{
 const match=new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/'+name+'>','i').exec(block);
 return match?decodeXml(match[1]):'';
};
const TAG_RULES=[
 ['ai',/(?:\bai\b|인공지능|생성형|챗gpt|llm|머신러닝|딥러닝)/i],
 ['public-data',/(?:공공데이터|공공기관|정부|행정|정책|공기업)/i],
 ['welfare',/(?:복지|사회보장|기초생활|장애인|돌봄|고령|노인)/i],
 ['education',/(?:교육|학교|학생|대학|수능|학습|교사)/i],
 ['accessibility',/(?:접근성|키오스크|배리어프리|쉬운정보|디지털격차)/i],
 ['security',/(?:보안|해킹|개인정보|유출|랜섬웨어|취약점)/i],
 ['climate',/(?:기후|탄소|환경|에너지|재생에너지)/i],
 ['mobility',/(?:교통|대중교통|모빌리티|자동차|자율주행)/i],
 ['finance',/(?:금융|경제|금리|대출|보험|연금|주식|증여|상속|세금|세제)/i],
 ['developer',/(?:개발자|개발\s?도구|프로그래밍|코딩|github|kubernetes|클라우드|서버|\bide\b)/i],
 ['sports',/(?:축구|야구|농구|배구|프리미어리그|맨유|브렌트퍼드|유나이티드|맨체스터|리버풀|토트넘|첼시|아스널|레알마드리드|바르셀로나|\bvs\b|betis|rayo|west ham|brentford|coventry)/i],
 ['entertainment',/(?:드라마|예능|영화|배우|아이돌|연예|굿파트너|방송)/i]
];
function classify(title){
 const tags=TAG_RULES.filter(([,pattern])=>pattern.test(title)).map(([name])=>name);
 return tags.length?tags:['other'];
}
const DEPARTMENT_HINTS={
 ai:['trend','business','technology'],
 'public-data':['contest','business'],
 welfare:['business','contest'],
 education:['business','marketing'],
 accessibility:['business','contest'],
 security:['security','technology'],
 climate:['business','contest'],
 mobility:['business'],
 finance:['business'],
 developer:['technology'],
 sports:['trend'],
 entertainment:['trend','marketing']
};
function relevance(tags){
 const relevant=tags.filter(x=>!['sports','entertainment','other'].includes(x));
 const score=Math.min(100,relevant.length*20);
 return {relevanceScore:score,companyRelevance:score>=60?'HIGH':score>=40?'MEDIUM':'LOW',departmentHints:[...new Set(tags.flatMap(x=>DEPARTMENT_HINTS[x]??[]))]};
}
function validateRoot(input){
 const root=resolve(input),marker=join(root,ROOT_MARKER);
 check(plain(root,true)&&plain(marker,false)&&readFileSync(marker,'utf8').trim()===ROOT_VALUE,'explicit isolated V1 staging root required');
 return root;
}
function monitorFolder(root){
 const dir=join(root,'trend-monitor'),marker=join(dir,MARKER);
 check(plain(dir,true)&&plain(marker,false)&&readFileSync(marker,'utf8').trim()===VALUE,'trend monitor root required');
 return dir;
}
export function initializeTrendMonitor(input){
 const root=validateRoot(input),dir=join(root,'trend-monitor');
 if(existsSync(dir)){
  check(plain(dir,true),'ordinary trend directory required');
  const marker=join(dir,MARKER);
  check(plain(marker,false)&&readFileSync(marker,'utf8').trim()===VALUE,'trend monitor marker mismatch');
  return {initialized:false,alreadyInitialized:true,modelCalled:false,externalAuthorized:false};
 }
 mkdirSync(dir,{mode:0o700});
 writeFileSync(join(dir,MARKER),VALUE+'\n',{flag:'wx',mode:0o600});
 return {initialized:true,modelCalled:false,externalAuthorized:false};
}
export function parseTrendRss(xml){
 check(typeof xml==='string'&&Buffer.byteLength(xml)<=65536,'bounded RSS required');
 check(!/<!DOCTYPE|<!ENTITY/i.test(xml),'DTD and entities are forbidden');
 check(/<rss(?:\s|>)/i.test(xml)&&/<channel(?:\s|>)/i.test(xml),'RSS 2.0 document required');
 const blocks=[...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(x=>x[1]);
 check(blocks.length<=20,'trend item limit exceeded');
 const seen=new Set(),items=[];
 for(const block of blocks){
  const title=tag(block,'title'),key=normalize(title);
  if(!title||title.length>200||!key||seen.has(key))continue;
  seen.add(key);
  const published=tag(block,'pubDate'),publishedAt=published&&Number.isFinite(Date.parse(published))?new Date(published).toISOString():null;
  const traffic=tag(block,'ht:approx_traffic');
  const tags=classify(title);
  items.push({title,queryKey:sha(key),publishedAt,approxTraffic:/^\d[\d,]*(?:\+)?$/.test(traffic)?traffic:null,tags,...relevance(tags),reviewRequired:true});
 }
 return items.slice(0,10);
}
function previousReports(dir,day,bucket){
 const names=readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()&&/^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}$/.test(e.name)).map(e=>e.name).sort().slice(-28);
 const reports=[];
 for(const name of names){
  if(name===day+'-'+bucket)continue;
  const folder=join(dir,name),path=join(folder,'report.json');
  if(!plain(folder,true)||!plain(path,false)||lstatSync(path).size>65536)continue;
  try{
   const value=JSON.parse(readFileSync(path,'utf8'));
   if(value.modelCalled===false&&value.source===SOURCE&&Array.isArray(value.items))reports.push(value);
  }catch{}
 }
 return reports;
}
function readExisting(runDir,reportPath,day,bucket){
 if(!plain(runDir,true)||!plain(reportPath,false)||lstatSync(reportPath).size>65536)
  return {day,bucket,status:'interrupted_review_required',items:[],modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
 const old=JSON.parse(readFileSync(reportPath,'utf8'));
 check(old.day===day&&old.bucket===bucket&&old.source===SOURCE&&old.modelCalled===false&&old.externalAuthorized===false,'trend replay mismatch');
 return {...old,replayed:true};
}
export async function runTrendMonitor(input,{clock=Date.now,fetcher=fetch,signal}={}){
 const root=validateRoot(input),dir=monitorFolder(root),now=clock();
 check(Number.isSafeInteger(now)&&now>0,'valid clock required');
 const day=kstDay(now),bucket=kstBucket(now),id=day+'-'+bucket;
 const runDir=join(dir,id),reportPath=join(runDir,'report.json'),rawPath=join(runDir,'feed.xml');
 if(existsSync(runDir))return readExisting(runDir,reportPath,day,bucket);
 mkdirSync(runDir,{mode:0o700});
 const startedAt=now;
 let raw=null,items=[],status='collection_unavailable',failure='public_feed_unavailable';
 try{
  const response=await fetcher(SOURCE,{method:'GET',redirect:'error',signal:signal?AbortSignal.any([AbortSignal.timeout(10000),signal]):AbortSignal.timeout(10000),headers:{accept:'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8','user-agent':'GUINYOON-ResearchBot/1.0 (public RSS; no cookies; no tracking)'}});
  check(response&&response.status===200,'public feed HTTP status rejected');
  const type=response.headers?.get?.('content-type')??'';
  check(/(?:application\/rss\+xml|application\/xml|text\/xml)/i.test(type),'unexpected public feed media type');
  const bytes=Buffer.from(await response.arrayBuffer());
  check(bytes.length>0&&bytes.length<=65536,'public feed size rejected');
  raw=bytes;
  items=parseTrendRss(bytes.toString('utf8'));
  status=items.length?'candidates_for_review':'empty_feed';
  failure=null;
 }catch(error){
  status=raw?'invalid_feed_review_required':'collection_unavailable';
  failure=raw?'feed_parse_or_integrity_failed':'public_feed_unavailable';
 }
 const previous=previousReports(dir,day,bucket),history=new Map();
 for(const report of previous){
  for(const item of report.items??[]){
   if(typeof item.queryKey!=='string')continue;
   history.set(item.queryKey,(history.get(item.queryKey)??0)+1);
  }
 }
 const enriched=items.map(item=>({...item,priorSnapshotCount:history.get(item.queryKey)??0,sourceCount:1,marketDemandValidated:false,willingnessToPayVerified:false}));
 if(raw)writeFileSync(rawPath,raw,{flag:'wx',mode:0o600});
 const report={
  day,bucket,source:SOURCE,parserVersion:'rss2-bounded-v1',taggerVersion:'v2',startedAt,completedAt:clock(),status,failure,
  rawDigest:raw?sha(raw):null,rawBytes:raw?.length??0,
  items:enriched,
  summary:{items:enriched.length,repeatedItems:enriched.filter(x=>x.priorSnapshotCount>0).length,sourceCount:1},
  sourceIndependenceConfirmed:false,marketDemandValidated:false,willingnessToPayVerified:false,
  officialFactsVerifiedBySystem:false,modelCalled:false,externalAuthorized:false,
  submissionAuthorized:false,additionalSpendAuthorizedKrw:0,productionAuthorized:false
 };
 const temp=join(runDir,'report.tmp');
 writeFileSync(temp,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 renameSync(temp,reportPath);
 return report;
}
