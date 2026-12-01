import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const ROOT_MARKER='GUINYOON-V1-STAGING',ROOT_VALUE='guinyoon-v1-staging-v1';
const TREND_MARKER='GUINYOON-TREND-MONITOR',TREND_VALUE='guinyoon-trend-monitor-v1';
const MARKER='GUINYOON-OPPORTUNITY-RADAR',VALUE='guinyoon-opportunity-radar-v1';
const SOURCE='https://trends.google.com/trending/rss?geo=KR';
const REQUIRED=[
 'independent_source_corroboration',
 'consented_anonymized_problem_interviews_after_separate_approval',
 'problem_frequency_and_impact_evidence',
 'current_workaround_and_alternative_solutions',
 'public_value_or_willingness_to_pay_evidence',
 'privacy_security_accessibility_and_rights_review'
];
const HYPOTHESES={
 ai:'AI 검색 관심이 실제 반복 업무의 시간·비용 문제를 반영하는지 검증할 필요가 있는가?',
 'public-data':'공공데이터의 발견·이해·활용 과정에 반복되는 접근 장벽이 있는가?',
 welfare:'복지·행정 정보 탐색 또는 신청 과정에서 실제 사용자의 반복적인 마찰이 있는가?',
 education:'학습·교육 과정에서 반복되는 정보 탐색이나 도구 사용 문제가 있는가?',
 accessibility:'디지털 서비스 이용에서 접근성 장벽과 반복되는 우회 행동이 있는가?',
 security:'보안 관심이 실제 조직의 반복되는 위험·운영 비용을 반영하는가?',
 climate:'환경·에너지 분야에서 반복되는 비용·운영·정보 문제를 관찰할 수 있는가?',
 mobility:'이동·교통 과정에서 반복되는 불편과 기존 대안의 한계가 있는가?',
 finance:'금융·세무 정보에서 실제 사용자의 혼란과 비용이 발생하는가?',
 developer:'개발자의 반복 업무에서 시간·오류·협업 비용을 줄일 여지가 있는가?'
};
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
function validateRoot(input){
 const root=resolve(input),marker=join(root,ROOT_MARKER);
 check(plain(root,true)&&plain(marker,false)&&readFileSync(marker,'utf8').trim()===ROOT_VALUE,'explicit isolated V1 staging root required');
 const trend=join(root,'trend-monitor'),trendMarker=join(trend,TREND_MARKER);
 check(plain(trend,true)&&plain(trendMarker,false)&&readFileSync(trendMarker,'utf8').trim()===TREND_VALUE,'trend monitor required');
 return root;
}
function radarFolder(root){
 const dir=join(root,'opportunities'),marker=join(dir,MARKER);
 check(plain(dir,true)&&plain(marker,false)&&readFileSync(marker,'utf8').trim()===VALUE,'opportunity radar marker required');
 return dir;
}
export function initializeOpportunityRadar(input){
 const root=validateRoot(input),dir=join(root,'opportunities');
 if(existsSync(dir)){
  check(plain(dir,true),'ordinary opportunity directory required');
  const marker=join(dir,MARKER);
  check(plain(marker,false)&&readFileSync(marker,'utf8').trim()===VALUE,'opportunity radar marker mismatch');
  return {initialized:false,alreadyInitialized:true,modelCalled:false,externalAuthorized:false};
 }
 mkdirSync(dir,{mode:0o700});
 writeFileSync(join(dir,MARKER),VALUE+'\n',{flag:'wx',mode:0o600});
 return {initialized:true,modelCalled:false,externalAuthorized:false};
}
function hypothesis(tags){
 for(const key of tags)if(HYPOTHESES[key])return HYPOTHESES[key];
 return null;
}
function candidateFor(item,trend,now){
 const id='OPP-'+sha(item.queryKey+'|'+trend.rawDigest).slice(0,16).toUpperCase();
 const topicTags=item.tags.filter(x=>Object.hasOwn(HYPOTHESES,x));
 return {
  schemaVersion:1,id,createdAt:new Date(now).toISOString(),day:trend.day,bucket:trend.bucket,
  status:'RESEARCH_CANDIDATE',decision:'HOLD',
  source:{kind:'google_trends_public_rss',url:SOURCE,rawDigest:trend.rawDigest,sourceCount:1,sourceIndependenceConfirmed:false},
  signal:{title:item.title,tags:item.tags,relevanceScore:item.relevanceScore,companyRelevance:item.companyRelevance,departmentHints:item.departmentHints,approxTraffic:item.approxTraffic,priorSnapshotCount:item.priorSnapshotCount},
  researchQuestion:hypothesis(topicTags),
  requiredEvidence:REQUIRED,
  claims:{problemObserved:false,marketValidated:false,willingnessToPayVerified:false,causalEffectVerified:false,officialFactsVerifiedBySystem:false},
  authority:{projectCreated:false,taskCreated:false,taskGrantCreated:false,customerContactAuthorized:false,externalAuthorized:false,submissionAuthorized:false,productionAuthorized:false,modelCalled:false,additionalSpendAuthorizedKrw:0},
  nextStep:'독립 출처를 추가하고 익명·동의 기반 문제 발견 조사 설계를 검토한다. 별도 승인 전 사용자 접촉은 하지 않는다.'
 };
}
function readExisting(runDir,path,day,bucket){
 if(!plain(runDir,true)||!plain(path,false)||lstatSync(path).size>65536)
  return {day,bucket,status:'interrupted_review_required',created:0,candidates:[],modelCalled:false,externalAuthorized:false,additionalSpendAuthorizedKrw:0};
 const report=JSON.parse(readFileSync(path,'utf8'));
 check(report.day===day&&report.bucket===bucket&&report.modelCalled===false&&report.externalAuthorized===false,'opportunity replay mismatch');
 return {...report,replayed:true};
}
export function runOpportunityRadar(input,{clock=Date.now}={}){
 const root=validateRoot(input),dir=radarFolder(root),now=clock();
 check(Number.isSafeInteger(now)&&now>0,'valid clock required');
 const day=kstDay(now),bucket=kstBucket(now),id=day+'-'+bucket;
 const trendPath=join(root,'trend-monitor',id,'report.json');
 check(plain(trendPath,false)&&lstatSync(trendPath).size<=65536,'bounded current trend report required');
 const trend=JSON.parse(readFileSync(trendPath,'utf8'));
 check(trend.day===day&&trend.bucket===bucket&&trend.source===SOURCE&&trend.rawDigest&&trend.modelCalled===false&&
  trend.externalAuthorized===false&&trend.marketDemandValidated===false&&trend.willingnessToPayVerified===false,
  'trend evidence scope or authority mismatch');
 const runDir=join(dir,id),reportPath=join(runDir,'report.json');
 if(existsSync(runDir))return readExisting(runDir,reportPath,day,bucket);
 mkdirSync(runDir,{mode:0o700});
 const eligible=(trend.items??[]).filter(x=>Number.isInteger(x.relevanceScore)&&x.relevanceScore>=40&&
  Array.isArray(x.departmentHints)&&x.departmentHints.length>0&&typeof x.queryKey==='string'&&x.reviewRequired===true);
 const ignored=(trend.items??[]).length-eligible.length,candidates=[];
 for(const item of eligible.slice(0,10)){
  const candidate=candidateFor(item,trend,now),path=join(runDir,candidate.id+'.json');
  writeFileSync(path,JSON.stringify(candidate,null,2)+'\n',{flag:'wx',mode:0o600});
  candidates.push({id:candidate.id,title:candidate.signal.title,relevance:candidate.signal.companyRelevance,departments:candidate.signal.departmentHints});
 }
 const report={
  day,bucket,createdAt:new Date(now).toISOString(),status:candidates.length?'candidates_created':'no_relevant_candidates',
  sourceDigest:trend.rawDigest,sourceCount:1,eligible:eligible.length,ignoredLowRelevance:ignored,
  created:candidates.length,candidates,
  projectCreated:false,taskCreated:false,taskGrantCreated:false,customerContactAuthorized:false,
  marketValidated:false,willingnessToPayVerified:false,modelCalled:false,externalAuthorized:false,
  submissionAuthorized:false,productionAuthorized:false,additionalSpendAuthorizedKrw:0
 };
 const temp=join(runDir,'report.tmp');
 writeFileSync(temp,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 renameSync(temp,reportPath);
 return report;
}
