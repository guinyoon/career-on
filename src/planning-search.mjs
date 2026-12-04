import {COMPONENT_QUERIES} from './planning-components.mjs';

// Repository search metadata only. No token, repository code/contents, license file, profile or mutation API.
export function createPlanningSearch({fetchImpl=fetch,clock=Date.now}={}) {
  let minute=clock(),minuteCount=0,hour=clock(),hourCount=0,blocked=0;
  const cache=new Map();
  async function one(capability,deadline){
    if(!Object.hasOwn(COMPONENT_QUERIES,capability))throw Error('invalid component capability');
    const now=clock(),prior=cache.get(capability);
    if(prior&&now-prior.at>=0&&now-prior.at<15*60_000)return prior.result;
    if(now-minute>=60_000){minute=now;minuteCount=0;}if(now-hour>=3600_000){hour=now;hourCount=0;}
    if(now<blocked||minuteCount>=10||hourCount>=60||now>=deadline)return {status:'waiting',items:[]};
    const since=new Date(now-365*86400_000).toISOString().slice(0,10);
    const query=COMPONENT_QUERIES[capability]+' archived:false fork:false stars:>=10 pushed:>='+since;
    const endpoint='https://api.github.com/search/repositories?'+new URLSearchParams({q:query,sort:'stars',order:'desc',per_page:'10'});
    minuteCount++;hourCount++;
    try{
      const response=await fetchImpl(endpoint,{method:'GET',redirect:'error',credentials:'omit',
        headers:{Accept:'application/vnd.github+json','User-Agent':'CareerOn-D26-PublicSearch','X-GitHub-Api-Version':'2022-11-28'},
        signal:AbortSignal.timeout(Math.max(1,Math.min(1200,deadline-clock())))});
      const reset=Number(response.headers.get('x-ratelimit-reset'))*1000,retry=Number(response.headers.get('retry-after'))*1000;
      if(response.status===403||response.status===429||response.headers.get('x-ratelimit-remaining')==='0')blocked=Math.max(blocked,clock()+60_000,Number.isFinite(reset)?reset:0,Number.isFinite(retry)?clock()+retry:0);
      if(response.status===403||response.status===429){await response.body?.cancel();return {status:'waiting',items:[]};}
      if(response.status!==200||response.redirected||!/^application\/json(?:;|$)/iu.test(response.headers.get('content-type')??'')){await response.body?.cancel();return {status:'unavailable',items:[]};}
      const reader=response.body.getReader(),parts=[];let bytes=0;
      try {for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1024*1024)throw Error('search response too large');parts.push(value);}}
      finally {await reader.cancel().catch(()=>{});}
      const data=JSON.parse(Buffer.concat(parts).toString('utf8'));
      if(!Array.isArray(data.items)||data.items.length>10||typeof data.incomplete_results!=='boolean')throw Error('invalid search metadata');
      const items=data.items.map(item=>({repository:item.full_name,sourceUrl:item.html_url,license:item.license?.spdx_id??'unknown',
        stars:item.stargazers_count,lastPushedAt:item.pushed_at,checkedAt:new Date(clock()).toISOString(),private:item.private,
        archived:item.archived,fork:item.fork,disabled:item.disabled}));
      const result={status:data.incomplete_results?'partial':'ready',items};
      if(!cache.has(capability)&&cache.size>=10)cache.delete(cache.keys().next().value);
      cache.set(capability,{at:clock(),result});return result;
    }catch{return {status:'unavailable',items:[]};}
  }
  return {async search(features){
    const deadline=clock()+2300,byCapability={};let status='ready';
    for(const capability of [...new Set(features.map(feature=>feature.capability))]){
      const result=await one(capability,deadline);byCapability[capability]=result.items;
      if(result.status!=='ready')status=status==='ready'?result.status:'partial';
    }
    return {status,byCapability};
  }};
}
const shared=createPlanningSearch();
export const configuredPlanningSearch=env=>env.CAREERON_V1_PLANNING_GITHUB_SEARCH==='true'?shared:null;
