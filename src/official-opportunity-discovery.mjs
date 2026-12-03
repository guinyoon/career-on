import {createHash} from 'node:crypto';
import {lookup as dnsLookup} from 'node:dns/promises';
import {request as httpsRequest} from 'node:https';
import {isIP} from 'node:net';
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const ROOT_MARKER='GUINYOON-V1-STAGING';
const ROOT_VALUE='guinyoon-v1-staging-v1';
const STORE_MARKER='GUINYOON-OFFICIAL-DISCOVERY';
const STORE_VALUE='guinyoon-official-discovery-v1';
const MAX_HTML_BYTES=1024*1024;
export const OFFICIAL_PDF_MAX_BYTES=8*1024*1024;
const MAX_LINKS=80;
const TIMEOUT_MS=10000;
const sha=value=>createHash('sha256').update(value).digest('hex');
const check=(ok,message)=>{if(!ok)throw Error(message);};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const plain=(path,dir)=>{
 try{const s=lstatSync(path);return !s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1)&&same(realpathSync(path),path);}catch{return false;}
};

export const OFFICIAL_OPPORTUNITY_SOURCES=Object.freeze([
 Object.freeze({id:'mpb-budget-ideas-2026',organizer:'기획재정부',host:'www.mpb.go.kr',defaultUrl:'https://www.mpb.go.kr/web/main/bbs/b_0001/3125',kind:'historical_notice_seed',categories:['finance','public-policy'],registryStatus:'historical_seed_requires_revalidation',notes:'이전 조사에서 공식 공고로 참조된 URL. 현재 접수 여부·개정·첨부는 재확인 필요.'}),
 Object.freeze({id:'smartcity-ai-2026',organizer:'공식 사이트 운영 주체 확인 필요',host:'smartcity-ai.kr',defaultUrl:'https://smartcity-ai.kr/notice',relatedUrls:['https://smartcity-ai.kr/guideline'],kind:'historical_notice_seed',categories:['ai','smart-city','public-data'],registryStatus:'historical_seed_requires_revalidation',notes:'이전 조사에서 공고·가이드라인 주소로 보존. 세부 주최·현재 상태 재확인 필요.'}),
 Object.freeze({id:'seoul-tourism-prompt-2026',organizer:'서울관광재단',host:'prompt2026.sto.or.kr',defaultUrl:'https://prompt2026.sto.or.kr/',kind:'historical_event_site',categories:['ai','tourism','prompt'],registryStatus:'historical_seed_requires_revalidation',notes:'이전 공유 행사 사이트. 참가 연령·일정·AI 규정은 원문 재확인 필요.'}),
 Object.freeze({id:'fipa-3s-2026',organizer:'한국어촌어항공단',host:'fipa.or.kr',defaultUrl:'https://fipa.or.kr/fipa/index.do',kind:'organizer_homepage_lead',categories:['public-policy','regional','idea'],registryStatus:'organizer_notice_resolution_required',notes:'주최기관 홈페이지 단서. 정확한 공고와 원본 HWP 첨부 확보 전에는 공고 근거로 사용할 수 없음.'}),
 Object.freeze({"id":"naver-d2","organizer":"NAVER D2","host":"d2.naver.com","defaultUrl":"https://d2.naver.com/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"kakao-tech","organizer":"Kakao Tech","host":"tech.kakao.com","defaultUrl":"https://tech.kakao.com/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"samsung-news","organizer":"Samsung Newsroom","host":"news.samsung.com","defaultUrl":"https://news.samsung.com/kr/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"skhynix-news","organizer":"SK hynix Newsroom","host":"news.skhynix.co.kr","defaultUrl":"https://news.skhynix.co.kr/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"kisa-home","organizer":"KISA","host":"www.kisa.or.kr","defaultUrl":"https://www.kisa.or.kr/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"nia-home","organizer":"NIA","host":"www.nia.or.kr","defaultUrl":"https://www.nia.or.kr/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"nipa-home","organizer":"NIPA","host":"www.nipa.kr","defaultUrl":"https://www.nipa.kr/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"kdn-home","organizer":"KEPCO KDN","host":"www.kdn.com","defaultUrl":"https://www.kdn.com/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"kps-home","organizer":"KEPCO KPS","host":"www.kps.co.kr","defaultUrl":"https://www.kps.co.kr/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."}),
 Object.freeze({"id":"etri-home","organizer":"ETRI","host":"www.etri.re.kr","defaultUrl":"https://www.etri.re.kr/","kind":"organizer_homepage_lead","categories":["ai","public-data"],"registryStatus":"organizer_notice_resolution_required","notes":"Seed only; reachability and event eligibility require verification."})
]);

export const OFFICIAL_DISCOVERY_TERMS=Object.freeze([
 '공모전','아이디어 공모','경진대회','해커톤','챌린지','프롬프톤',
 'AI ICT 공모','공공데이터 활용','고등학생 참가','마이스터고 특성화고',
 '청소년 참가','대학생 참가','창업 아이디어','오픈이노베이션',
 '기술실증','프로토타입 모집','연구발표','정책제안','플랫폼 제안',
 '지역문제 해결','서비스 제안','참가자 모집','접수 안내','모집 공고',
 '지원사업 공고','제안서 제출','본선 발표 일정','참가 자격'
]);

const byId=new Map(OFFICIAL_OPPORTUNITY_SOURCES.map(x=>[x.id,x]));
const allowedCategories=new Set([...new Set(OFFICIAL_OPPORTUNITY_SOURCES.flatMap(x=>x.categories))]);
function source(id){const row=byId.get(id);check(!!row,'unknown official source registry id');return row;}
function validClock(value){return Number.isSafeInteger(value)&&value>0;}
function cleanText(value,max=500){
 return String(value??'').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/\s+/g,' ').trim().slice(0,max);
}
function attributes(tag){
 const out={};
 for(const match of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
  out[match[1].toLowerCase()]=match[2]??match[3]??match[4]??'';
 return out;
}
function extractBodyText(html){
 const body=html.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1]??html;
 const visible=body
  .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<!--[\s\S]*?-->/g,' ')
  .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/td|\/th)\b[^>]*>/gi,'\n')
  .replace(/<[^>]*>/g,' ');
 return cleanText(visible,12000);
}
function extractCandidateFacts(bodyText,sourceUrl){
 const section=(label,pattern)=>{
  const match=bodyText.match(pattern);
  if(!match)return {status:'not_found',value:null,evidence:null,sourceUrl,verified:false};
  const value=cleanText(match[1],500);
  return {status:'candidate_unverified',value,evidence:cleanText(match[0],650),sourceUrl,verified:false};
 };
 const context=term=>{
  const index=bodyText.indexOf(term);
  return index<0?{status:'not_found',value:null,evidence:null,sourceUrl,verified:false}
   :{status:'candidate_unverified',value:bodyText.slice(Math.max(0,index-100),Math.min(bodyText.length,index+260)),evidence:bodyText.slice(Math.max(0,index-100),Math.min(bodyText.length,index+260)),sourceUrl,verified:false};
 };
 return {
  deadline:section('deadline',/(?:접수\s*기간|모집\s*기간|접수\s*마감|제출\s*마감)\s*([\s\S]{1,140}?)(?=\s+(?:접수방법|참가\s*자격|공모\s*분야|문의|$))/),
  eligibility:section('eligibility',/(?:참가\s*자격|참가\s*대상)\s*([\s\S]{1,380}?)(?=\s+(?:공모\s*분야|접수방법|시상|상금|문의))/),
  prize:section('prize',/(?:시상(?:내역)?|상금|참가\s*특전)\s*([\s\S]{1,280}?)(?=\s+(?:문의|접수|참가|$))/),
  aiPolicy:context('생성형 AI').status==='not_found'?context('AI 사용'):context('생성형 AI'),
  copyright:context('저작권')
 };
}
function sameHostUrl(raw,base,host){
 try{
  const url=new URL(raw,base);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hostname.toLowerCase()!==host||url.hash)return null;
  if(url.href.length>2048||url.pathname.length>1600||url.search.length>512)return null;
  return url.href;
 }catch{return null;}
}

export function resolveOfficialSourceUrl(sourceId,inputUrl=null){
 const entry=source(sourceId),raw=inputUrl??entry.defaultUrl;
 check(typeof raw==='string'&&raw.length<=2048,'bounded HTTPS source URL required');
 const url=sameHostUrl(raw,entry.defaultUrl,entry.host);
 check(!!url,'URL must use the exact registered official HTTPS host without credentials, port or fragment');
 return url;
}

export function buildOfficialDiscoveryPlan({categories=null,audience='high_school',maxQueries=32}={}){
 check(['high_school','university','general'].includes(audience),'explicit supported audience required');
 check(Number.isSafeInteger(maxQueries)&&maxQueries>=1&&maxQueries<=64,'bounded query budget required');
 const selected=categories===null?null:categories;
 if(selected!==null)check(Array.isArray(selected)&&selected.length>0&&selected.length<=allowedCategories.size&&selected.every(x=>allowedCategories.has(x)),'known official discovery categories required');
 const rows=OFFICIAL_OPPORTUNITY_SOURCES.filter(s=>!selected||s.categories.some(c=>selected.includes(c)));
 const audienceTerms=audience==='high_school'?['고등학생 참가','마이스터고 특성화고','청소년 참가']:audience==='university'?['대학생 참가','대학(원)생 참가']:['참가자 모집','지원사업 공고'];
 const queries=[],terms=[...audienceTerms,'공모전','아이디어 공모','경진대회','해커톤','AI ICT 공모','참가 자격','접수 안내'];
 // Round-robin across organizers so a bounded plan does not starve later official domains.
 for(const term of terms){
  for(const s of rows){
   if(queries.length>=maxQueries)break;
   queries.push({sourceId:s.id,host:s.host,query:'site:'+s.host+' '+term,term,audience});
  }
  if(queries.length>=maxQueries)break;
 }
 return {
  generatedAt:null,audience,selectedCategories:selected?[...selected]:null,
  sources:rows.map(s=>({id:s.id,organizer:s.organizer,host:s.host,defaultUrl:s.defaultUrl,relatedUrls:s.relatedUrls??[],kind:s.kind,registryStatus:s.registryStatus,categories:[...s.categories],notes:s.notes})),
  queries,queryCount:queries.length,queryBudget:maxQueries,
  execution:'NOT_EXECUTED_SEARCH_PLAN_ONLY',aggregatorSourcesIncluded:false,
  coverageExhaustive:false,officialSourceVerified:false,eligibilityVerified:false,
  deadlineVerified:false,submissionAuthorized:false,modelCalled:false,
  externalAuthorized:false,additionalSpendAuthorizedKrw:0,
  limitations:['검색 쿼리 계획만 생성했으며 검색을 실행하지 않았습니다.','등록된 도메인만 포함합니다. 등록되지 않은 주최기관 사이트는 별도 검토 후 등록해야 합니다.','검색 결과·홈페이지·집계 사이트는 공식 공고의 최신성, 참가 자격, 마감 또는 제출 가능성을 증명하지 않습니다.','모든 역사적 시드의 현재 상태와 원본 첨부는 다시 확인해야 합니다.']
 };
}

function ipv4Public(address){
 const p=address.split('.').map(Number);if(p.length!==4||p.some(x=>!Number.isInteger(x)||x<0||x>255))return false;
 const [a,b,c]=p;
 if(a===0||a===10||a===127||a>=224)return false;
 if(a===100&&b>=64&&b<=127)return false;
 if(a===169&&b===254)return false;
 if(a===172&&b>=16&&b<=31)return false;
 if(a===192&&(b===0||b===168))return false;
 if(a===192&&b===88&&c===99)return false;
 if(a===198&&(b===18||b===19||b===51&&c===100))return false;
 if(a===203&&b===0&&c===113)return false;
 return true;
}
export function isPublicResearchAddress(address){
 const family=isIP(address);if(family===4)return ipv4Public(address);if(family!==6)return false;
 const normalized=address.toLowerCase();
 if(normalized.startsWith('::ffff:'))return ipv4Public(normalized.slice(7).includes('.')?normalized.slice(7):'0.0.0.0');
 const first=parseInt(normalized.split(':')[0]||'0',16);
 if(first<0x2000||first>0x3fff)return false;
 if(normalized.startsWith('2001:db8:')||normalized.startsWith('2001:0:')||normalized.startsWith('2001:10:')||normalized.startsWith('2002:'))return false;
 return true;
}
async function pinnedAddress(host,lookup,ipv4Only){
 const records=await lookup(host,{all:true,verbatim:true,...(ipv4Only?{family:4}:{})});
 check(Array.isArray(records)&&records.length>0&&records.length<=16,'official host DNS resolution failed');
 check(records.every(r=>r.family===isIP(r.address)&&(!ipv4Only||r.family===4)&&isPublicResearchAddress(r.address)),'official host resolved to a non-public address');
 return records[0];
}
function requestOfficialHtml(url,options){
 return requestOfficialResource(url,{...options,accept:'text/html,application/xhtml+xml;q=0.9',
  contentType:/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i});
}
export function requestOfficialPdf(url,{lookup,request,signal}={}){
 return requestOfficialResource(url,{lookup,request,signal,ipv4Only:true,maxBytes:OFFICIAL_PDF_MAX_BYTES,
  accept:'application/pdf',contentType:/^application\/pdf(?:\s*;|$)/i});
}
async function requestOfficialResource(url,{maxBytes=MAX_HTML_BYTES,timeoutMs=TIMEOUT_MS,signal,accept,contentType,
 lookup=dnsLookup,request=httpsRequest,ipv4Only=false}){
 signal=signal?AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]):AbortSignal.timeout(timeoutMs);
 signal.throwIfAborted();
 const address=await new Promise((resolve,reject)=>{
  const abort=()=>reject(signal.reason);
  signal.addEventListener('abort',abort,{once:true});
  pinnedAddress(url.hostname,lookup,ipv4Only).then(resolve,reject)
   .finally(()=>signal.removeEventListener('abort',abort));
 });
 return await new Promise((resolvePromise,reject)=>{
  let settled=false,size=0,req;const chunks=[];
  const finish=(error,value)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',abort);if(error)reject(error);else resolvePromise(value);};
  const abort=()=>req?.destroy(Error('official source request cancelled'));
  if(signal?.aborted){finish(Error('official source request cancelled'));return;}
  signal?.addEventListener('abort',abort,{once:true});
  const lookupPinned=(hostname,options,callback)=>{
   if(hostname.toLowerCase()!==url.hostname.toLowerCase())return callback(Error('unexpected DNS lookup host'));
   if(options?.all)return callback(null,[{address:address.address,family:address.family}]);
   callback(null,address.address,address.family);
  };
  req=request({
   protocol:'https:',hostname:url.hostname,port:443,servername:url.hostname,
   path:url.pathname+url.search,method:'GET',agent:false,rejectUnauthorized:true,lookup:lookupPinned,
   headers:{Accept:accept,'Accept-Encoding':'identity','User-Agent':'GUINYOON-OfficialResearch/1.0 (public read only)'}
  },res=>{
   const status=Number(res.statusCode)||0,headers=res.headers??{};
   if(status!==200){res.destroy();finish(Error(status>=300&&status<400?'official source redirect rejected':'official source returned non-200 status'));return;}
   const type=String(headers['content-type']??'');
   if(!contentType.test(type)){res.destroy();finish(Error('official source media type rejected'));return;}
   const encoding=String(headers['content-encoding']??'identity').toLowerCase();
   if(encoding!=='identity'){res.destroy();finish(Error('compressed official source response rejected'));return;}
   const length=headers['content-length'];
   if(length!==undefined&&(!/^[0-9]+$/.test(String(length))||Number(length)>maxBytes)){res.destroy();finish(Error('official source response too large'));return;}
   res.on('data',chunk=>{
    if(settled)return;size+=chunk.length;
    if(size>maxBytes){res.destroy();finish(Error('official source response too large'));return;}
    chunks.push(Buffer.from(chunk));
   });
   res.on('error',error=>finish(error));
   res.on('end',()=>{
    if(length!==undefined&&Number(length)!==size){finish(Error('incomplete official source response'));return;}
    finish(null,{status,headers,body:Buffer.concat(chunks),finalUrl:url.href});
   });
  });
  req.setTimeout(timeoutMs,()=>req.destroy(Error('official source request timeout')));
  req.on('error',error=>finish(error));
  if(signal?.aborted)abort();
  req.end();
 });
}

function parseHtml(entry,url,body,observedAt){
 const html=body.toString('utf8');
 check(!html.includes('\u0000'),'binary content is not an HTML notice');
 const titleTag=html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
 const bodyText=extractBodyText(html);
 const keywordSignals=['공모전','참가 자격','참가 대상','고등학생','마감','접수','제출 방법','생성형 AI','AI 사용','저작권','상금','예선','본선'].map(term=>({term,present:bodyText.includes(term)}));
 const candidateFacts=extractCandidateFacts(bodyText,url);
 let description='';
 for(const match of html.matchAll(/<meta\b[^>]*>/gi)){
  const a=attributes(match[0]);if(['description','og:description'].includes((a.name??a.property??'').toLowerCase())&&a.content){description=cleanText(a.content,500);break;}
 }
 let canonicalUrl=null;
 for(const match of html.matchAll(/<link\b[^>]*>/gi)){
  const a=attributes(match[0]);
  if((a.rel??'').toLowerCase().split(/\s+/).includes('canonical')&&a.href){canonicalUrl=sameHostUrl(a.href,url,entry.host);break;}
 }
 const links=[],seen=new Set();
 for(const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)){
  if(links.length>=MAX_LINKS)break;
  const a=attributes('<a '+match[1]+'>');if(!a.href)continue;
  const href=sameHostUrl(a.href,url,entry.host);if(!href||href===url||seen.has(href))continue;
  seen.add(href);
  const path=new URL(href).pathname.toLowerCase();
  const label=cleanText(a.title??a['aria-label']??match[2],160);
  const attachment=/\.(pdf|hwp|hwpx|doc|docx|xls|xlsx|ppt|pptx|zip)$/i.test(path)||/\.(pdf|hwp|hwpx|docx?|xlsx?|pptx?|zip)\b/i.test(label);
  links.push({url:href,label,kind:attachment?'attachment_candidate':'same_host_link_candidate',downloaded:false,contentVerified:false});
 }
 const digest=sha(body);
 return {
  schemaVersion:1,sourceId:entry.id,organizer:entry.organizer,registeredHost:entry.host,
  registryStatus:entry.registryStatus,sourceKind:entry.kind,requestedUrl:url,
  canonicalUrl,title:cleanText(titleTag?.[1]??'',240),description,bodyText,keywordSignals,candidateFacts,observedAt,
  contentType:'text/html',byteLength:body.length,contentDigest:digest,
  relatedLinks:links,attachmentCandidates:links.filter(x=>x.kind==='attachment_candidate'),
  fieldLedger:Object.fromEntries(['eligibility','ageOrGrade','teamRules','regionRules','deadline','schedule','submissionFormat','aiUsePolicy','copyrightAndIp','privacy','fees','finalsAttendance','guardianConsent'].map(field=>[field,{value:null,status:'unknown',sourceUrl:null,locator:null}])),
  claims:{noticeCurrentVerified:false,organizerIdentityIndependentlyVerified:false,eligibilityVerified:false,deadlineVerified:false,aiPolicyVerified:false,rightsVerified:false,privacyReviewed:false,applicationReady:false,submissionAuthorized:false,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0},
  captureStatus:'captured_unreviewed',
  reviewRequired:true,
  limitations:['HTML 메타데이터와 같은 호스트 링크만 추출했습니다. 본문 요건·마감·참가 자격을 자동 검증하지 않았습니다.','첨부 후보는 링크만 기록했으며 다운로드·파싱·권리 검토를 수행하지 않았습니다.','등록부의 과거 시드 상태는 최신 공고나 주최기관 신원에 대한 독립 검증이 아닙니다.']
 };
}

export async function captureOfficialPage(sourceId,inputUrl=null,{transport=requestOfficialHtml,clock=Date.now,signal}={}){
 const entry=source(sourceId),url=resolveOfficialSourceUrl(sourceId,inputUrl),observedAt=clock();
 check(validClock(observedAt),'valid observation time required');
 check(typeof transport==='function','bounded official transport required');
 if(signal?.aborted)throw Error('official source request cancelled');
 const response=await transport(new URL(url),{maxBytes:MAX_HTML_BYTES,timeoutMs:TIMEOUT_MS,signal});
 check(response&&response.status===200&&response.finalUrl===url,'official source response identity mismatch');
 check(Buffer.isBuffer(response.body)&&response.body.length>0&&response.body.length<=MAX_HTML_BYTES,'bounded HTML body required');
 const headers=response.headers??{},contentType=String(headers['content-type']??headers.get?.('content-type')??'');
 check(/^text\/html(?:;|$)|^application\/xhtml\+xml(?:;|$)/i.test(contentType),'official source response is not HTML');
 const capture=parseHtml(entry,url,response.body,observedAt);
 return {capture,rawHtml:response.body};
}

function validateRoot(input){
 const root=resolve(input),marker=join(root,ROOT_MARKER);
 check(plain(root,true)&&plain(marker,false)&&readFileSync(marker,'utf8').trim()===ROOT_VALUE,'explicit isolated V1 staging root required');
 return root;
}
function storeDirectory(root){
 const dir=join(root,'official-source-discovery'),marker=join(dir,STORE_MARKER);
 if(!existsSync(dir)){mkdirSync(dir,{mode:0o700});writeFileSync(marker,STORE_VALUE+'\n',{flag:'wx',mode:0o600});}
 check(plain(dir,true)&&plain(marker,false)&&readFileSync(marker,'utf8').trim()===STORE_VALUE,'official discovery store marker required');
 return dir;
}
function writeExclusive(path,bytes){
 try{writeFileSync(path,bytes,{flag:'wx',mode:0o600});return true;}
 catch(error){if(error?.code==='EEXIST')return false;throw error;}
}
export function initializeOfficialDiscovery(input){
 const root=validateRoot(input),dir=storeDirectory(root);
 return {initialized:true,directory:dir,sourceCount:OFFICIAL_OPPORTUNITY_SOURCES.length,networkUsed:false,modelCalled:false,externalAuthorized:false};
}
// Document identity = the validated requested URL. Page-declared canonical URLs are not used:
// they are page-controlled and many boards declare one canonical for every notice.
// Legacy metadata without documentUrl derives it from requestedUrl; invalid or missing yields null (never compared).
function documentIdentity(sourceId,item){
 try{return typeof item?.requestedUrl==='string'?resolveOfficialSourceUrl(sourceId,item.requestedUrl):null;}catch{return null;}
}
const snapshotMetadataName=/^[a-f0-9]{64}(?:-[a-f0-9]{64})?\.json$/;
function snapshotStem(documentUrl,contentDigest){
 return contentDigest+'-'+sha(documentUrl);
}
function readSnapshotMetadata(sourceDir,sourceId,name){
 const path=join(sourceDir,name);
 try{
  if(!plain(path,false)||lstatSync(path).size>65536)return null;
  const item=JSON.parse(readFileSync(path,'utf8'));
  if(item.sourceId!==sourceId||item.schemaVersion!==1||!/^[a-f0-9]{64}$/.test(item.contentDigest)||!Number.isSafeInteger(item.observedAt))return null;
  const documentUrl=documentIdentity(sourceId,item);
  const legacy=name===item.contentDigest+'.json';
  const stem=legacy?item.contentDigest:(documentUrl&&snapshotStem(documentUrl,item.contentDigest));
  if(!stem||name!==stem+'.json'||item.rawFile!==stem+'.html')return null;
  return {...item,documentUrl};
 }catch{return null;}
}
function newerSnapshot(item,other){
 return !other||item.observedAt>other.observedAt||
  (item.observedAt===other.observedAt&&(item.storedAt??0)>(other.storedAt??0));
}
export function persistOfficialCapture(input,capture,rawHtml){
 const root=validateRoot(input),entry=source(capture?.sourceId),dir=storeDirectory(root);
 check(Buffer.isBuffer(rawHtml)&&rawHtml.length===capture.byteLength&&sha(rawHtml)===capture.contentDigest,'capture bytes and digest must match');
 const documentUrl=documentIdentity(entry.id,capture);
 check(!!documentUrl,'capture requested URL must be a registered official document URL');
 const sourceDir=join(dir,entry.id);
 if(!existsSync(sourceDir))mkdirSync(sourceDir,{mode:0o700});
 check(plain(sourceDir,true),'plain source snapshot directory required');
 const files=readdirSync(sourceDir).filter(name=>snapshotMetadataName.test(name));
 let previous=null,sameContent=null;
 for(const name of files){
  const item=readSnapshotMetadata(sourceDir,entry.id,name);
  if(item?.documentUrl!==documentUrl)continue;
  if(newerSnapshot(item,previous))previous=item;
  if(item.contentDigest===capture.contentDigest&&newerSnapshot(item,sameContent?.item))sameContent={item,name};
 }
 // A retry of an already stored observation must not replace its recorded transition.
 const retry=sameContent&&capture.observedAt<=sameContent.item.observedAt;
 const changed=!retry&&!!previous&&previous.contentDigest!==capture.contentDigest;
 const changeDetection=!previous?'first_capture':changed?'content_changed':'unchanged';
 const stem=snapshotStem(documentUrl,capture.contentDigest);
 const rawFile=retry?sameContent.item.rawFile:stem+'.html';
 const rawPath=join(sourceDir,rawFile),metaPath=join(sourceDir,retry?sameContent.name:stem+'.json');
 if(!existsSync(rawPath))writeExclusive(rawPath,rawHtml);
 check(plain(rawPath,false),'stored official capture bytes must be a plain file');
 check(sha(readFileSync(rawPath))===capture.contentDigest,'stored official source digest mismatch');
 if(!retry){
  if(existsSync(metaPath))check(plain(metaPath,false),'official capture metadata must be a plain file before refresh');
  const metadata={...capture,documentUrl,previousDigest:previous?.contentDigest??null,changeDetection,affectedFieldsInvalidated:changed,rawFile,storedAt:Date.now()};
  writeFileSync(metaPath,Buffer.from(JSON.stringify(metadata,null,2)+'\n','utf8'),{flag:'w',mode:0o600});
 }
 check(plain(metaPath,false),'stored official capture metadata must be a plain file');
 return {sourceId:entry.id,documentUrl,contentDigest:capture.contentDigest,changeDetection,affectedFieldsInvalidated:changed,metadataPath:metaPath,rawPath,reviewRequired:true,officialFactsVerified:false,submissionAuthorized:false,modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
}
export function readOfficialDiscoveryState(input){
 const root=validateRoot(input),dir=storeDirectory(root),captures=[];
 for(const entry of OFFICIAL_OPPORTUNITY_SOURCES){
  const sourceDir=join(dir,entry.id);
  if(!existsSync(sourceDir))continue;
  check(plain(sourceDir,true),'plain official source snapshot directory required');
  const names=readdirSync(sourceDir).filter(name=>snapshotMetadataName.test(name)).slice(0,50);
  const snapshots=new Map();
  for(const name of names){
   const item=readSnapshotMetadata(sourceDir,entry.id,name);
   if(!item)continue;
   try{
    const rawPath=join(sourceDir,item.rawFile);
    if(!plain(rawPath,false)||lstatSync(rawPath).size!==item.byteLength||sha(readFileSync(rawPath))!==item.contentDigest)continue;
    const key=item.contentDigest+'/'+(item.documentUrl??'');
    if(newerSnapshot(item,snapshots.get(key))){
     item.bodyText=String(item.bodyText??'').slice(0,4000);
     snapshots.set(key,item);
    }
   }catch{}
  }
  for(const item of snapshots.values()){
   captures.push({sourceId:item.sourceId,organizer:item.organizer,title:item.title,description:item.description,bodyText:item.bodyText,keywordSignals:item.keywordSignals??[],candidateFacts:item.candidateFacts??{},observedAt:item.observedAt,contentDigest:item.contentDigest,changeDetection:item.changeDetection,captureStatus:item.captureStatus,reviewRequired:true,requestedUrl:item.requestedUrl,canonicalUrl:item.canonicalUrl,documentUrl:item.documentUrl,relatedLinks:item.relatedLinks??[],attachmentCandidates:item.attachmentCandidates??[],fieldLedger:item.fieldLedger,claims:item.claims});
  }
 }
 captures.sort((a,b)=>b.observedAt-a.observedAt);
 return {
  sources:OFFICIAL_OPPORTUNITY_SOURCES.map(s=>({id:s.id,organizer:s.organizer,host:s.host,defaultUrl:s.defaultUrl,kind:s.kind,registryStatus:s.registryStatus,categories:[...s.categories],notes:s.notes})),
  plan:buildOfficialDiscoveryPlan({audience:'high_school',maxQueries:32}),
  captures:captureSummary(captures),
  capturedCount:captures.length,
  allCurrentNoticesVerified:false,allEligibilityVerified:false,allDeadlinesVerified:false,
  modelCalled:false,externalAuthorized:false,submissionAuthorized:false,additionalSpendAuthorizedKrw:0
 };
}
function captureSummary(captures){
 return captures.slice(0,80).map(item=>({...item,fieldLedger:undefined,claims:{noticeCurrentVerified:false,eligibilityVerified:false,deadlineVerified:false,submissionAuthorized:false,modelCalled:false,externalAuthorized:false}}));
}
export async function captureOfficialSourcesToStaging(root,sourceIds=OFFICIAL_OPPORTUNITY_SOURCES.map(x=>x.id),options={}){
 check(Array.isArray(sourceIds)&&sourceIds.length>=1&&sourceIds.length<=OFFICIAL_OPPORTUNITY_SOURCES.length,'bounded official source selection required');
 check(new Set(sourceIds).size===sourceIds.length,'duplicate official source ids rejected');
 sourceIds.forEach(source);
 const stagingRoot=validateRoot(root);storeDirectory(stagingRoot);
 const results=await Promise.allSettled(sourceIds.map(sourceId=>captureOfficialPageToStaging(stagingRoot,sourceId,null,options)));
 return {
  requested:sourceIds.length,
  succeeded:results.filter(x=>x.status==='fulfilled').length,
  failed:results.filter(x=>x.status==='rejected').length,
  results:results.map((result,index)=>result.status==='fulfilled'
   ?{sourceId:sourceIds[index],status:'captured_unreviewed',title:result.value.capture.title,observedAt:result.value.capture.observedAt,contentDigest:result.value.capture.contentDigest,changeDetection:result.value.changeDetection,attachmentCount:result.value.capture.attachmentCandidates.length,reviewRequired:true}
   :{sourceId:sourceIds[index],status:'capture_failed',error:String(result.reason?.message??'official source capture failed').slice(0,240)}),
  allCurrentNoticesVerified:false,eligibilityVerified:false,deadlineVerified:false,
  modelCalled:false,externalAuthorized:false,submissionAuthorized:false,additionalSpendAuthorizedKrw:0
 };
}
export async function captureOfficialPageToStaging(root,sourceId,inputUrl=null,options={}){
 const {capture,rawHtml}=await captureOfficialPage(sourceId,inputUrl,options);
 return {capture,...persistOfficialCapture(root,capture,rawHtml)};
}
